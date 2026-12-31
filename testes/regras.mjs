// Joga partidas inteiras pela mesma porta que o navegador usa e confere cada passo com regras escritas à parte.
// Uso: PGHOST=... PGPORT=... PGUSER=... node regras.mjs [partidas por tamanho]
import pg from 'pg';
const db = new pg.Client(); await db.connect();
const rpc = async (f, a) => { const k = Object.keys(a);
  const r = await db.query(`select public.${f}(${k.map((x, i) => `${x} => $${i + 1}`).join(',')}) r`, k.map(x => a[x])); return r.rows[0].r; };
const falha = async p => { try { await p; } catch (e) { return e.message; } throw Error('deveria ter sido recusado'); };
const ok = (c, m) => { if (!c) throw Error('FALHOU: ' + m); };
const pts = m => m.reduce((s, p) => s + (p / 10 | 0) + p % 10, 0);
const serve = (p, e, d) => [p / 10 | 0, p % 10].some(x => x === e || x === d);
const tot = { maos: 0, bateu: 0, fechou: 0, empate: 0, compras: 0, passes: 0, maiorMao: 0, partidas: 0, recusas: 0 };
const N = +(process.argv[2] || 40);
for (const n of [2, 3, 4]) for (let g = 0; g < N; g++) {
  const a = await rpc('criar_mesa', { nome: 'J0' }), c = a.codigo, tk = [a.token];
  for (let i = 1; i < n; i++) tk.push((await rpc('entrar_mesa', { codigo: c.toLowerCase(), nome: 'J' + i })).token);
  if (n === 4) await falha(rpc('entrar_mesa', { codigo: c, nome: 'J5' }));
  await rpc('agir_mesa', { codigo: c, token: tk[0], acao: 'alvo', valor: [50, 100, 200][g % 3] });
  await falha(rpc('agir_mesa', { codigo: c, token: tk[1], acao: 'comecar' }));
  await rpc('agir_mesa', { codigo: c, token: tk[0], acao: 'comecar' });
  let placar = Array(n === 4 ? 2 : n).fill(0), saidaEsperada = null, passesSeguidos = 0;
  for (let passo = 0; ; passo++) {
    ok(passo < 5000, 'partida não termina');
    const v = []; for (const t of tk) v.push(await rpc('ver_mesa', { codigo: c, token: t }));
    const s = v[0];
    v.forEach((x, i) => { ok(x.eu === i, 'lugar'); ok(!('monte' in x && Array.isArray(x.monte)), 'monte exposto');
      if (x.fase === 'jogando') ok(!x.resultado && Object.keys(x.jogadores[0]).sort().join() === 'bot,n,nome,on,pronto,quem,voz', 'mão alheia exposta'); });
    const todas = [...v.flatMap(x => x.mao), ...s.mesa.map(p => { const [a, b] = [p / 10 | 0, p % 10]; return Math.min(a, b) * 10 + Math.max(a, b); })];
    ok(new Set(todas).size === todas.length && todas.length + s.monte === 28, 'pedras somam 28');
    s.mesa.forEach((p, i) => i && ok(s.mesa[i - 1] % 10 === (p / 10 | 0), 'corrente casa'));
    const maos = v.map(x => x.mao), lados = n === 4 ? 2 : n;
    if (s.fase !== 'jogando') {
      tot.maos++;
      const r = s.resultado, soma = Array(lados).fill(0); maos.forEach((m, i) => soma[i % lados] += pts(m));
      const e = s.mesa[0] / 10 | 0, d = s.mesa.at(-1) % 10;
      if (r.bateu !== null) { tot.bateu++; ok(maos[r.bateu].length === 0, 'bateu sem pedras'); ok(r.vence === r.bateu % lados, 'vencedor'); }
      else { tot.fechou++; ok(maos.every(m => m.length && m.every(p => !serve(p, e, d))), 'fechado de verdade');
        const min = Math.min(...soma), q = soma.filter(x => x === min).length;
        if (q > 1) { tot.empate++; ok(r.vence === null && r.ganho === 0, 'empate não pontua'); } else ok(soma[r.vence] === min, 'menor soma vence'); }
      if (r.vence !== null) { const g2 = soma.reduce((x, y) => x + y, 0) - soma[r.vence]; ok(r.ganho === g2, 'ganho'); placar[r.vence] += g2; }
      ok(JSON.stringify(placar) === JSON.stringify(s.placar), 'placar');
      saidaEsperada = r.proximo; const fim = Math.max(...placar) >= s.alvo; ok(fim === (s.fase === 'fim_jogo'), 'fim de jogo no alvo');
      if (r.vence === null) saidaEsperada = null; else ok(saidaEsperada % lados === r.vence, 'quem vence sai');
      for (let i = 0; i < n; i++) await rpc('agir_mesa', { codigo: c, token: tk[i], acao: 'continuar' });
      const x = await rpc('ver_mesa', { codigo: c, token: tk[0] }); ok(x.fase === 'jogando', 'próxima mão');
      if (fim) { ok(x.placar.every(p => p === 0) && x.mao_num === 1, 'revanche zera'); tot.partidas++; break; }
      if (saidaEsperada !== null) ok(x.vez === saidaEsperada, 'saída do vencedor');
      continue;
    }
    const w = s.vez, m = maos[w], e = s.mesa.length ? s.mesa[0] / 10 | 0 : null, d = s.mesa.length ? s.mesa.at(-1) % 10 : null;
    const ag = (acao, x = {}) => rpc('agir_mesa', { codigo: c, token: tk[w], acao, ...x });
    if (!s.mesa.length && saidaEsperada === null) {
      const t = maos.flat(), dob = t.filter(p => p % 11 === 0), certo = dob.length ? Math.max(...dob) : null;
      if (certo !== null) ok(m.includes(certo) && v[w].obrigatoria === certo, 'maior carroça sai'); else ok(pts([v[w].obrigatoria]) === Math.max(...t.map(p => pts([p]))), 'maior pedra sai');
      if (n === 4) ok(certo === 66, 'sena sai com quatro');
      const outra = m.find(p => p !== v[w].obrigatoria); await falha(ag('jogar', { pedra: outra, lado: 'd' })); tot.recusas++;
      await ag('jogar', { pedra: v[w].obrigatoria, lado: 'd' }); saidaEsperada = 0; continue;
    }
    const serveM = s.mesa.length ? m.filter(p => serve(p, e, d)) : m;
    const errado = (w + 1) % n; await falha(rpc('agir_mesa', { codigo: c, token: tk[errado], acao: 'jogar', pedra: maos[errado][0], lado: 'd' }));
    if (serveM.length) {
      await falha(ag('comprar')); await falha(ag('passar')); passesSeguidos = 0;
      const ruim = s.mesa.length ? m.find(p => !serve(p, e, d)) : undefined; if (ruim !== undefined) { await falha(ag('jogar', { pedra: ruim, lado: 'e' })); tot.recusas++; }
      const p = serveM[Math.random() * serveM.length | 0], aq = [p / 10 | 0, p % 10];
      const lado = !s.mesa.length ? 'd' : aq.includes(e) && (!aq.includes(d) || Math.random() < .5) ? 'e' : 'd';
      const x = await ag('jogar', { pedra: p, lado }); ok(x.mao.length === m.length - 1, 'pedra saiu da mão');
      if (x.fase === 'jogando') ok(x.vez === (w + 1) % n, 'vez anda');
    } else if (s.monte) { await falha(ag('passar')); const x = await ag('comprar'); tot.compras++; ok(x.mao.length === m.length + 1 && x.vez === w, 'comprou e segue na vez'); tot.maiorMao = Math.max(tot.maiorMao, x.mao.length); }
    else { await falha(ag('comprar')); const x = await ag('passar'); tot.passes++; ok(x.vez === (w + 1) % n, 'passou'); ok(++passesSeguidos < n, 'todos passaram sem fechar'); }
  }
  for (const t of tk) await rpc('agir_mesa', { codigo: c, token: t, acao: 'sair' });
  await falha(rpc('ver_mesa', { codigo: c, token: tk[0] }));
}
console.log('ok', tot); await db.end();
