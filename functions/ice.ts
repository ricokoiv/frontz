/**
 * Cloudflare Pages serves this at /ice: a login for Cloudflare's TURN relay,
 * for friends whose browsers can't reach each other directly. Without a key and
 * the rate limit (limit/) there is no relay, and the game plays on without it.
 */
interface Env {
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  LIMIT?: { fetch(url: string, init: RequestInit): Promise<Response> };
}

/**
 * Seconds a login works, which a lobby should not outlast.
 * ponytail: anyone can get a few, and use up the relay's free traffic with
 * them. If that happens, ask for a Turnstile token here.
 */
const TTL = 24 * 60 * 60;

export async function onRequestGet({
  env,
  request,
}: {
  env: Env;
  request: Request;
}): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN || !env.LIMIT)
    return new Response(null, { status: 404, headers });
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  const asked = await env.LIMIT.fetch("https://limit/", {
    headers: { "X-Player-IP": ip },
  }).catch(() => null);
  if (!asked?.ok) {
    if (asked?.status !== 429)
      console.error(`No rate limit: ${asked?.status ?? "no answer"}`);
    return new Response(null, {
      status: asked?.status === 429 ? 429 : 502,
      headers,
    });
  }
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
