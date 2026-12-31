'use strict';
// As falas dos personagens que jogam no lugar do computador. O servidor decide quem fala; aqui elas viram som e legenda.
// Com som vindo do servidor (IA), toca o som; sem ele, o próprio aparelho lê o texto. Usa sala, s, ctx, rpc, avisa, el, $ e guarda de jogo.js.
const PERSONAGENS = API.replace('/rest/v1/rpc/', '/functions/v1/personagens');
const JEITO = { ze: [.7, .88], aristides: [.95, 1.02], bebeto: [1.3, .92] }; // tom e velocidade da voz do aparelho
const elenco = { visto: null, fila: [], agora: null, ligadas: guarda.get('vozes') !== false, pedindo: false, para: null, grava: null };

const haPersonagens = x => !!x && x.jogadores.some(j => j.quem);
async function pedeElenco(corpo, prazo = 45000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), prazo);
  try { const r = await fetch(PERSONAGENS, { method: 'POST', signal: ctl.signal, headers: { apikey: CHAVE, 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: sala.codigo, token: sala.token, ...corpo }) }); return await r.json(); }
  finally { clearTimeout(t); }
}

// Chamada a cada foto da mesa que chega.
function chegaFala(x) {
  const falas = x.falas || [], ultima = falas.at(-1)?.n ?? 0;
  if (elenco.visto == null) elenco.visto = ultima; // quem acabou de chegar não ouve o que já passou
  else for (const f of falas) if (f.n > elenco.visto) { elenco.visto = f.n; elenco.fila.push({ ...f, quem: x.jogadores[f.lugar]?.quem, nome: x.jogadores[f.lugar]?.nome, chegou: Date.now() }); }
  elenco.fila.splice(0, elenco.fila.length - 4);
  if (x.chama && !elenco.pedindo) { elenco.pedindo = true; pedeElenco({ acao: 'cena' }).catch(() => { }).finally(() => setTimeout(() => elenco.pedindo = false, 1500)); }
  $('falas').hidden = !haPersonagens(x);
  $('falar').hidden = !(x.ia && x.ouvem && haPersonagens(x));
  proximaFala();
}
async function proximaFala() {
  if (elenco.agora || elenco.grava) return;
  const f = elenco.fila.shift(); if (!f) return;
  if (!f.quem || Date.now() - f.chegou > 25000) return proximaFala();
  const vez = elenco.agora = f; pintaFala();
  const leitura = new Promise(r => setTimeout(r, Math.max(2200, f.texto.length * 55)));
  try { if (elenco.ligadas && !document.hidden) await (f.som && ctx?.state === 'running' ? tocaSom(f) : leEmVoz(f)); } catch { }
  await leitura; if (elenco.agora !== vez) return;
  elenco.agora = elenco.para = null; pintaFala(); setTimeout(proximaFala, 250);
}
async function tocaSom(f) {
  const b = await rpc('ouvir_fala', { codigo: sala.codigo, token: sala.token, fala: f.n }); if (!b) return leEmVoz(f);
  if (elenco.agora !== f) return;
  const bin = atob(b), som = ctx.createBuffer(1, bin.length, 24000), d = som.getChannelData(0);
  for (let i = 0; i < bin.length; i++) { const u = ~bin.charCodeAt(i) & 255, m = ((u & 15) << 3) + 132 << (u >> 4 & 7); d[i] = (u & 128 ? 132 - m : m - 132) / 32768; } // G.711 mu-law
  const o = ctx.createBufferSource(); o.buffer = som; o.connect(ctx.destination);
  return new Promise(r => { o.onended = r; elenco.para = () => { try { o.stop(); } catch { } r(); }; o.start(); });
}
function leEmVoz(f) {
  const sv = window.speechSynthesis; if (!sv) return;
  const vozes = sv.getVoices().filter(v => /^pt[-_]br/i.test(v.lang)), i = Object.keys(JEITO).indexOf(f.quem), [tom, ritmo] = JEITO[f.quem];
  if (sv.getVoices().length && !vozes.length) return; // sem voz em português, fica só a legenda
  const u = new SpeechSynthesisUtterance(f.texto); u.lang = 'pt-BR'; u.pitch = tom; u.rate = ritmo; if (vozes.length) u.voice = vozes[i % vozes.length];
  return new Promise(r => { const t = setTimeout(r, 4000 + f.texto.length * 110), fim = () => { clearTimeout(t); r(); }; u.onend = u.onerror = fim; elenco.para = () => { sv.cancel(); fim(); }; sv.speak(u); });
}
window.speechSynthesis?.getVoices(); // alguns navegadores só carregam a lista depois do primeiro pedido
addEventListener('pointerdown', () => { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { } }, { once: true }); // o iPhone só fala depois de um toque

