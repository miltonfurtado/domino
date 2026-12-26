// Confere o desenho da corrente em milhares de mãos: nada se sobrepõe e pedras vizinhas se encostam pelo número certo.
import fs from 'node:fs'; const src = fs.readFileSync(process.argv[2], 'utf8');
const pega = n => { const i = src.indexOf('function ' + n + '('); let d = 0, k = src.indexOf('{', src.indexOf(')', i)); for (let j = k; ; j++) { if (src[j] === '{') d++; if (src[j] === '}' && !--d) return src.slice(i, j + 1); } };
const arruma = new Function('const lados=p=>[p/10|0,p%10];' + pega('braco') + pega('arruma') + ';return arruma')();
let ruins = 0, n = 0; const tipos = {};
const meias = q => { const r = q.ang * Math.PI / 180, vx = Math.sin(r) * -.5, vy = Math.cos(r) * .5; return [[q.x - vx, q.y - vy, q.p[0]], [q.x + vx, q.y + vy, q.p[1]]]; }; // topo da pedra girado
for (let t = 0; t < 3000; t++) {
  let pool = []; for (let a = 0; a < 7; a++) for (let b = a; b < 7; b++) pool.push([a, b]); pool.sort(() => Math.random() - .5);
  let m = [pool.pop()], esq = 0;
  for (; ;) { const e = m[0][0], d = m.at(-1)[1], i = pool.findIndex(p => p.includes(e) || p.includes(d)); if (i < 0) break; const [a, b] = pool.splice(i, 1)[0];
    if ((a === e || b === e) && (Math.random() < .5 || !(a === d || b === d))) { m.unshift(b === e ? [a, b] : [b, a]); esq++; } else m.push(a === d ? [a, b] : [b, a]); }
  for (let H = 4; H <= 16; H += 1) {
    const r = arruma(m.map(p => p[0] * 10 + p[1]), esq, H), c = r.cx; n++;
    const bate = (a, b) => Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2) > .01 && Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2) > .01;
    const erro = k => { ruins++; tipos[k] = (tipos[k] || 0) + 1; };
    c.forEach((a, i) => { c.slice(i + 1).forEach(b => bate(a, b) && erro('sobreposta')); if (bate(a, r.e) || bate(a, r.d)) erro('ponta em cima de pedra');
      const b = c[i + 1]; if (b) { const dobra = a.p[0] === a.p[1] || b.p[0] === b.p[1], de = (q, k) => k < esq ? meias(q).reverse() : meias(q), x = de(a, i)[1], y = de(b, i + 1)[0], dist = Math.hypot(x[0] - y[0], x[1] - y[1]);
        if (x[2] !== y[2]) erro('número'); if (dist > (dobra ? 1.6 : 1.01)) erro('longe'); } });
  }
}
console.log(n, 'desenhos,', ruins, 'problemas', tipos);
