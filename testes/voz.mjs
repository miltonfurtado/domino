// Várias pessoas na mesma mesa, cada uma com a página inteira (jsdom) e o WebRTC de verdade (@roamhq/wrtc).
// O microfone de cada uma toca um tom próprio; o teste mede quais tons chegam em cada aparelho.
import { createRequire } from 'node:module'; const rq = createRequire(process.cwd() + '/'); const { JSDOM, VirtualConsole } = rq('jsdom'), wrtc = rq('@roamhq/wrtc');
export const URL_ = process.env.PAGINA || 'http://localhost:8099/', dorme = t => new Promise(r => setTimeout(r, t));
const TONS = [400, 700, 1100, 1700, 2300]; let erros = 0; export const ok = (c, m) => { console.log(c ? '  ok   ' : '  FALHA', m); if (!c) erros++; }; export const fim = () => { console.log(erros ? `${erros} falhas` : 'tudo certo'); process.exit(erros ? 1 : 0); };
function tom(hz) { // 10 ms por vez, 48 kHz
  const fonte = new wrtc.nonstandard.RTCAudioSource(), t = fonte.createTrack(); let i = 0;
  const rel = setInterval(() => { if (t.readyState === 'ended') return clearInterval(rel); const a = new Int16Array(480); for (let k = 0; k < 480; k++, i++) a[k] = 9000 * Math.sin(2 * Math.PI * hz * i / 48000); fonte.onData({ samples: a, sampleRate: 48000, bitsPerSample: 16, channelCount: 1, numberOfFrames: 480 }); }, 10);
  return t;
}
const forca = (a, sr, hz) => { let re = 0, im = 0; for (let i = 0; i < a.length; i++) { const w = 2 * Math.PI * hz * i / sr; re += a[i] * Math.cos(w); im += a[i] * Math.sin(w); } return 2 * Math.hypot(re, im) / a.length; };
export async function pessoa(i, { mic = true, politica } = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { erros++; console.log('  ERRO JS', i, e.detail?.stack || e.message); });
  const g = { i, mic, sons: new Set(), pcs: [], trilhas: [], cortado: false };
  const d = await JSDOM.fromURL(URL_ + (g.hash || ''), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.fetch = (u, o = {}) => g.cortado ? Promise.reject(new Error('sem rede')) : fetch(u, { ...o, signal: undefined, keepalive: false });
    w.ResizeObserver = class { observe() { } }; w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => k === 'createLinearGradient' ? () => ({ addColorStop() { } }) : () => { }, set: () => true });
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    w.crypto.getRandomValues ??= a => globalThis.crypto.getRandomValues(a);
    w.RTCPeerConnection = class extends wrtc.RTCPeerConnection { constructor(c) { super({ ...c, ...(politica ? { iceTransportPolicy: politica } : {}) }); g.pcs.push(this); } }; w.MediaStream = wrtc.MediaStream;
    w.navigator.mediaDevices = { getUserMedia: async () => { if (!g.mic) { const e = new Error('não'); e.name = 'NotAllowedError'; throw e; } const t = tom(TONS[i]); g.trilhas.push(t); return new wrtc.MediaStream([t]); } };
    w.Audio = class { set srcObject(v) { this.sink?.stop(); this.sink = null; this.v = v; if (v) { const k = this.sink = new wrtc.nonstandard.RTCAudioSink(v.getAudioTracks()[0]); k.ondata = x => { this.ultimo = x; this.quando = Date.now(); this.buf = (this.buf || []); this.buf.push(...x.samples); if (this.buf.length > 24000) this.buf.splice(0, this.buf.length - 24000); this.sr = x.sampleRate; }; } g.sons.add(this); } get srcObject() { return this.v; } play() { return Promise.resolve(); } };
  } });
  g.w = d.window; g.$ = id => g.w.document.getElementById(id); await new Promise(r => g.w.addEventListener('load', r));
  g.toca = q => (typeof q === 'string' ? g.w.document.querySelector(q) : q).click();
  g.ouve = async () => { for (const a of g.sons) a.buf = []; await dorme(700); const t = new Set(); for (const a of g.sons) if (a.sink && a.buf?.length > 4000) TONS.forEach((hz, k) => forca(a.buf, a.sr, hz) > 500 && t.add(k)); return [...t].sort().join(''); };
  g.icone = () => g.w.document.querySelector('#jogo [data-mic]').className; g.aviso = () => g.$('aviso').classList.contains('on') ? g.$('aviso').textContent : '';
  g.nome = ['Milton', 'Ana', 'Zé', 'Bia', 'Rui'][i]; g.$('nome').value = g.nome; return g;
}
export const abreMesa = async g => { g.toca('#criar'); await ate(() => !g.$('espera').hidden); return g.$('letras').textContent; };
export const entra = async (g, c) => { g.$('codigo').value = c; g.toca('#entrar'); await ate(() => !g.$('espera').hidden || !g.$('jogo').hidden); };
export const ate = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return Date.now() - t; await dorme(100); } return null; };
export const espera = async (g, t, ms) => ate(async () => await g.ouve() === t, ms);