function pintaFala() {
  const f = elenco.agora;
  for (const e of [$('dita'), document.querySelector('#fim .dita')]) if (e) f ? e.replaceChildren(el('b', '', f.nome + ': '), f.texto) : e.replaceChildren();
  for (const e of document.querySelectorAll('#adversarios [data-lugar]')) e.classList.toggle('dizendo', !!f && e.dataset.lugar === String(f.lugar));
}
function calaElenco() {
  elenco.fila = []; elenco.para?.(); elenco.agora = elenco.para = null; elenco.visto = null; paraGravacao(true); pintaFala();
}

// ---------- ligar e desligar ----------
const textoVozes = () => $('vozes').textContent = elenco.ligadas ? 'Calar os personagens' : 'Ouvir os personagens'; textoVozes();
$('vozes').onclick = () => { elenco.ligadas = !elenco.ligadas; guarda.set('vozes', elenco.ligadas); if (!elenco.ligadas) elenco.para?.(); textoVozes(); };
async function ligaIA(ia, ouvem) {
  if (!s || (s.ia === ia && s.ouvem === ouvem)) return;
  let senha = guarda.get('anfitriao');
  if (ia && !senha) { $('codigoIA').value = ''; $('pedeCodigo').returnValue = ''; $('pedeCodigo').dataset.ouvem = ouvem ? 1 : ''; return $('pedeCodigo').showModal(); }
  for (const b of $('modoFala').children) b.disabled = true;
  try {
    const r = await pedeElenco({ acao: 'liga', ia, ouvem, senha }, 15000);
    if (r?.erro) { if (r.senha) guarda.set('anfitriao', null); avisa(r.erro); } else await consulta();
  } catch { avisa('Não consegui falar com o servidor. Confira a internet.'); }
  for (const b of $('modoFala').children) b.disabled = false;
}
$('modoFala').onclick = e => { const m = e.target.dataset.fala; if (m) ligaIA(m !== 'prontas', m === 'ouvem'); };
$('confirmaCodigo').onclick = () => { const v = $('codigoIA').value.trim(); if (!v) return $('codigoIA').focus(); guarda.set('anfitriao', v); $('pedeCodigo').close(); ligaIA(true, !!$('pedeCodigo').dataset.ouvem); };
// Na sala de espera: quem abriu escolhe; todos leem para onde vai o que se diz na mesa.
function pintaElenco(x, dono) {
  $('falasDaMesa').hidden = !haPersonagens(x) || !dono;
  const m = !x.ia ? 'prontas' : x.ouvem ? 'ouvem' : 'ia'; for (const b of $('modoFala').children) b.setAttribute('aria-pressed', b.dataset.fala === m);
  $('notaIA').hidden = !x.ia || !haPersonagens(x);
  $('notaIA').textContent = 'Nesta mesa, a IA do Google cria as falas dos personagens e recebe os nomes, o placar e as jogadas.' + (x.ouvem ? ' Quem tocar em Falar com eles, durante o jogo, manda também a gravação da própria voz. A conversa entre vocês não é enviada.' : '');
}

