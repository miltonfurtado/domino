// Computador, recarregar, sair no meio, assumir o lugar, sumir da mesa.
import { abre, dorme } from './shot.mjs'; import pg from 'pg';
const db = new pg.Client(); await db.connect(); const url = 'http://localhost:8098/', b = await abre(); let er = 0; const ok = (c, m) => { console.log(c ? 'ok   ' : 'FALHA', m); if (!c) er++; };
const nova = async () => { const p = await (await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })).newPage(); p.on('pageerror', e => ok(0, 'js ' + e.message)); return p; };
const p = await nova(), q = await nova();
await p.goto(url, { waitUntil: 'domcontentloaded' }); await p.click('#criar'); await dorme(100); ok(/nome/.test(await p.textContent('#aviso')), 'pede o nome');
await p.fill('#codigo', 'AAAA'); await p.fill('#nome', 'Milton'); await p.click('#entrar'); await dorme(300); ok(/Não achei a mesa/.test(await p.textContent('#aviso')), 'código errado explicado');
await p.click('#criar'); await p.waitForSelector('#espera:not([hidden])'); ok(await p.isDisabled('#comecar'), 'não começa sozinho');
const cod = await p.textContent('#letras');
for (let i = 0; i < 3; i++) { await p.click('#computador'); await dorme(250); } ok(await p.isHidden('#computador') && await p.isVisible('#duplas'), 'mesa cheia com três computadores');
await p.locator('#lugares button').first().click(); await dorme(300); ok(await p.locator('#lugares .vago').count() === 1, 'tira um computador');
await q.goto(url + '#' + cod.toLowerCase(), { waitUntil: 'domcontentloaded' }); await q.fill('#nome', 'Ana'); await q.click('#entrar'); await dorme(400); ok(await q.isHidden('#controles'), 'convidado não vê os controles');
const ordem = async () => (await p.locator('#lugares li').allTextContents()).join('|'); const o1 = await ordem(); await p.click('#duplas'); await dorme(300); ok(o1 !== await ordem(), 'troca as duplas');
await p.click('#comecar'); await q.waitForSelector('#jogo:not([hidden])');
const joga = async pg => { const f = pg.locator('#fim[open] .forte:not([disabled])'); if (await f.count()) return f.click().catch(() => {}); const a = pg.locator('#acoes button'); if (await a.count()) return a.first().click({ timeout: 800 }).catch(() => { }); const m = pg.locator('#mao .serve'); if (await m.count()) return m.first().click({ timeout: 800 }).catch(() => { }); };
const T = Date.now(); let n = 0; while (Date.now() - T < 9000) { await joga(p); await joga(q); await dorme(80); }
const est = async () => (await db.query('select * from jogo.salas where codigo=$1', [cod])).rows[0];
let s = await est(); ok(s.evento_n > 6, 'computadores jogam: ' + s.evento_n + ' eventos');
const maoAntes = await p.locator('#mao button').count(); await p.reload({ waitUntil: 'domcontentloaded' }); await dorme(500); ok(await p.isVisible('#jogo') && Math.abs(await p.locator('#mao button').count() - maoAntes) <= 1, 'recarregar volta para a mesma mão');
await q.click('#menu'); await q.click('#sair2'); await dorme(500); ok(await q.isVisible('#inicio'), 'saiu para o início');
let j = (await db.query('select nome,bot from jogo.jogadores where codigo=$1', [cod])).rows; ok(j.find(x => x.nome === 'Ana').bot, 'computador assume o lugar de quem saiu');
await q.goto(url + '#' + cod, { waitUntil: 'domcontentloaded' }); await dorme(600); await q.fill('#nome', 'Bia'); await q.click('#entrar'); await dorme(500); ok(await q.isVisible('#jogo'), 'entra no meio no lugar do computador');
// some da mesa: fecha a página da Bia e envelhece a última consulta
await q.close(); const l = (await db.query("select lugar from jogo.jogadores where codigo=$1 and nome='Bia'", [cod])).rows[0].lugar;
for (const [t, ate] of [[0, 14000]]) { const T2 = Date.now(); let viu = false; await db.query("update jogo.jogadores set visto=now()-interval '60 seconds' where codigo=$1 and nome='Bia'", [cod]);
  const e0 = (await est()).evento_n; while (Date.now() - T2 < ate && !viu) { await joga(p); await dorme(100); viu = (await est()).eventos.some(e => e.n > e0 && e.lugar === l && ['jogou', 'passou', 'comprou'].includes(e.tipo)); } ok(viu, 'o computador joga por quem sumiu'); }
ok(/sem conexão/.test(await p.textContent('#adversarios')), 'mostra quem está sem conexão');
await p.context().setOffline(true); await dorme(6500); ok(/Sem conexão/.test(await p.textContent('#aviso')), 'avisa quando cai a internet'); await p.context().setOffline(false); await dorme(5000); const e1 = (await est()).evento_n; await joga(p); await dorme(2500); ok(await p.isVisible('#jogo'), 'volta depois da queda');
console.log('erros', er); await b.close(); await db.end();
