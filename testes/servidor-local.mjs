// Serve o site e imita a API do Supabase sobre um Postgres local, com o papel anon.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import pg from 'pg';
const raiz = process.argv[2], porta = +(process.argv[3] || 8099);
const db = new pg.Pool({ max: 8 }); db.on('connect', c => c.query('set role anon'));
const tipo = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
http.createServer(async (q, r) => {
  if (q.method === 'POST') {
    let b = ''; for await (const x of q) b += x; const a = JSON.parse(b), k = Object.keys(a), fn = q.url.split('/').pop();
    if (!['criar_mesa', 'entrar_mesa', 'ver_mesa', 'agir_mesa'].includes(fn)) { r.writeHead(404).end(); return; }
    try { const x = await db.query(`select public.${fn}(${k.map((n, i) => `${n} => $${i + 1}`).join(',')}) r`, k.map(n => a[n]));
      r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(x.rows[0].r)); }
    catch (e) { r.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ code: e.code, message: e.message })); }
    return;
  }
  const f = path.join(raiz, path.normalize(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  let c = fs.readFileSync(f); if (f.endsWith('jogo.js')) c = String(c).replace('? 2500 : 1000', process.env.RAPIDO ? '? 400 : 120' : '? 2500 : 1000').replace(/https:\/\/[a-z]+\.supabase\.co\/rest\/v1\/rpc\//, '/rpc/');
  r.writeHead(200, { 'content-type': tipo[path.extname(f)] || 'text/plain' }).end(c);
}).listen(porta, () => console.log('no ar', porta));
