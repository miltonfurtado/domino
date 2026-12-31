'use strict';
// Conversa por voz. O som vai direto de um aparelho ao outro (WebRTC); o servidor só diz quem está na conversa
// e entrega os recados com que os navegadores se acham. Usa sala, s, rpc, avisa, $ e el de jogo.js.
const REDE = API.replace('/rest/v1/rpc/', '/functions/v1/voz-rede');
const DIRETO = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]; // só descobrem o endereço, não levam som

const voz = { id: null, trilha: null, aberto: false, ligando: false, pares: new Map(), fila: [], desde: 0, rede: DIRETO, falhas: 0 };
let tGiro = 0, girando = false, tNivel = 0;
const sorteio = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const nomeDoLugar = l => s?.jogadores[l]?.nome || 'alguém da mesa';

// ---------- entrar, abrir e fechar o microfone, sair ----------
async function pegaMicrofone() {
  let f; try { f = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { return { erro: e }; }
  return { trilha: f.getAudioTracks()[0] };
}
const semMicrofone = e => !navigator.mediaDevices ? 'Este navegador não deixa usar o microfone. Abra a página no Chrome ou no Safari.'
  : e?.name === 'NotAllowedError' ? 'O microfone está bloqueado para esta página. Você ouve os outros; para falar, libere o microfone nas permissões do site.'
  : 'Não achei um microfone livre neste aparelho. Você ouve os outros, mas não fala.';

async function tocaMicrofone() {
  if (voz.ligando || !sala) return;
  if (voz.trilha) { voz.aberto = !voz.aberto; voz.trilha.enabled = voz.aberto; pintaVoz(); return giro(); }
  if (!window.RTCPeerConnection) return avisa('Este navegador não tem conversa por voz. Abra a página no Chrome ou no Safari.');
  const mesa = sala, novo = !voz.id; voz.ligando = true; pintaVoz();
  const [{ trilha, erro }, rede] = await Promise.all([pegaMicrofone(), novo ? buscaRede() : voz.rede]);
  voz.ligando = false;
  if (sala !== mesa) { trilha?.stop(); return pintaVoz(); } // saiu da mesa enquanto o navegador perguntava
  if (trilha) {
    voz.trilha = trilha; voz.aberto = true;
    trilha.onended = () => { if (voz.trilha === trilha) { voz.trilha = null; voz.aberto = false; trocaTrilha(); pintaVoz(); giro(); } };
  } else avisa(semMicrofone(erro));
  if (novo) { voz.id = sorteio(10); voz.rede = rede; voz.desde = 0; voz.fila = []; voz.falhas = 0; tNivel = setInterval(quemFala, 300); } else trocaTrilha();
  pintaVoz(); giro();
}
const trocaTrilha = () => { for (const p of voz.pares.values()) p.tr?.sender.replaceTrack(voz.trilha).catch(() => { }); };

// Para tudo neste aparelho: solta o microfone e fecha as ligações.
function calaVoz() {
  clearTimeout(tGiro); clearInterval(tNivel);
  voz.trilha?.stop(); voz.trilha = null; voz.aberto = false; voz.id = null; voz.fila = [];
  for (const p of [...voz.pares.values()]) desliga(p);
  quemFala(); pintaVoz();
}
function saiDaVoz(fechando) {
  if (!voz.id || !sala) return calaVoz();
  const corpo = { codigo: sala.codigo, token: sala.token, voz: null }; calaVoz();
  if (fechando) fetch(API + 'voz_mesa', { method: 'POST', keepalive: true, headers: { apikey: CHAVE, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).catch(() => { });
  else rpc('voz_mesa', corpo).catch(() => { }); // se não chegar, a mesa esquece sozinha em 20 s
}
addEventListener('pagehide', () => voz.id && saiDaVoz(true));

// Endereço de um servidor intermediário, para as redes que não deixam um aparelho falar direto com o outro.
async function buscaRede() {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(REDE, { method: 'POST', signal: ctl.signal, headers: { apikey: CHAVE, 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: sala.codigo, token: sala.token }) });
    const j = r.ok ? await r.json() : null; return Array.isArray(j?.servidores) && j.servidores.length ? [...DIRETO, ...j.servidores] : DIRETO;
  } catch { return DIRETO; } finally { clearTimeout(t); }
}

// ---------- recados ----------
const manda = (p, dado) => { voz.fila.push({ para: p.id, dado }); clearTimeout(tGiro); tGiro = setTimeout(giro, 120); }; // junta os que saem juntos
async function giro() {
  clearTimeout(tGiro); if (!voz.id || !sala) return;
  if (girando) { tGiro = setTimeout(giro, 150); return; }
  girando = true; const eu = voz.id, lote = voz.fila.splice(0, 40);
  try {
    const r = await rpc('voz_mesa', { codigo: sala.codigo, token: sala.token, voz: eu, mic: voz.aberto, envia: lote, desde: voz.desde });
    if (voz.id === eu) { voz.falhas = 0; chegou(r); }
  } catch (e) { if (voz.id === eu) { voz.falhas++; if (!e.regra) voz.fila.unshift(...lote); } }
  girando = false; if (!voz.id) return;
  const calmo = [...voz.pares.values()].every(p => p.pc?.connectionState === 'connected');
  clearTimeout(tGiro); tGiro = setTimeout(giro, voz.fila.length && !voz.falhas ? 120 : voz.falhas ? Math.min(6000, 1000 * voz.falhas) : calmo ? 2000 : 900);
}
function chegou(r) {
  const vivos = new Set(r.pares.map(x => x.voz));
  for (const p of [...voz.pares.values()]) if (!vivos.has(p.id)) desliga(p);
  for (const x of r.pares) { // dos dois lados, só um chama: o de apelido menor
    let p = voz.pares.get(x.voz); if (!p) voz.pares.set(x.voz, p = { id: x.voz, chama: voz.id < x.voz, tentativas: 0, vez: Promise.resolve() });
    p.lugar = x.lugar;
  }
  for (const x of r.recados) { voz.desde = Math.max(voz.desde, x.n); const p = voz.pares.get(x.de); if (p) emOrdem(p, () => recebe(p, x.dado)); }
  for (const p of voz.pares.values()) cuida(p);
}
const emOrdem = (p, f) => p.vez = p.vez.then(() => voz.pares.get(p.id) === p && f()).catch(() => { });

// ---------- ligações ----------
function abre(p, k) {
  fecha(p);
  const pc = p.pc = new RTCPeerConnection({ iceServers: voz.rede }); p.k = k; p.inicio = Date.now(); p.espera = []; p.ruim = 0;
  pc.onicecandidate = e => { if (e.candidate?.candidate && p.pc === pc) manda(p, { t: 'c', k, c: { candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex } }); };
  pc.ontrack = e => { if (p.pc !== pc) return; p.som ||= new Audio(); p.som.autoplay = true; p.som.srcObject = new MediaStream([e.track]); p.som.play?.()?.catch(() => { }); };
  pc.onconnectionstatechange = () => {
    if (p.pc !== pc) return;
    if (pc.connectionState === 'connected') { p.tentativas = 0; p.avisado = false; p.ruim = 0; economiza(p); }
    else if (/disconnected|failed/.test(pc.connectionState)) { p.ruim ||= Date.now(); cuida(p); }
  };
  return pc;
}
function fecha(p) { if (p.pc) { p.pc.onconnectionstatechange = p.pc.ontrack = p.pc.onicecandidate = null; p.pc.close(); } p.pc = p.tr = null; if (p.som) p.som.srcObject = null; }
function desliga(p) { voz.pares.delete(p.id); fecha(p); p.som = null; }
function economiza(p) { try { const q = p.tr.sender.getParameters(); q.encodings[0].maxBitrate = 24000; p.tr.sender.setParameters(q).catch(() => { }); } catch { } }

async function chama(p) {
  const k = sorteio(4), pc = abre(p, k);
  p.tr = pc.addTransceiver('audio', { direction: 'sendrecv' }); await p.tr.sender.replaceTrack(voz.trilha);
  await pc.setLocalDescription(await pc.createOffer()); manda(p, { t: 'chama', k, s: pc.localDescription.sdp });
}
async function recebe(p, d) {
  if (d.t === 'chama') {
    if (p.chama || d.k === p.k) return;
    const pc = abre(p, d.k); await pc.setRemoteDescription({ type: 'offer', sdp: d.s });
    p.tr = pc.getTransceivers()[0]; p.tr.direction = 'sendrecv'; await p.tr.sender.replaceTrack(voz.trilha);
    await pc.setLocalDescription(await pc.createAnswer()); manda(p, { t: 'atende', k: d.k, s: pc.localDescription.sdp });
  } else if (d.k !== p.k || !p.pc) return;
  else if (d.t === 'atende') { if (p.pc.signalingState !== 'have-local-offer') return; await p.pc.setRemoteDescription({ type: 'answer', sdp: d.s }); }
  else if (d.t === 'c') { if (!p.pc.remoteDescription) return void p.espera.push(d.c); return p.pc.addIceCandidate(d.c); }
  else if (d.t === 'caiu') { if (p.chama) return tenta(p); }
  for (const c of p.espera.splice(0)) await p.pc.addIceCandidate(c).catch(() => { });
}
// Uma ligação que não completa em 15 s, ou que cai e não volta em 6 s, é refeita por quem chama.
function cuida(p) {
  const e = p.pc?.connectionState, agora = Date.now();
  if (e === 'connected') return;
  const morta = !p.pc ? p.chama : e === 'failed' || e === 'closed' || (p.ruim ? agora - p.ruim > 6000 : agora - p.inicio > 15000);
  if (!morta) return;
  if (p.chama) { if (!p.pc || agora - p.inicio > (p.tentativas > 2 ? 30000 : 4000)) tenta(p); }
  else if (p.pc && p.caiu !== p.k) { p.caiu = p.k; p.tentativas++; manda(p, { t: 'caiu', k: p.k }); semLigacao(p); }
}
function tenta(p) { if (p.pc) { p.tentativas++; semLigacao(p); } p.inicio = Date.now(); p.k = null; emOrdem(p, () => chama(p)); }
function semLigacao(p) {
  if (p.tentativas < 2 || p.avisado) return; p.avisado = true;
  avisa(`A voz não chegou até ${nomeDoLugar(p.lugar)}. A rede de um de vocês bloqueia a conversa; trocar entre wi-fi e dados móveis pode resolver.`);
}

// ---------- mostrar ----------
function pintaVoz() {
  const e = voz.ligando ? 'ligando' : !voz.id ? 'fora' : voz.aberto ? 'aberto' : 'fechado';
  const acao = { ligando: 'Ligando…', fora: 'Conversar por voz', aberto: 'Fechar o microfone', fechado: 'Abrir o microfone' }[e], curto = { ligando: '…', fora: 'Voz', aberto: 'Aberto', fechado: 'Fechado' }[e];
  for (const b of document.querySelectorAll('[data-mic]')) {
    if (!b.firstChild) { b.innerHTML = DESENHO; b.append(el('span')); }
    b.className = 'mic ' + e; b.lastChild.textContent = b.dataset.mic === 'curto' ? curto : acao; b.setAttribute('aria-label', acao); b.disabled = e === 'ligando';
  }
  $('sairVoz').hidden = !voz.id;
}
// Marca na mesa quem está falando agora.
async function quemFala() {
  const falam = new Set();
  for (const p of voz.pares.values()) for (const x of (await p.pc?.getStats().catch(() => null))?.values() || []) if (x.type === 'inbound-rtp' && x.audioLevel > .015) falam.add(String(p.lugar));
  for (const e of document.querySelectorAll('[data-lugar]')) e.classList.toggle('falando', !!voz.id && falam.has(e.dataset.lugar));
}
document.addEventListener('click', e => { if (e.target.closest('[data-mic]')) tocaMicrofone(); });
$('sairVoz').onclick = () => { saiDaVoz(); $('opcoes').close(); };
pintaVoz();
