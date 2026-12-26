// N pessoas, N navegadores, jogando só pelo toque na tela.
import { abre, dorme } from './shot.mjs';
const url = 'http://localhost:8098/', n = +process.argv[2], b = await abre(), T0 = Date.now();
const tam = [[360, 640], [390, 844], [412, 915], [844, 390]], ps = []; let erros = 0;
const ok = (c, m) => { if (!c) { erros++; console.log('FALHA', m); } };
for (let i = 0; i < n; i++) { const [w, h] = tam[i]; const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }); const p = await c.newPage(); p.on('pageerror', e => ok(0, 'js ' + e.message)); ps.push(p); }
await ps[0].goto(url, { waitUntil: 'domcontentloaded' }); await ps[0].fill('#nome', 'Milton'); await ps[0].click('#criar'); await ps[0].waitForSelector('#espera:not([hidden])');
const cod = await ps[0].textContent('#letras');
for (let i = 1; i < n; i++) { await ps[i].goto(url + '#' + cod, { waitUntil: 'domcontentloaded' }); await ps[i].fill('#nome', ['', 'Ana Beatriz', 'Zé Carlos', 'Wanderleia M.'][i]); await ps[i].click('#entrar'); await ps[i].waitForSelector('#espera:not([hidden])'); }
await dorme(400); if (n === 4) { await ps[0].screenshot({ path: `e${n}.png`, fullPage: true }); }
await ps[0].click('[data-alvo="50"]'); await dorme(200); await ps[0].click('#comecar');
const cont = { jogadas: 0, compras: 0, passes: 0, pontas: 0, maos: 0, partidas: 0, maxCorrente: 0, maxMao: 0, menorPedra: 99 };
const confere = p => p.evaluate(() => {
  const m = document.querySelector('#mesa').getBoundingClientRect(), r = [...document.querySelectorAll('#corrente .pedra')].map(e => e.getBoundingClientRect()), prob = [];
  for (const [i, a] of r.entries()) { if (a.left < m.left - 1 || a.right > m.right + 1 || a.top < m.top - 1 || a.bottom > m.bottom + 1) prob.push('fora da mesa'); for (const c of r.slice(i + 1)) if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 1 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 1) prob.push('sobreposta'); }
  const mao = [...document.querySelectorAll('#mao button')].map(e => e.getBoundingClientRect()); if (mao.some(a => a.bottom > innerHeight + 1 || a.left < -1 || a.right > innerWidth + 1)) prob.push('mão fora da tela ' + mao.length);
  if (document.documentElement.scrollWidth > innerWidth) prob.push('rolagem lateral'); if (m.height < 110) prob.push('mesa baixa ' + m.height + ' mão ' + mao.length);
  return { prob, n: r.length, mao: mao.length, u: r.length ? Math.min(...r.map(a => Math.min(a.width, a.height))) : 99, toque: mao.length ? Math.min(...mao.map(a => a.width)) : 99 };
});
const fotos = new Set(); let ultima = '';
while (Date.now() - T0 < 52000) {
  let fez = false;
  for (const [i, p] of ps.entries()) { if (await p.evaluate(() => document.querySelector('#jogo').hidden)) continue;
    const e = await p.evaluate(() => ({ fim: document.querySelector('#fim').open && !document.querySelector('#fim .forte').disabled, tit: document.querySelector('#fim h2')?.textContent, b: document.querySelector('#acoes button')?.textContent, serve: document.querySelectorAll('#mao .serve').length, ponta: document.querySelectorAll('.ponta').length, oc: document.body.classList.contains('ocupado') }));
    if (e.oc) continue;
    if (e.fim) { if (i === 0) { cont.maos++; if (/Vitória|venceu a/.test(e.tit)) cont.partidas++; } const k = 'fim' + /fechou|empatada/.test(e.tit); if (!fotos.has(k)) { fotos.add(k); await p.screenshot({ path: `f${n}-${k}.png` }); } await p.click('#fim .forte').catch(() => { }); fez = true; continue; }
    const c = await confere(p); c.prob.forEach(x => ok(0, `${n}p tela ${tam[i]} ${x} (corrente ${c.n})`)); cont.maxCorrente = Math.max(cont.maxCorrente, c.n); cont.maxMao = Math.max(cont.maxMao, c.mao); cont.menorPedra = Math.min(cont.menorPedra, Math.round(c.u));
    if (c.n >= 16 && !fotos.has('c' + i)) { fotos.add('c' + i); await p.screenshot({ path: `c${n}-${i}.png` }); }
    if (c.mao >= 11 && !fotos.has('m')) { fotos.add('m'); await p.screenshot({ path: `m${n}.png` }); }
    if (e.ponta) { if (!fotos.has('p')) { fotos.add('p'); await p.screenshot({ path: `p${n}.png` }); } cont.pontas++; await (Math.random() < .5 ? p.locator('.ponta').nth(Math.random() * 2 | 0).click({ timeout: 2000, force: true }) : p.locator('#acoes button').nth(Math.random() * 2 | 0).click()).catch(x => ok(0, 'ponta ' + x.message.slice(0, 200))); fez = true; }
    else if (e.serve) { cont.jogadas++; await p.locator('#mao .serve').nth(Math.random() * e.serve | 0).click({ timeout: 2000 }).catch(x => ok(0, 'mão ' + x.message.slice(0, 200))); fez = true; }
    else if (e.b) { /Comprar/.test(e.b) ? cont.compras++ : cont.passes++; if (!fotos.has(e.b)) { fotos.add(e.b); await p.screenshot({ path: `b${n}-${/Comprar/.test(e.b) ? 'compra' : 'passa'}.png` }); } await p.locator('#acoes button').first().click({ timeout: 2000 }).catch(() => { }); fez = true; }
  }
  if (!fez) await dorme(60);
}
console.log(n, 'jogadores', JSON.stringify(cont), 'erros', erros); await b.close();
