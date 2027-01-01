/**
 * Cloudflare Pages serves this at /ice: a login for Cloudflare's TURN relay,
 * for friends whose browsers can't reach each other directly. Without a key
 * there is no relay, and the game plays on without it.
 */
interface Env {
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

/**
 * Seconds a login works, which a lobby should not outlast.
 * ponytail: anyone who opens the site can get one and use up the relay's free
 * traffic. If that happens, add a rate limit on /ice in Cloudflare.
 */
const TTL = 24 * 60 * 60;

export async function onRequestGet({ env }: { env: Env }): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN)
    return new Response(null, { status: 404, headers });
  const r = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl: TTL }),
    },
  ).catch(() => null);
  if (!r?.ok) {
    console.error(`No TURN login: ${r?.status ?? "no answer"}`);
    return new Response(null, { status: 502, headers });
  }
  return new Response(r.body, {
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
