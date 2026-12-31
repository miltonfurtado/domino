// A página inteira (jsdom) com os personagens: legenda, voz do aparelho, som da IA, trocar, código do anfitrião e gravação para eles.
// Uso: URL_JOGO=... node personagens-pagina.mjs [código do anfitrião]; roda da pasta onde o jsdom está instalado.
import { createRequire } from 'node:module'; const { JSDOM, VirtualConsole } = createRequire(process.cwd() + '/')('jsdom');
const url = process.env.URL_JOGO || 'http://localhost:8099/', codigo = process.argv[2], dorme = t => new Promise(r => setTimeout(r, t)); let erros = 0; const pico = b => b.getChannelData().reduce((a, x) => Math.max(a, x), 0);
const ok = (c, m) => { console.log(c ? 'ok   ' : 'FALHA', m); if (!c) erros++; }, ate = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await dorme(60); } return false; };
async function abre(nome, hash = '') {
  const g = { faladas: [], tocadas: [], enviados: [] }, vc = new VirtualConsole(); vc.on('jsdomError', e => ok(0, 'js ' + (e.detail?.stack || e.message)));
  const d = await JSDOM.fromURL(url + hash, { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.fetch = async (u, o = {}) => { if (u.includes('personagens')) { g.enviados.push(JSON.parse(o.body)); u = new URL('/personagens', url).href; } return fetch(u, { ...o, signal: undefined }); };
    w.ResizeObserver = class { observe() { } }; w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => k === 'createLinearGradient' ? () => ({ addColorStop() { } }) : () => { }, set: () => true });
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    w.crypto.getRandomValues ??= a => globalThis.crypto.getRandomValues(a);
    w.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } }; w.speechSynthesis = { getVoices: () => [{ lang: 'en-US' }, { lang: 'pt-BR', name: 'A' }, { lang: 'pt_BR', name: 'B' }], cancel() { }, speak(u) { if (u.text.trim()) g.faladas.push(u); setTimeout(() => u.onend?.(), 300); } };
    const Fonte = class { connect(x) { return x; } start() { g.tocadas.push(this.buffer); setTimeout(() => this.onended?.(), 300); } stop() { } }, no = () => ({ connect(x) { return x; }, frequency: {}, Q: {}, gain: {} });
    w.AudioContext = class { state = 'running'; sampleRate = 48000; resume() { } createBuffer(_, n, t) { const x = new Float32Array(n); return { duration: n / t, getChannelData: () => x }; } createBufferSource() { return new Fonte(); } createBiquadFilter = no; createGain = no; async decodeAudioData() { return { duration: 2 }; } };
    w.OfflineAudioContext = class { constructor(_, n) { this.n = n; } createBufferSource() { return { connect() { }, start() { } }; } async startRendering() { return { getChannelData: () => new Float32Array(this.n).fill(.25) }; } };
    w.navigator.mediaDevices = { getUserMedia: async () => ({ getAudioTracks: () => [g.trilha = { stop() { this.parada = true; }, clone() { return this; } }] }) }; w.MediaStream = class { };
    w.MediaRecorder = class { state = 'inactive'; mimeType = 'audio/webm'; start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable({ data: new w.Blob(['x']) }); setTimeout(() => this.onstop()); } };
    w.Blob.prototype.arrayBuffer ??= async () => new ArrayBuffer(8);
  } });
  g.w = d.window; g.$ = x => g.w.document.querySelector(x); g.toca = x => { const e = g.$(x); e.dispatchEvent(new g.w.Event('pointerdown', { bubbles: true })); e.click(); };
  await ate(() => g.w.document.readyState === 'complete'); g.$('#nome').value = nome; return g;
}
const p = await abre('Milton'); p.toca('#criar'); ok(await ate(() => !p.$('#espera').hidden), 'mesa aberta'); ok(p.$('#falasDaMesa').hidden, 'sem personagem, sem opção de falas');
p.toca('#computador'); ok(await ate(() => /Seu Zé/.test(p.$('#lugares').textContent)), 'Seu Zé senta'); ok(!p.$('#falasDaMesa').hidden, 'opção de falas aparece');
const trocar = () => [...p.w.document.querySelectorAll('#lugares button')].find(x => x.textContent === 'Trocar'); trocar().click(); ok(await ate(() => /Dr\. Aristides/.test(p.$('#lugares').textContent)), 'Trocar põe o Dr. Aristides');
await dorme(300); p.toca('#computador'); await ate(() => p.w.document.querySelectorAll('#lugares .vago').length === 1);
const q = await abre('Ana', '#' + p.$('#letras').textContent); q.toca('#entrar'); ok(await ate(() => !q.$('#espera').hidden) && q.$('#controles').hidden, 'Ana entra e não vê os controles');
p.toca('[data-fala="ouvem"]'); await dorme(50); ok(p.$('#pedeCodigo').open, 'pede o código do anfitrião'); p.$('#codigoIA').value = 'errado-123'; p.toca('#confirmaCodigo');
ok(await ate(() => /anfitrião|ainda não foi ligada/.test(p.$('#aviso').textContent)), 'sem o código: ' + p.$('#aviso').textContent);
if (codigo) {
  await dorme(300); p.toca('[data-fala="ouvem"]'); await dorme(50); p.$('#codigoIA').value = codigo; p.toca('#confirmaCodigo');
  ok(await ate(() => p.$('[data-fala="ouvem"]').getAttribute('aria-pressed') === 'true'), 'com o código, a IA liga'); ok(await ate(() => !q.$('#notaIA').hidden && /gravação/.test(q.$('#notaIA').textContent)), 'Ana lê para onde vai o que se diz');
}
await dorme(300); p.toca('#comecar'); ok(await ate(() => !p.$('#jogo').hidden && !q.$('#jogo').hidden), 'partida começa');
ok(!p.$('#falas').hidden && p.$('#falar').hidden === !codigo, 'faixa de falas, botão de falar só com IA');
ok(await ate(() => p.$('#dita').textContent && q.$('#dita').textContent, 20000), 'legenda nos dois: ' + p.$('#dita').textContent);
ok(p.$('#adversarios .dizendo'), 'marca quem fala'); await dorme(1500);
if (codigo) ok(p.tocadas.some(b => b.duration > 2 && pico(b) > .34 && pico(b) < .39), 'som da IA tocado sem distorcer'); else ok(p.faladas.length && p.faladas.every(u => u.lang === 'pt-BR' && /pt/.test(u.voice.lang)) && q.faladas.length, 'o aparelho lê em português');
ok(!q.enviados.some(x => x.acao === 'cena'), 'só um aparelho pede as falas');
if (codigo) {
  p.toca('#falar'); await dorme(50); ok(p.$('#avisoIA').open && !p.trilha, 'antes de gravar, avisa'); p.toca('#aceitaIA'); await ate(() => p.$('#falar').textContent === 'Enviar'); ok(p.trilha, 'grava');
  await dorme(600); p.toca('#falar'); const antes = p.w.eval('elenco.visto'); ok(await ate(() => p.enviados.some(x => x.acao === 'ouve')), 'manda a gravação'); const a = p.enviados.find(x => x.acao === 'ouve').audio; ok(a.startsWith('UklGR') && Buffer.from(a, 'base64').length === 44 + 64000, 'WAV de 16 kHz'); ok(p.trilha.parada, 'microfone solto');
  ok(await ate(() => q.w.eval('elenco.visto') > antes, 25000), 'a resposta chega aos dois'); ok(!p.$('#aviso').classList.contains('on') || !/Tente/.test(p.$('#aviso').textContent), 'sem erro');
}
p.toca('#vozes'); ok(p.$('#vozes').textContent === 'Ouvir os personagens', 'cala os personagens neste aparelho');
p.toca('#sair2'); await dorme(400); ok(!p.$('#inicio').hidden && p.w.eval('elenco.visto') === null, 'sair limpa as falas'); q.toca('#sair2'); await dorme(400); console.log('erros', erros); process.exit(erros ? 1 : 0);
