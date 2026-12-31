// Imita o Google para testar sem chave: devolve falas e um tom no formato da documentação, e confere o que é enviado.
// Os tokens são estimados (texto: 1 a cada 3,5 letras; som: 25 por segundo, a 14 letras por segundo).
export const conta = { cenas: 0, vozes: 0, segundos: 0, ouviu: 0, texto: [], falhas: [] };
const FRASES = { ze: 'Uai, isso aí tá mais torto que cerca em ladeira, sô. Segura a porteira que lá vem mais uma.', aristides: 'Observem a tensão dialética entre as pontas: é praticamente um ensaio sobre a finitude, publicado em Lyon.', bebeto: 'Gente, que jogada liiinda! Foi minha? Não? Então foi nossa! Traz o pão de alho que eu tô ganhando!' };
export async function responde(u, o) {
  const c = JSON.parse(o.body), p = c.contents[0].parts;
  if (o.headers['x-goog-api-key'] !== 'falsa') conta.falhas.push('chave');
  await new Promise(r => setTimeout(r, u.includes('tts') ? 2500 : 900));
  if (process.env.GOOGLE_FORA) return new Response('{"error":{"code":429}}', { status: 429 });
  if (!u.includes('tts')) {
    const regra = c.systemInstruction.parts[0].text, quadro = p[0].text; conta.cenas++; if (p[1]) conta.ouviu++; if (conta.texto.length < 3 || p[1]) conta.texto.push(quadro);
    const el = [...regra.matchAll(/^- "(\w+)"/gm)].map(x => x[1]), n = Math.min(el.length, 1 + (Math.random() * 2.2 | 0));
    const falas = el.sort(() => Math.random() - .5).slice(0, n).map(quem => ({ quem, texto: FRASES[quem] + ' ' + conta.cenas, jeito: 'rindo baixo' })), t = JSON.stringify({ falas });
    return Response.json({ candidates: [{ content: { parts: [{ text: t }] } }], usageMetadata: { promptTokenCount: Math.round((regra + quadro).length / 3.5) + (p[1] ? 320 : 0), candidatesTokenCount: Math.round(t.length / 3.5) } });
  }
  const s = p[0].text.length / 14, m = Math.round(s * 24000), b = Buffer.alloc(44 + 2 * m); conta.vozes++; conta.segundos += s;
  b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * m, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * m, 40);
  for (let i = 0; i < m; i++) b.writeInt16LE(12000 * Math.sin(2 * Math.PI * 440 * i / 24000), 44 + 2 * i);
  return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: b.toString('base64') } }] } }], usageMetadata: { promptTokenCount: Math.round((p[0].text + p[0].speech_metadata.style).length / 3.5), candidatesTokenCount: Math.round(s * 25) } });
}