// ---------- falar com eles ----------
// Um toque grava, outro manda; sozinho, manda em 10 segundos. Fora disso o microfone não é usado aqui.
$('falar').onclick = () => {
  if (elenco.grava) return elenco.grava.pronto ? paraGravacao(false) : null;
  if (guarda.get('avisoIA')) return comecaGravacao();
  $('avisoIA').showModal();
};
$('aceitaIA').onclick = () => { guarda.set('avisoIA', true); $('avisoIA').close(); comecaGravacao(); };
const pintaFalar = (t, on) => { $('falar').textContent = t; $('falar').classList.toggle('aberto', !!on); };
async function comecaGravacao() {
  if (elenco.grava) return; const mesa = sala, g = elenco.grava = { pedacos: [] }; elenco.para?.(); elenco.fila = []; pintaFalar('…');
  // quem está na conversa por voz já tem o microfone; usa uma cópia, para não mexer na conversa
  let trilha; try { trilha = voz.trilha ? voz.trilha.clone() : (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).getAudioTracks()[0]; }
  catch { elenco.grava = null; pintaFalar('Falar com eles'); return avisa('O microfone está bloqueado para esta página. Libere nas permissões do site.'); }
  if (sala !== mesa || elenco.grava !== g) { trilha.stop(); if (elenco.grava === g) elenco.grava = null; return pintaFalar('Falar com eles'); }
  trilha.enabled = true; g.trilha = trilha;
  try { g.mr = new MediaRecorder(new MediaStream([trilha])); } catch { trilha.stop(); elenco.grava = null; pintaFalar('Falar com eles'); return avisa('Este navegador não grava som. Abra a página no Chrome ou no Safari.'); }
  g.mr.ondataavailable = e => g.pedacos.push(e.data);
  g.mr.onstop = () => { trilha.stop(); if (elenco.grava !== g) return; elenco.grava = null; g.joga ? pintaFalar('Falar com eles') : mandaGravacao(new Blob(g.pedacos, { type: g.mr.mimeType })); };
  g.mr.start(); g.pronto = true; g.t = setTimeout(() => paraGravacao(false), 10000); pintaFalar('Enviar', true);
}
function paraGravacao(joga) { const g = elenco.grava; if (!g) return; clearTimeout(g.t); g.joga = joga; if (g.mr?.state === 'recording') g.mr.stop(); else elenco.grava = null; }
async function mandaGravacao(blob) {
  pintaFalar('Pensando…'); $('falar').disabled = true;
  try {
    const som = await ctx.decodeAudioData(await blob.arrayBuffer()); if (som.duration < .4) throw 'Grave um pouco mais: toque em Falar com eles, fale e toque em Enviar.';
    const off = new OfflineAudioContext(1, Math.ceil(som.duration * 16000), 16000), o = off.createBufferSource(); o.buffer = som; o.connect(off.destination); o.start();
    const r = await pedeElenco({ acao: 'ouve', audio: paraWav((await off.startRendering()).getChannelData(0), 16000) }); if (r?.erro) throw r.erro; consulta();
  } catch (e) { avisa(typeof e === 'string' ? e : 'Não consegui mandar a gravação. Tente de novo.'); }
  $('falar').disabled = false; pintaFalar('Falar com eles'); proximaFala();
}
function paraWav(a, taxa) {
  const v = new DataView(new ArrayBuffer(44 + a.length * 2)), t = (p, x) => [...x].forEach((c, i) => v.setUint8(p + i, c.charCodeAt(0)));
  t(0, 'RIFF'); v.setUint32(4, 36 + a.length * 2, true); t(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, taxa, true); v.setUint32(28, taxa * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  t(36, 'data'); v.setUint32(40, a.length * 2, true); a.forEach((x, i) => v.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, x)) * 32767, true));
  const b = new Uint8Array(v.buffer); let r = ''; for (let i = 0; i < b.length; i += 8190) r += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return r;
}
