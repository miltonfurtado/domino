// Entrega o endereço de um servidor intermediário de voz (TURN) a quem está sentado numa mesa.
// A chave do serviço fica nos segredos do Supabase (METERED_APP e METERED_KEY) e nunca vai para a página.
// Sem os segredos, devolve uma lista vazia e a voz funciona só pela ligação direta entre os aparelhos.
const cabecalhos = {
  "Access-Control-Allow-Origin": "https://miltonfurtado.github.io",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Content-Type": "application/json",
};
const responde = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: cabecalhos });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cabecalhos });
  if (req.method !== "POST") return responde({ servidores: [] }, 405);
  const { codigo, token } = await req.json().catch(() => ({}));
  if (typeof codigo !== "string" || typeof token !== "string") return responde({ servidores: [] }, 400);

  const app = Deno.env.get("METERED_APP"), chave = Deno.env.get("METERED_KEY");
  if (!app || !chave || !/^[a-z0-9-]+$/i.test(app)) return responde({ servidores: [] });

  // a própria mesa diz se a pessoa está sentada nela
  const mesa = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/ver_mesa`, {
    method: "POST",
    headers: { apikey: req.headers.get("apikey") ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ codigo, token }),
  });
  await mesa.body?.cancel();
  if (!mesa.ok) return responde({ servidores: [] }, 403);

  try {
    const r = await fetch(`https://${app}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(chave)}`, { signal: AbortSignal.timeout(3000) });
    const lista = r.ok ? await r.json() : [];
    return responde({ servidores: Array.isArray(lista) ? lista.filter((x) => String(x?.urls).startsWith("turn")) : [] });
  } catch {
    return responde({ servidores: [] });
  }
});