if (process.argv[1].endsWith('voz.mjs')) {
  const p = []; for (let i = 0; i < 4; i++) p.push(await pessoa(i));
  const c = await abreMesa(p[0]); for (const x of p.slice(1)) await entra(x, c);
  console.log('mesa', c, '- quatro pessoas');
  await dorme(1500); ok(p.every(x => x.pcs.length === 0 && x.trilhas.length === 0), 'ninguém tocou: nenhum microfone aberto, nenhuma ligação');
  p[0].toca('#espera [data-mic]'); p[1].toca('#espera [data-mic]');
  let t = await espera(p[1], '0'); ok(t != null, `Ana ouve Milton (${t} ms)`); ok(await p[0].ouve() === '1', 'Milton ouve Ana');
  ok(await p[2].ouve() === '' && !p[2].pcs.length && !p[2].trilhas.length, 'Zé, que não tocou, não ouve nem manda');
  p[2].toca('#espera [data-mic]'); p[3].toca('#espera [data-mic]');
  for (const [i, e] of ['123', '023', '013', '012'].entries()) { t = await espera(p[i], e); ok(t != null, `${p[i].nome} ouve ${e} (${t} ms)`); }
  p[0].toca('#duplas'); await dorme(500); p[0].toca('#comecar'); await ate(() => p.every(x => !x.$('jogo').hidden)); await dorme(3500);
  for (const [i, e] of ['123', '023', '013', '012'].entries()) ok(await p[i].ouve() === e, `partida começada, duplas trocadas: ${p[i].nome} ouve ${e}`);
  ok(p[0].w.document.querySelectorAll('#adversarios .navoz:not(.fechado)').length === 3, 'mesa mostra os três na conversa');
  ok(p[0].w.document.querySelectorAll('#adversarios .falando').length === 3, 'mesa marca quem fala');
  p[0].toca('#jogo header [data-mic]'); await dorme(400); ok(/fechado/.test(p[0].icone()), 'Milton fecha o microfone'); ok(await p[1].ouve() === '23', 'Ana deixa de ouvir Milton'); ok(await p[0].ouve() === '123', 'Milton segue ouvindo');
  await dorme(2500); ok(p[1].w.document.querySelectorAll('#adversarios .navoz.fechado').length === 1, 'Ana vê o microfone dele fechado');
  p[0].toca('#jogo header [data-mic]'); await dorme(400); ok(await p[1].ouve() === '023', 'abre de novo: Ana volta a ouvir');
  p[1].toca('#sairVoz'); ok(p[1].trilhas[0].readyState === 'ended', 'Ana sai da conversa: microfone solto'); t = await espera(p[0], '23', 8000); ok(t != null, 'os outros continuam entre si'); ok(await p[1].ouve() === '', 'Ana não ouve mais'); ok(!p[1].$('jogo').hidden, 'Ana segue na partida');
  p[1].toca('#jogo header [data-mic]'); t = await espera(p[0], '123'); ok(t != null, `Ana volta à conversa (${t} ms)`);
  p[2].toca('#sair2'); await dorme(300); ok(p[2].trilhas[0].readyState === 'ended' && p[2].w.eval('voz.pares.size') === 0, 'Zé sai da mesa: microfone solto e ligações fechadas'); t = await espera(p[0], '13', 8000); ok(t != null, 'Zé fora: os outros seguem'); ok(await p[2].ouve() === '', 'Zé não ouve mais a mesa');
  const r = await pessoa(4, { mic: false }); await entra(r, c); await dorme(1500); ok(!r.pcs.length, 'Rui entra no lugar do computador, fora da conversa');
  r.toca('#jogo header [data-mic]'); t = await espera(r, '013'); ok(t != null, `Rui com o microfone negado só ouve (${t} ms)`); console.log('        aviso:', r.aviso());
  r.mic = true; r.toca('#jogo header [data-mic]'); t = await espera(p[1], '034'); ok(t != null, `Rui libera o microfone: Ana ouve (${t} ms)`);
  // queda de internet de um deles
  p[3].cortado = true; for (const pc of p[3].pcs) pc.close(); t = await espera(p[0], '14', 40000); ok(t != null, `Bia sem internet: sai da conversa dos outros (${t} ms)`);
  p[3].cortado = false; t = await espera(p[0], '134', 60000); ok(t != null, `Bia volta (${t} ms)`); t = await espera(p[3], '014', 30000); ok(t != null, `Bia ouve todos (${t} ms)`);
  fim();
}
