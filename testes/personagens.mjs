// Os três personagens em partidas inteiras, pela API da página, em tempo real. Mede conversas, falas e custo com o Google de mentira.
// Uso: node personagens.mjs [mesas] [alvo] [código do anfitrião]; sem o código, usa as falas prontas.
const url = process.env.URL_JOGO || 'http://localhost:8099/', [mesas, alvo, senha] = [+(process.argv[2] || 3), +(process.argv[3] || 50), process.argv[4]];
const dorme = t => new Promise(r => setTimeout(r, t)); let erros = 0; const ok = (c, m) => { if (!c) { erros++; console.log('FALHA', m); } };
const pede = async (fn, a) => { const r = await fetch(url + fn, { method: 'POST', body: JSON.stringify(a) }), j = await r.json(); if (!r.ok && fn !== 'personagens') throw Error(j.message); return j; };
const serve = (p, e, d) => [p / 10 | 0, p % 10].some(x => x === e || x === d);
const T0 = Date.now(), res = await Promise.all(Array.from({ length: mesas }, async () => {
  const m = await pede('criar_mesa', { nome: 'Milton' }), a = (acao, x = {}) => pede('agir_mesa', { ...m, acao, ...x });
  await a('computador'); await a('trocar', { valor: 1 }); await a('computador'); await a('computador'); await a('alvo', { valor: alvo }); await a('nivel', { valor: 2 });
  if (senha) { ok((await pede('personagens', { ...m, acao: 'liga', ia: true, senha: 'errado123' })).senha, 'código errado recusado'); ok((await pede('personagens', { ...m, acao: 'liga', ia: true, ouvem: false, senha })).ok, 'código certo aceito'); }
  let s = await a('comecar'); ok(s.jogadores.map(x => x.quem || '-').sort().join() === '-,aristides,bebeto,ze', 'elenco'); ok(s.ia === !!senha, 'ia');
  const r = { mesa: m.codigo, eventos: {}, falas: [], comSom: 0 }; let ev = 0, fn = 0, pedindo = false, pensa = 0, t0 = Date.now();
  while (s.fase !== 'fim_jogo') {
    s = await pede('ver_mesa', m);
    for (const e of s.eventos) if (e.n > ev) { r.eventos[e.tipo] = (r.eventos[e.tipo] || 0) + 1; if (e.tipo === 'tentou') { ok(s.jogadores[e.lugar].quem === 'bebeto' && e.numero !== e.ponta, 'só o Bebeto tenta, e número que não serve'); } ev = e.n; }
    for (const f of s.falas) if (f.n > fn) { fn = f.n; r.falas.push(`${s.jogadores[f.lugar].quem}: ${f.texto}`); if (f.som) { r.comSom++; const b = Buffer.from(await pede('ouvir_fala', { ...m, fala: f.n }), 'base64'); ok(b.length > 24000, 'som da fala'); } }
    if (s.chama && !pedindo) { pedindo = true; pede('personagens', { ...m, acao: 'cena' }).then(x => ok(!x.erro, 'cena ' + x.erro)).finally(() => setTimeout(() => pedindo = false, 1500)); }
    if (s.fase === 'fim_mao') { await dorme(4000); await a('continuar'); }
    else if (s.fase === 'jogando' && s.vez === s.eu) {
      if (!pensa) pensa = Date.now() + 1500 + Math.random() * 4000;
      else if (Date.now() > pensa) { pensa = 0; const e = s.mesa.length ? s.mesa[0] / 10 | 0 : null, d = s.mesa.length ? s.mesa.at(-1) % 10 : null, p = s.obrigatoria ?? s.mao.find(p => e == null || serve(p, e, d));
        if (p == null) await a(s.monte ? 'comprar' : 'passar'); else await a('jogar', { pedra: p, lado: [p / 10 | 0, p % 10].includes(d) || d == null ? 'd' : 'e' }); }
    }
    await dorme(900);
  }
  r.minutos = +((Date.now() - t0) / 60000).toFixed(1); await dorme(12000); await a('sair'); return r;
}));
for (const r of res) console.log(r.mesa, r.minutos + ' min', JSON.stringify(r.eventos), r.falas.length + ' falas', r.comSom + ' com som', new Set(r.falas).size === r.falas.length ? 'sem repetição' : (r.falas.length - new Set(r.falas).size) + ' repetidas');
console.log(res[0].falas.slice(0, 40).join('\n')); console.log('erros', erros);
