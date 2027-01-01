/**
 * Counts how often each player asks for a login to the relay (functions/ice.ts).
 * Cloudflare Pages has no rate limits of its own, so this is a Worker that only
 * the site can reach. Each Cloudflare location counts for itself.
 */
interface Env {
  LIMITER: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

/** An IPv6 connection has more addresses than can be counted: its network is. */
export function networkOf(ip: string) {
  if (!ip.includes(":")) return ip;
  const [start, end] = ip.split("::").map((s) => (s ? s.split(":") : []));
  const gap = end ? Array(8 - start.length - end.length).fill("0") : [];
  return [...start, ...gap, ...(end ?? [])].slice(0, 4).join(":");
}

export default {
  async fetch(request: Request, env: Env) {
    const key = networkOf(request.headers.get("X-Player-IP") ?? "");
    const { success } = await env.LIMITER.limit({ key });
    return new Response(null, { status: success ? 204 : 429 });
  },
};
