// Escolha do nível na página: padrão, troca, o que o convidado vê, e uma mão em cada nível. Fotos no claro e com escurecimento forçado.
import { abre, dorme } from './shot.mjs';
const url = process.env.URL_JOGO || 'http://localhost:8098/', b = await abre(); let er = 0; const ok = (c, m) => { console.log(c ? 'ok   ' : 'FALHA', m); if (!c) er++; };
const nova = async escuro => { const c = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1.5, colorScheme: escuro ? 'dark' : 'light', hasTouch: true, isMobile: true, reducedMotion: 'reduce' }), p = await c.newPage(); p.on('pageerror', e => ok(0, 'js ' + e.message)); if (escuro) await (await c.newCDPSession(p)).send('Emulation.setAutoDarkModeOverride', { enabled: true }); return p; };
await Promise.all([1, 2, 3].map(async nv => {
  const p = await nova(nv === 2), q = await nova(), nome = ['', 'fácil', 'médio', 'difícil'][nv];
  await p.goto(url, { waitUntil: 'domcontentloaded' }); await p.fill('#nome', 'Teste'); await p.click('#criar'); await p.waitForSelector('#espera:not([hidden])');
  ok(await p.getAttribute('[data-nivel="1"]', 'aria-pressed') === 'true', 'começa no fácil');
  const cod = await p.textContent('#letras');
  await q.goto(url + '#' + cod, { waitUntil: 'domcontentloaded' }); await q.fill('#nome', 'Ana'); await q.click('#entrar'); await q.waitForSelector('#espera:not([hidden])');
  await p.click('#computador'); await dorme(400);
  if (nv > 1) { await p.click(`[data-nivel="${nv}"]`); await dorme(500); }
  ok(await p.getAttribute(`[data-nivel="${nv}"]`, 'aria-pressed') === 'true' && await p.locator('#niveis [aria-pressed=true]').count() === 1, 'marcado: ' + nome);
  await dorme(1300); ok((await q.textContent('#aguarde')).includes('no nível ' + nome) && await q.isHidden('#niveis'), 'convidado lê o nível ' + nome + ' e não muda');
  await p.screenshot({ path: `n-${nv}.png`, fullPage: true });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#niveis button')].every(x => x.scrollWidth <= x.clientWidth)), 'cabe em 360 px');
  await p.click('#comecar'); await p.waitForSelector('#jogo:not([hidden])'); await p.click('#menu'); ok((await p.textContent('#notaSair')).includes(nome), 'menu diz o nível'); await p.click('#opcoes [data-fecha]');
  const joga = async pg => { const f = pg.locator('#fim[open] .forte:not([disabled])'); if (await f.count()) return 'fim'; const a = pg.locator('#acoes button'); if (await a.count()) return void await a.first().click({ timeout: 800 }).catch(() => { }); const m = pg.locator('#mao .serve'); if (await m.count()) await m.first().click({ timeout: 800 }).catch(() => { }); };
  const T = Date.now(); let fim; while (Date.now() - T < 80000 && !fim) { fim = await joga(p); await joga(q); await dorme(80); } ok(fim, 'mão inteira no nível ' + nome);
  await q.evaluate(() => sai()); await p.evaluate(() => sai()); await dorme(400);
}));
console.log('erros', er); await b.close();
