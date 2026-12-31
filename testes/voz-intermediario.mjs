// Voz só pelo servidor intermediário (coturn local), como nas redes que bloqueiam a ligação direta.
process.env.PAGINA ??= 'http://localhost:8100/';
const { pessoa, abreMesa, entra, espera, ok, fim } = await import('./voz.mjs');
const politica = process.argv[2] === 'um' ? [, 'relay'] : ['relay', 'relay'];
const p = [await pessoa(0, { politica: politica[0] }), await pessoa(1, { politica: politica[1] })]; const c = await abreMesa(p[0]); await entra(p[1], c);
for (const x of p) x.toca('#espera [data-mic]');
let t = await espera(p[1], '0', 15000); ok(t != null, `Ana ouve Milton pelo intermediário (${t} ms)`); ok(await espera(p[0], '1', 3000) != null, 'Milton ouve Ana');
const mede = async () => { let b = 0; for (const r of (await p[0].pcs.at(-1).getStats()).values()) if (r.type === 'transport' || r.type === 'candidate-pair' && r.nominated) b = Math.max(b, r.bytesSent + r.bytesReceived); return b; };
const a = await mede(); await new Promise(r => setTimeout(r, 6000)); const b = await mede(); console.log('ida e volta, sem cabeçalhos de rede:', Math.round((b - a) * 8 / 6000), 'kbit/s'); fim();
