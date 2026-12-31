// Serve o site e imita a API do Supabase sobre um Postgres local, com o papel anon. Usa só o psql (variáveis PGHOST, PGPORT, PGUSER).
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
const raiz = process.argv[2], porta = +(process.argv[3] || 8099);
const tipo = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const lit = v => v == null ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll("'", "''")}'`;
// uma conexão psql por vaga; cada pedido termina com uma linha de fim
class Vaga {
  constructor(papel = 'anon') { this.p = spawn('psql', ['-qAtX', '-v', 'VERBOSITY=verbose'], { stdio: ['pipe', 'pipe', 'pipe'] }); this.o = this.e = ''; this.p.stdout.on('data', d => { this.o += d; if (this.o.includes('#fim\n')) { const o = this.o.replace('#fim\n', '').trim(), e = this.e; this.o = this.e = ''; const f = this.f; this.f = null; setTimeout(() => f(o, e || this.e), 3); } }); this.p.stderr.on('data', d => this.e += d); this.p.stdin.write('set role ' + papel + '; set standard_conforming_strings=on;\n'); }
  roda(sql) { return new Promise(r => { this.f = (o, e) => r([o, e + this.e]); this.p.stdin.write(sql + ';\n\\echo #fim\n'); }); }
}
// A função "personagens" roda aqui dentro, com o banco local e um Google de mentira (testes/google-falso.mjs).
const servico = new Vaga('service_role'); let vez = Promise.resolve(); const emVez = f => vez = vez.then(f, f);
const chama = (fn, a) => `select public.${fn}(${Object.entries(a).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')})`;
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'http://banco', SUPABASE_SERVICE_ROLE_KEY: 'x', GEMINI_API_KEY: process.env.IA ? 'falsa' : undefined, CODIGO_ANFITRIAO: process.env.IA })[k] }, serve() { } };
const redeReal = globalThis.fetch; globalThis.fetch = async (u, o) => {
  u = String(u); if (u.includes('googleapis')) return (await import('./google-falso.mjs')).responde(u, o);
  if (!u.startsWith('http://banco/')) return redeReal(u, o);
  const [x, e] = await emVez(() => servico.roda(chama(u.split('/').pop(), JSON.parse(o.body)))); servico.e = '';
  return /ERROR/.test(e) ? new Response(e, { status: 400 }) : new Response(x || 'null');
};
const { atende } = await import('../servidor/personagens/index.ts');
const vagas = Array.from({ length: 8 }, () => new Vaga()), fila = [];
const roda = async sql => { while (!vagas.length) await new Promise(r => fila.push(r)); const v = vagas.pop(); try { return await v.roda(sql); } finally { v.e = ''; vagas.push(v); fila.shift()?.(); } };
http.createServer(async (q, r) => {
  if (q.method === 'POST') {
    let b = ''; for await (const x of q) b += x; const a = JSON.parse(b), fn = q.url.split('/').pop();
    if (fn === 'voz-rede') return r.writeHead(200, { 'content-type': 'application/json' }).end(process.env.TURN || '{"servidores":[]}');
    if (fn === 'personagens') { const x = await atende(new Request('http://x/', { method: 'POST', body: b })); return r.writeHead(x.status, { 'content-type': 'application/json' }).end(await x.text()); }
    if (!['criar_mesa', 'entrar_mesa', 'ver_mesa', 'agir_mesa', 'voz_mesa', 'ouvir_fala'].includes(fn)) { r.writeHead(404).end(); return; }
    const [o, e] = await roda(chama(fn, a));
    const m = e.match(/ERROR:\s+(\w{5}): (.*)/);
    if (m) r.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ code: m[1], message: m[2] }));
    else r.writeHead(200, { 'content-type': 'application/json' }).end(o || 'null');
    return;
  }
  const f = path.join(raiz, path.normalize(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  let c = fs.readFileSync(f); if (f.endsWith('jogo.js')) c = String(c).replace('? 2500 : 1000', process.env.RAPIDO ? '? 400 : 120' : '? 2500 : 1000').replace(/https:\/\/[a-z]+\.supabase\.co(?=\/rest\/v1\/rpc\/)/, `http://localhost:${porta}`);
  r.writeHead(200, { 'content-type': tipo[path.extname(f)] || 'text/plain' }).end(c);
}).listen(porta, () => console.log('no ar', porta));
