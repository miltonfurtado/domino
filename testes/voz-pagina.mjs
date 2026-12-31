// Quem está na conversa mas com o jogo fora da tela é coberto pelo computador depois de 45 s, sem cair da voz.
const { pessoa, abreMesa, entra, espera, ate, ok, fim } = await import('./voz.mjs');
const p = [await pessoa(0), await pessoa(1)], c = await abreMesa(p[0]); await entra(p[1], c); for (const x of p) x.toca('#espera [data-mic]'); await espera(p[1], '0', 15000);
p[0].toca('#comecar'); await ate(() => !p[1].$('jogo').hidden);
Object.defineProperty(p[1].w.document, 'hidden', { value: true }); const n = () => p[0].w.eval("s.eventos.filter(e => e.lugar === 1 && /jogou|comprou|passou/.test(e.tipo)).length");
const joga = setInterval(() => { const b = p[0].w.document.querySelector('.ponta') || p[0].w.document.querySelector('#mao .serve') || p[0].w.document.querySelector('#acoes button'); b?.click(); }, 700);
const t = await ate(() => n() > 0, 56000); clearInterval(joga); ok(t > 40000 && t != null, `computador assume a vez da Ana (${t} ms)`); ok(await p[0].ouve() === '1' && await p[1].ouve() === '0', 'e os dois seguem conversando'); fim();
