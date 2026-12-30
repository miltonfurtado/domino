import { abre, dorme } from './shot.mjs';
const url = 'http://localhost:8098/', b = await abre();
// nome, esquema, escurecimento do Chromium, css extra (cores medidas no print do Samsung)
const samsung = ':root{--mesa:#020a6c!important;--funda:#020b58!important;--borda:#020844!important;--amarelo:#61350f!important;--claro:#e4ecff!important}';
const casos = [['claro', 'light', false, ''], ['escuro', 'dark', false, ''], ['chrome', 'dark', true, ''], ['samsung', 'dark', false, samsung], ['samsunginv', 'dark', false, samsung + 'canvas{filter:invert(1) hue-rotate(180deg)}']];
await Promise.all(casos.map(async ([n, cs, forca, css]) => {
  const c = await b.newContext({ viewport: { width: 411, height: 740 }, deviceScaleFactor: 1.5, colorScheme: cs, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }), p = await c.newPage();
  p.on('pageerror', e => console.log(n, 'ERRO', e.message)); if (forca) await (await c.newCDPSession(p)).send('Emulation.setAutoDarkModeOverride', { enabled: true });
  await p.goto(url, { waitUntil: 'domcontentloaded' }); if (css) await p.addStyleTag({ content: css });
  await dorme(300); await p.screenshot({ path: `k-${n}-0.png` });
  await p.fill('#nome', 'Milton'); await p.click('#criar'); await p.waitForSelector('#espera:not([hidden])'); await p.click('#computador'); await dorme(300); await p.click('#comecar'); await p.waitForSelector('#jogo:not([hidden])');
  const T = Date.now(); let foto = 0;
  while (Date.now() - T < 28000) {
    if (await p.locator('#fim[open]').count()) break;
    const serve = p.locator('#mao .serve'), ac = p.locator('#acoes button'), nm = await p.locator('#corrente .pedra').count(), nmao = await p.locator('#mao button').count();
    if (await serve.count()) { if (nm >= 6 && !foto && nmao > await serve.count()) { foto = 1; await p.screenshot({ path: `k-${n}-1.png` }); } await serve.first().click({ timeout: 800 }).catch(() => { }); await dorme(120); }
    if (await ac.count()) await ac.first().click({ timeout: 800 }).catch(() => { }); await dorme(80);
  }
  if (await p.locator('#fim[open]').count()) await p.screenshot({ path: `k-${n}-2.png` });
  console.log(n, 'foto', foto, 'fundo', await p.evaluate(() => getComputedStyle(document.body).backgroundColor));
})); await b.close();
