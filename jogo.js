'use strict';
// O servidor guarda a partida e confere as regras; esta página só mostra e pede.
const API = 'https://mkbnpcnffmgvqhuiisdc.supabase.co/rest/v1/rpc/';
const CHAVE = 'sb_publishable_MrmBhxwSkq0aCRJQL0yH3A_NOSmNMVu'; // chave pública, feita para ficar na página

const $ = id => document.getElementById(id);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const guarda = {
  get(k) { try { return JSON.parse(localStorage.getItem('domino.' + k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('domino.' + k) : localStorage.setItem('domino.' + k, JSON.stringify(v)); } catch { } },
};

let sala = guarda.get('sala');       // {codigo, token}
let s = null;                        // última foto da mesa
let vistoEv = null, escolhida = null, ocupado = false, falhas = 0, relogio = 0, geracao = 0, mesaAntes = [];
let som = guarda.get('som') !== false;
const DESENHO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/><path class="risco" d="M4 3l16 18"/></svg>'; // microfone

// ---------- pedras ----------
const PONTOS = [[], [[25, 25]], [[13, 13], [37, 37]], [[13, 13], [25, 25], [37, 37]], [[13, 13], [37, 13], [13, 37], [37, 37]],
  [[13, 13], [37, 13], [25, 25], [13, 37], [37, 37]], [[13, 12], [37, 12], [13, 25], [37, 25], [13, 38], [37, 38]]];
// A pedra é uma imagem pronta (canvas), e não SVG com cores soltas: o modo escuro forçado de alguns navegadores,
// como o Samsung Internet, troca cada cor por conta própria e deixava pontos e fundo quase iguais.
// Estados: '' normal, 'serve' pode jogar, 'escolhida', 'ultima' jogada na mesa, 'fraca' não encaixa.
const CORES = { '': ['#fffdf4', '#f3e9cc'], fraca: ['#aab6d3', '#97a5c7'] };
function pinta(cv, a, b, estado = '') {
  const k = [a, b, estado].join(); if (cv.dataset.k === k) return; cv.dataset.k = k;
  cv.width = 150; cv.height = 300;
  const c = cv.getContext('2d'), [clara, sombra] = CORES[estado] || CORES['']; c.scale(3, 3);
  const caixa = (x, y, w, h, r, cor) => { c.fillStyle = cor; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  caixa(.5, 1.5, 49, 98, 7, estado === 'fraca' ? '#6f7fa6' : '#b9ac86'); // a borda de baixo dá a espessura
  const g = c.createLinearGradient(0, 0, 50, 100); g.addColorStop(0, clara); g.addColorStop(1, sombra);
  if (estado === 'serve' || estado === 'ultima' || estado === 'escolhida') { const t = estado === 'escolhida' ? 6 : 4.5; caixa(.5, .5, 49, 97.5, 7, '#ffb700'); caixa(.5 + t, .5 + t, 49 - 2 * t, 97.5 - 2 * t, 4, g); }
  else caixa(.5, .5, 49, 97, 7, g);
  c.fillStyle = '#0e1a36'; c.fillRect(9, 48.8, 32, 1.9);
  for (const [n, y] of [[a, 0], [b, 50]]) for (const [px, py] of PONTOS[n]) { c.beginPath(); c.arc(px, py + y, 5.2, 0, 7); c.fill(); }
  c.fillStyle = '#c08a12'; c.beginPath(); c.arc(25, 49.8, 3.4, 0, 7); c.fill();
}
const pedra = (a, b, u, estado) => { const e = el('canvas', 'pedra'); pinta(e, a, b, estado); if (u) e.style.setProperty('--u', u + 'px'); return e; };
const lados = p => [p / 10 | 0, p % 10];
const NIVEIS = ['', 'fácil', 'médio', 'difícil'];
const nomePedra = p => lados(p).join(' e ');

// ---------- servidor ----------
async function rpc(fn, corpo) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(API + fn, { method: 'POST', signal: ctl.signal, headers: { apikey: CHAVE, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = Error(j?.code?.startsWith('P0') ? j.message : 'O servidor não respondeu direito. Tente de novo.'); e.regra = j?.code; throw e; }
    return j;
  } finally { clearTimeout(t); }
}
const texto = e => e.regra ? e.message : 'Sem conexão com a mesa. Tentando de novo…';

async function consulta() {
  clearTimeout(relogio);
  if (!sala || document.hidden) return;
  const g = geracao;
  if (!ocupado) try {
    const n = await rpc('ver_mesa', { codigo: sala.codigo, token: sala.token });
    if (g === geracao) { falhas = 0; mostra(n); }
  } catch (e) {
    if (g === geracao) {
      if (e.regra === 'P0002') { esquece(); avisa(e.message); return inicio(); }
      if (++falhas === 3) avisa('Sem conexão com a mesa. Tentando de novo…');
    }
  }
  clearTimeout(relogio);
  if (sala) relogio = setTimeout(consulta, falhas ? Math.min(6000, 1000 * falhas) : s?.fase === 'jogando' && s.vez === s.eu ? 2500 : 1000);
}
async function age(acao, extra = {}) {
  if (ocupado || !sala) return;
  ocupado = true; geracao++; escolhida = null; document.body.classList.add('ocupado');
  try { const n = await rpc('agir_mesa', { codigo: sala.codigo, token: sala.token, acao, ...extra }); ocupado = false; if (n) mostra(n); return true; }
  catch (e) { ocupado = false; avisa(texto(e)); ultimaFoto = ''; if (s) mostra(s); }
  finally { ocupado = false; document.body.classList.remove('ocupado'); clearTimeout(relogio); relogio = setTimeout(consulta, 700); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) consulta(); });
addEventListener('online', consulta);

// ---------- telas ----------
const mostraTela = id => { for (const t of ['inicio', 'espera', 'jogo']) $(t).hidden = t !== id; };
let tAviso; function avisa(t) { $('aviso').textContent = t; $('aviso').classList.add('on'); clearTimeout(tAviso); tAviso = setTimeout(() => $('aviso').classList.remove('on'), 4000); }
let tRec; function recado(t) { $('recado').textContent = t; $('recado').classList.add('on'); clearTimeout(tRec); tRec = setTimeout(() => $('recado').classList.remove('on'), 1700); }
function esquece() { sala = null; window.calaVoz?.(); window.calaElenco?.(); clearTimeout(tPensa); s = null; ultimaFoto = ''; vistoEv = null; mesaAntes = []; geracao++; guarda.set('sala', null); clearTimeout(relogio); if ($('fim').open) $('fim').close(); if ($('opcoes').open) $('opcoes').close(); }
const link = () => location.origin + location.pathname + '#' + sala.codigo;
const doLink = () => (location.hash.match(/^#([A-Za-z]{4})$/)?.[1] || '').toUpperCase();

function inicio() {
  mostraTela('inicio');
  const c = doLink();
  $('nome').value ||= guarda.get('nome') || '';
  $('convite').textContent = c ? `Você foi chamado para a mesa ${c}. Escreva seu nome e entre.` : 'De duas a quatro pessoas, cada uma no seu celular.';
  if (c) $('codigo').value = c;
  $('entrar').classList.toggle('forte', !!c); $('criar').classList.toggle('forte', !c);
  $('criar').style.order = c ? 3 : ''; $('ou').style.order = c ? 2 : ''; $('ou').textContent = c ? 'ou abra a sua' : 'ou entre na mesa de alguém';
  document.querySelector('#inicio .liso').style.order = c ? 4 : '';
}
async function entra(fn, corpo, botao) {
  if (!$('nome').value.trim()) { avisa('Escreva seu nome.'); return $('nome').focus(); }
  guarda.set('nome', $('nome').value.trim()); botao.disabled = true;
  try {
    sala = await rpc(fn, { nome: $('nome').value, ...corpo }); s = null; ultimaFoto = ''; vistoEv = null; geracao++;
    guarda.set('sala', sala); history.replaceState(null, '', '#' + sala.codigo); await consulta();
  } catch (e) { sala = null; avisa(e.regra ? e.message : 'Não consegui falar com o servidor. Confira a internet.'); }
  botao.disabled = false;
}
$('criar').onclick = e => entra('criar_mesa', {}, e.target);
$('entrar').onclick = e => $('codigo').value.trim().length === 4 ? entra('entrar_mesa', { codigo: $('codigo').value }, e.target) : avisa('O código tem quatro letras.');
$('codigo').onkeydown = e => { if (e.key === 'Enter') $('entrar').click(); };

async function convida() {
  const url = link(), t = `Vem jogar dominó comigo! Mesa ${sala.codigo}`;
  if (navigator.share) try { return await navigator.share({ title: 'Dominó', text: t, url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); avisa('Link copiado. Cole na conversa com seus amigos.'); } catch { avisa(url); }
}
async function sai() {
  if (!sala) return;
  const x = sala; esquece(); history.replaceState(null, '', location.pathname); $('codigo').value = ''; inicio();
  try { await rpc('agir_mesa', { codigo: x.codigo, token: x.token, acao: 'sair' }); } catch { }
}
$('convidar').onclick = $('convidar2').onclick = convida;
$('sair1').onclick = $('sair2').onclick = sai;
$('computador').onclick = () => age('computador');
$('duplas').onclick = () => age('duplas');
$('comecar').onclick = () => age('comecar');
$('niveis').onclick = e => e.target.dataset.nivel && age('nivel', { valor: +e.target.dataset.nivel });
$('alvos').onclick = e => e.target.dataset.alvo && age('alvo', { valor: +e.target.dataset.alvo });
$('som').onclick = () => { som = !som; guarda.set('som', som); textoSom(); if (som) estalo(); };
const textoSom = () => $('som').textContent = som ? 'Desligar o som' : 'Ligar o som'; textoSom();
document.addEventListener('click', e => {
  const a = e.target.closest('[data-abre]')?.dataset.abre; if (a && !$(a).open) $(a).showModal();
  if (e.target.closest('[data-fecha]')) e.target.closest('dialog').close();
});
$('fim').addEventListener('cancel', e => e.preventDefault());

// ---------- som ----------
let ctx; addEventListener('pointerdown', () => { try { ctx ||= new AudioContext(); ctx.resume(); } catch { } });
function estalo(v = 1) {
  if (!som || ctx?.state !== 'running') return;
  const n = ctx.sampleRate * .07 | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 9);
  const f = ctx.createBiquadFilter(), g = ctx.createGain(), o = ctx.createBufferSource(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.4; g.gain.value = 1.2 * v;
  o.buffer = b; o.connect(f).connect(g).connect(ctx.destination); o.start();
}

// ---------- mostrar a mesa ----------
const naVoz = x => { const e = el('span', 'navoz' + (x.voz === 2 ? '' : ' fechado')); e.innerHTML = DESENHO; e.setAttribute('role', 'img'); e.setAttribute('aria-label', x.voz === 2 ? 'na conversa' : 'na conversa, com o microfone fechado'); return e; };
const nome = l => l === s.eu ? 'Você' : s.jogadores[l].nome;
const timeDe = l => s.jogadores.length === 4 ? l % 2 : l;
const nomeTime = t => s.jogadores.length === 4 ? (t === s.eu % 2 ? 'Sua dupla' : 'Dupla adversária') : nome(t);

let ultimaFoto = '';
function mostra(n) {
  window.chegaFala?.(n);
  const foto = JSON.stringify([{ ...n, falas: 0, chama: 0 }, escolhida]); // nada mudou: não redesenha, para não engolir um toque no meio
  if (foto === ultimaFoto && s) return;
  ultimaFoto = foto;
  const antes = s; s = n;
  const novos = vistoEv == null ? [] : s.eventos.filter(e => e.n > vistoEv);
  vistoEv = s.eventos.at(-1)?.n ?? 0;
  if (s.fase === 'espera') return espera();
  mostraTela('jogo');
  if (s.fase !== antes?.fase || s.mao_num !== antes?.mao_num) escolhida = null;
  topo(); eu(); mesa();
  for (const e of novos) {
    const q = nome(e.lugar), eu = e.lugar === s.eu;
    if (e.tipo === 'jogou') estalo();
    if (e.tipo === 'passou') recado(eu ? 'Você passou' : q + ' passou');
    if (e.tipo === 'comprou' && !eu) recado(q + ' comprou');
    if (e.tipo === 'saida') recado(eu ? 'Você sai' : q + ' sai');
    if (e.tipo === 'entrou') recado(q + ' entrou na mesa');
    if (e.tipo === 'saiu') recado(q + ' saiu; o computador joga');
    if (e.tipo === 'tentou') recado(`${q} tentou pôr ${e.numero} no ${e.ponta}. Voltou!`);
  }
  // o Dr. Aristides às vezes para para pensar; o servidor usa a mesma conta
  clearTimeout(tPensa); if (s.fase === 'jogando' && s.jogadores[s.vez].quem === 'aristides' && vistoEv % 4 === 0) tPensa = setTimeout(() => recado('Dr. Aristides analisa a mesa…'), 1500);
  if (s.fase === 'jogando' && s.vez === s.eu && !(antes?.fase === 'jogando' && antes.vez === s.eu)) navigator.vibrate?.(60);
  if (s.fase === 'jogando') { clearTimeout(tFim); tFim = 0; if ($('fim').open) $('fim').close(); }
  else if ($('fim').open) fim();
  else if (!tFim) tFim = setTimeout(() => { tFim = 0; if (s && s.fase !== 'jogando' && s.fase !== 'espera') { fim(); if (!$('fim').open) $('fim').showModal(); } }, antes?.fase === 'jogando' ? 1500 : 0);
}
let tFim = 0, tPensa = 0;

function espera() {
  mostraTela('espera');
  const j = s.jogadores, dono = j.findIndex(x => !x.bot) === s.eu, q = j.length === 4;
  $('letras').replaceChildren(...[...s.codigo].map(c => el('span', '', c))); $('letras').setAttribute('aria-label', 'Código ' + s.codigo);
  $('lugares').replaceChildren(...[0, 1, 2, 3].map(i => {
    const x = j[i]; if (!x) return el('li', 'vago', 'Lugar livre');
    const li = el('li', '', x.nome); li.dataset.lugar = i; if (x.voz) li.append(naVoz(x)); if (i === s.eu) li.append(el('small', '', 'você'));
    else if (x.bot && dono) {
      const b = el('button', '', 'Tirar'); b.onclick = () => age('tirar', { valor: i });
      if (x.quem && j.filter(y => y.quem).length < 3) { const t = el('button', '', 'Trocar'); t.setAttribute('aria-label', 'Trocar ' + x.nome + ' por outro personagem'); t.onclick = () => age('trocar', { valor: i }); li.append(t); }
      li.append(b); li.querySelector('button').style.marginLeft = 'auto';
    }
    if (q) li.append(el('small', '', i % 2 === 0 ? 'dupla A' : 'dupla B'));
    return li;
  }));
  window.pintaElenco?.(s, dono);
  $('controles').hidden = !dono; $('computador').hidden = q; $('duplas').hidden = !q;
  $('comecar').disabled = j.length < 2;
  for (const b of $('alvos').children) { b.setAttribute('aria-pressed', +b.dataset.alvo === s.alvo); }
  for (const b of $('niveis').children) { b.setAttribute('aria-pressed', +b.dataset.nivel === s.nivel); }
  $('aguarde').textContent = dono ? (j.length < 2 ? 'Falta pelo menos mais uma pessoa.' : q ? 'Mesa cheia: vocês jogam em duplas.' : 'Dá para começar ou esperar mais gente.')
    : `Partida até ${s.alvo} pontos${j.some(x => x.bot) ? `, com o computador no nível ${NIVEIS[s.nivel]}` : ''}. Esperando ${j.find(x => !x.bot)?.nome} começar.`;
}

function topo() {
  $('codigo2').textContent = s.codigo;
  $('notaSair').textContent = `Se você sair, o computador joga no seu lugar, no nível ${NIVEIS[s.nivel]}.`;
  const p = s.placar.map((v, i) => { const e = el('span', '', nomeTime(i) + ' '); e.append(el('b', '', v)); return [timeDe(s.eu) === i ? -1 : i, e]; }).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  $('placar').replaceChildren(...p, el('small', '', `até ${s.alvo}`));
  if (s.jogadores.length < 4) { const m = el('span', 'monte', 'Monte '); m.append(el('b', '', s.monte)); $('placar').append(m); }
  setTimeout(() => window.pintaFala?.());
  // da esquerda para a direita: quem joga antes de você, quem está de frente, quem joga depois
  const n = s.jogadores.length, ordem = Array.from({ length: n - 1 }, (_, i) => (s.eu + n - 1 - i) % n);
  $('adversarios').replaceChildren(...ordem.map(l => {
    const x = s.jogadores[l], v = s.fase === 'jogando' && s.vez === l, e = el('div', 'adv' + (v ? ' vez' : '') + (x.on ? '' : ' fora') + (x.quem ? ' q-' + x.quem : ''));
    e.dataset.lugar = l; e.append(el('strong', '', x.nome)); if (x.voz) e.append(naVoz(x));
    const c = el('div', 'costas'); for (let i = 0; i < x.n; i++) c.append(el('i')); e.append(c);
    e.append(el('small', '', !x.on ? 'sem conexão' : n === 4 && l % 2 === s.eu % 2 ? `sua dupla: ${x.n}` : `${x.n} ${x.n === 1 ? 'pedra' : 'pedras'}`));
    return e;
  }));
}

// Corrente em caracol: a saída fica no meio, a ponta direita dobra para baixo e a esquerda para cima.
// Cada braço devolve caixas {cx,cy,w,h,ang} em unidades de meia pedra.
function braco(pedras, inicioX, H) {
  let x = inicioX, y = 0, d = 1, baixo = .5; // x: borda onde encaixa; y: linha do centro; baixo: quanto a última pedra desce
  const cx = [];
  for (const [perto, longe] of pedras) {
    const dobrada = perto === longe, comp = dobrada ? 1 : 2;
    if (d * x + comp > H + (dobrada ? 1 : 0) && !dobrada) {
      const cxv = x - d * .5, topo = y + baixo;               // desce pela última metade
      cx.push({ x: cxv, y: topo + 1, w: 1, h: 2, ang: 0, p: [perto, longe] });
      y = topo + 1.5; x = cxv - d * .5; d = -d; baixo = .5;
    } else {
      cx.push({ x: x + d * comp / 2, y, w: comp, h: dobrada ? 2 : 1, ang: dobrada ? 0 : d > 0 ? -90 : 90, p: [perto, longe] });
      x += d * comp; baixo = dobrada ? 1 : .5;
    }
  }
  // lugar da próxima pedra, para a ponta que pisca
  const prox = d * x + 2 > H ? { x: x - d * .5, y: y + baixo + 1, w: 1, h: 2 } : { x: x + d, y, w: 2, h: 1 };
  return { cx, prox };
}
function arruma(mesa, esq, H) {
  const c = lados(mesa[esq]), dobra = c[0] === c[1], meio = dobra ? .5 : 1;
  const dir = braco(mesa.slice(esq + 1).map(lados), meio, H);
  const es = braco(mesa.slice(0, esq).reverse().map(p => lados(p).reverse()), meio, H);
  const vira = q => ({ ...q, x: -q.x, y: -q.y, ang: (q.ang ?? 0) + 180 });
  return { cx: [...es.cx.map(vira).reverse(), { x: 0, y: 0, w: dobra ? 1 : 2, h: dobra ? 2 : 1, ang: dobra ? 0 : -90, p: c }, ...dir.cx], e: vira(es.prox), d: dir.prox };
}
function mesa() {
  const c = $('corrente'), cx = $('mesa'), W = cx.clientWidth - 16, A = cx.clientHeight - 16;
  if (!s.mesa.length) { c.replaceChildren(); mesaAntes = []; return; }
  // escolhe a largura da corrente que deixa as pedras maiores com a mesa cheia, e só muda se a tela mudar
  const uMax = Math.min(46, W / 7, A / 4.5);
  let melhor = null;
  for (let H = 4; H <= 16; H++) {
    const a = arruma(s.mesa, s.esquerda, H), qs = [...a.cx, a.e, a.d];
    const x0 = Math.min(...qs.map(q => q.x - q.w / 2)), x1 = Math.max(...qs.map(q => q.x + q.w / 2)), y0 = Math.min(...qs.map(q => q.y - q.h / 2)), y1 = Math.max(...qs.map(q => q.y + q.h / 2));
    const u = Math.min(uMax, W / (x1 - x0), A / (y1 - y0));
    if (!melhor || u > melhor.u * (melhor.H === mesa.H ? 1.12 : H === mesa.H ? .9 : 1.001)) melhor = { H, u, a, mx: (x0 + x1) / 2, my: (y0 + y1) / 2 };
  }
  mesa.H = melhor.H;
  const { u, a, mx, my } = melhor, vivos = new Map([...c.querySelectorAll('.pedra')].map(e => [e.dataset.p, e]));
  a.cx.forEach((q, i) => {
    const p = s.mesa[i], k = String(p); let e = vivos.get(k); vivos.delete(k);
    if (!e) { e = pedra(q.p[0], q.p[1]); e.dataset.p = k; if (mesaAntes.length) e.classList.add('nova'); c.append(e); }
    e.dataset.lado = i < s.esquerda ? 'e' : 'd';
    const t = u * .97; e.style.setProperty('--u', t + 'px');
    e.style.left = (q.x - mx) * u - t / 2 + 'px'; e.style.top = (q.y - my) * u - t + 'px'; e.style.transform = `rotate(${q.ang}deg)`;
  });
  for (const e of vivos.values()) e.remove();
  const ult = s.eventos.findLast?.(x => x.tipo === 'jogou')?.pedra; a.cx.forEach((q, i) => pinta(c.querySelector(`[data-p="${s.mesa[i]}"]`), q.p[0], q.p[1], s.mesa[i] === ult ? 'ultima' : ''));
  c.querySelectorAll('.ponta').forEach(e => e.remove());
  if (escolhida != null) for (const l of ['e', 'd']) {
    const q = a[l], b = el('button', 'ponta'); b.setAttribute('aria-label', l === 'e' ? 'Jogar na ponta do ' + lados(s.mesa[0])[0] : 'Jogar na ponta do ' + lados(s.mesa.at(-1))[1]);
    Object.assign(b.style, { left: (q.x - mx - q.w / 2) * u + 'px', top: (q.y - my - q.h / 2) * u + 'px', width: q.w * u + 'px', height: q.h * u + 'px' });
    b.onclick = () => age('jogar', { pedra: escolhida, lado: l }); c.append(b);
  }
  mesaAntes = s.mesa;
}
addEventListener('resize', () => { if (s && s.fase !== 'espera') { eu(); mesa(); } });
new ResizeObserver(() => { if (s?.mesa.length && !$('jogo').hidden) mesa(); }).observe($('mesa'));

function eu() {
  const minha = s.fase === 'jogando' && s.vez === s.eu, vazia = !s.mesa.length, e = vazia ? null : lados(s.mesa[0])[0], d = vazia ? null : lados(s.mesa.at(-1))[1];
  const serve = p => s.obrigatoria != null ? p === s.obrigatoria : vazia || lados(p).some(x => x === e || x === d);
  const pode = minha ? s.mao.filter(serve) : [];
  $('eu').classList.toggle('vez', minha);
  $('acoes').replaceChildren();
  const bt = (t, fn, cls = 'forte') => { const b = el('button', cls, t); b.onclick = fn; $('acoes').append(b); };
  let t = ''; // o texto e os botões dividem a mesma faixa, para a mesa não mudar de tamanho
  if (s.fase !== 'jogando') t = 'Fim da mão';
  else if (!minha) t = `Vez de ${s.jogadores[s.vez].nome}`;
  else if (escolhida != null) {
    bt(`Na ponta do ${e}`, () => age('jogar', { pedra: escolhida, lado: 'e' })); bt(`Na ponta do ${d}`, () => age('jogar', { pedra: escolhida, lado: 'd' }));
  } else if (pode.length) t = s.obrigatoria != null ? 'Você sai com a pedra marcada' : vazia ? 'Você sai com a pedra que quiser' : 'Sua vez';
  else if (s.monte) { bt('Não encaixa: comprar do monte', () => age('comprar')); }
  else { bt('Não encaixa: passar a vez', () => age('passar')); }
  $('vez').textContent = t; $('vez').hidden = !t;
  const n = s.mao.length, L = Math.min(innerWidth, 640) - 24, baixa = innerHeight < 560 && innerWidth > innerHeight;
  const porLinha = n <= 7 ? 7 : Math.min(9, Math.ceil(n / Math.ceil(n / 8)));
  let u = Math.min(innerHeight < 620 ? 40 : 46, L / porLinha - 5); if (n > 7) u = Math.min(u, innerHeight * .055); if (baixa) u = Math.min(38, (innerWidth * .74 - 20) / n - 5);
  $('mao').replaceChildren(...s.mao.map(p => {
    const b = el('button'), [x, y] = lados(p), ok = pode.includes(p);
    b.append(pedra(x, y, u, p === escolhida ? 'escolhida' : !minha ? '' : ok ? 'serve' : 'fraca')); b.setAttribute('aria-label', `Pedra ${nomePedra(p)}`); b.disabled = !ok;
    if (ok) b.classList.add('serve'); if (p === escolhida) b.classList.add('escolhida');
    b.onclick = () => {
      if (ocupado) return;
      if (vazia) return age('jogar', { pedra: p, lado: 'd' });
      const ne = lados(p).includes(e), nd = lados(p).includes(d);
      if (ne && nd && e !== d) { escolhida = escolhida === p ? null : p; eu(); mesa(); }
      else age('jogar', { pedra: p, lado: ne && nd ? (s.esquerda < s.mesa.length / 2 ? 'e' : 'd') : ne ? 'e' : 'd' });
    };
    return b;
  }));
}

function fim() {
  const r = s.resultado, f = $('fim'), acabou = s.fase === 'fim_jogo', n = s.jogadores.length, meu = r.vence === timeDe(s.eu);
  const quem = r.vence == null ? '' : n === 4 ? (meu ? 'Sua dupla' : 'A outra dupla') : nome(r.vence);
  const tit = acabou ? (meu ? 'Vitória!' : `${quem} venceu a partida`) : r.vence == null ? 'Mão empatada' : r.bateu != null ? (r.bateu === s.eu ? 'Você bateu!' : `${nome(r.bateu)} bateu`) : 'O jogo fechou';
  const pts = `${r.ganho} ${r.ganho === 1 ? 'ponto' : 'pontos'}`, faz = quem === 'Você' ? 'Você faz' : `${quem} faz`;
  const exp = r.vence == null ? 'O jogo fechou com a mesma soma, então ninguém pontua.' : r.bateu != null ? `${faz} ${pts} com o que sobrou na mão dos adversários.` : `${faz} ${pts} por ter a menor soma na mão.`;
  const linhas = s.jogadores.map((_, i) => { // cada mão que sobrou
    const l = el('div', 'linha' + (r.vence === timeDe(i) ? ' vence' : '')), soma = r.maos[i].reduce((a, p) => a + (p / 10 | 0) + p % 10, 0);
    l.append(el('b', '', nome(i)), el('span', '', `${soma} ${soma === 1 ? 'ponto' : 'pontos'}`));
    const m = el('div', 'sobra'); r.maos[i].length ? m.append(...r.maos[i].map(p => pedra(...lados(p), 18))) : m.append('Sem pedras'); l.append(m); return l;
  });
  const tot = el('div', 'total'); s.placar.forEach((v, i) => { const d = el('div'); d.append(el('span', '', nomeTime(i)), el('span', '', `${v} de ${s.alvo}`)); const b = el('i'); b.style.setProperty('--p', Math.min(100, v / s.alvo * 100) + '%'); d.append(b); tot.append(d); });
  const eu = s.jogadores[s.eu], b = el('button', 'forte', acabou ? 'Jogar outra partida' : 'Próxima mão'), falta = s.jogadores.filter((x, i) => !x.pronto && x.on && i !== s.eu).map(x => x.nome);
  b.disabled = eu.pronto; b.onclick = () => age('continuar');
  const y = f.scrollTop, k = JSON.stringify([s.mao_num, s.fase, s.jogadores.map(x => [x.pronto, x.on, x.nome])]); if (f.open && f.dataset.k === k) return; f.dataset.k = k;
  const cont = [el('h2', '', tit), el('p', '', exp), tot, el('div'), b]; if (s.jogadores.some(x => x.quem)) cont.push(el('p', 'dita')); cont[3].append(...linhas);
  if (eu.pronto && falta.length) cont.push(el('p', 'nota', 'Esperando ' + falta.join(' e ') + '.'));
  if (acabou) { const x = el('button', '', 'Sair da mesa'); x.onclick = sai; cont.push(x); }
  const mic = el('button'); mic.dataset.mic = 'longo'; cont.push(mic);
  f.replaceChildren(...cont); f.scrollTop = y; window.pintaVoz?.(); window.pintaFala?.();
}

// ---------- cartaz do início ----------
{
  const c = $('cartaz'), onda = (y, cor) => `<path fill="${cor}" d="M0 ${y}${Array.from({ length: 8 }, (_, i) => `q25 ${i % 2 ? 26 : -26} 50 0`).join('')}V200H0z"/>`;
  c.innerHTML = `<svg class="calcada" viewBox="0 0 400 160" preserveAspectRatio="xMidYMax slice"><g>${[26, 48, 70, 92, 114, 136, 158].map((y, i) => onda(y, i % 2 ? '#fdf7e6' : '#13203d')).join('')}</g></svg>`;
  [[6, 6, 50, 8, -90, 1.1], [6, 4, 24, 22, 14, 1], [4, 1, 76, 20, -18, 1]].forEach(([a, b, x, y, g, k]) => {
    const p = pedra(a, b), u = `calc(min(17vw, 13svh, 88px) * ${k})`; p.style.setProperty('--u', u); p.style.left = `calc(${x}% - ${u} / 2)`; p.style.top = y + '%'; p.style.transform = `rotate(${g}deg)`; c.append(p);
  });
}

// ---------- partida ----------
if (sala && doLink() && doLink() !== sala.codigo) { const outra = doLink(); // abriu o convite de outra mesa
  rpc('agir_mesa', { codigo: sala.codigo, token: sala.token, acao: 'sair' }).catch(() => { }); esquece(); history.replaceState(null, '', '#' + outra); inicio(); }
else if (sala) consulta().then(() => { if (sala && !s) inicio(); });
else inicio();
addEventListener('hashchange', () => { if (doLink() && doLink() !== sala?.codigo) location.reload(); });
