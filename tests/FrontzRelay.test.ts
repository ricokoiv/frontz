import { onRequestGet } from "../functions/ice";
import { networkOf } from "../limit/index";
import { iceServers } from "../src/frontz/lobby";

const limit = (status: number) => ({
  fetch: vi.fn(async (_: string, __: RequestInit) => {
    return new Response(null, { status });
  }),
});
const key = { TURN_KEY_ID: "id", TURN_KEY_API_TOKEN: "secret" };
const env = { ...key, LIMIT: limit(204) };
const ask = (env: object) =>
  onRequestGet({
    env,
    request: new Request("https://frontz.example/ice", {
      headers: { "CF-Connecting-IP": "1.2.3.4" },
    }),
  });
const servers = [
  { urls: ["turn:turn.cloudflare.com:3478"], username: "u", credential: "c" },
];
const answer = (r: () => Response | Promise<Response>) => {
  const f = vi.fn<typeof fetch>(async () => r());
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the relay's login", () => {
  test("comes from Cloudflare, without the key", async () => {
    const f = answer(() =>
      Response.json({ iceServers: servers }, { status: 201 }),
    );
    const r = await ask(env);
    expect(f.mock.calls[0][0]).toContain("/turn/keys/id/credentials/");
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const text = await r.text();
    expect(text).not.toContain("secret");
    expect(JSON.parse(text)).toEqual({ iceServers: servers });
  });

  test("is not asked for without a key", async () => {
    const f = answer(() => new Response());
    expect((await ask({})).status).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });

  test("is refused to who asks too often, or without a limit", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = answer(() => Response.json({ iceServers: servers }));
    const LIMIT = limit(429);
    expect((await ask({ ...key, LIMIT })).status).toBe(429);
    expect(LIMIT.fetch.mock.calls[0][1].headers).toEqual({
      "X-Player-IP": "1.2.3.4",
    });
    expect((await ask(key)).status).toBe(404);
    expect((await ask({ ...key, LIMIT: limit(500) })).status).toBe(502);
    const broken = { fetch: () => Promise.reject(new Error("gone")) };
    expect((await ask({ ...key, LIMIT: broken })).status).toBe(502);
    expect(f).not.toHaveBeenCalled();
  });

  test.each([
    ["1.2.3.4", "1.2.3.4"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:db8::6", "2001:db8:0:0"],
    ["2001:db8:1:2::", "2001:db8:1:2"],
    ["::1", "0:0:0:0"],
  ])("counts %s as %s", (ip, network) => {
    expect(networkOf(ip)).toBe(network);
  });

  test("fails without giving away why", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(() => new Response("secret details", { status: 401 }));
    const r = await ask(env);
    expect(r.status).toBe(502);
    expect(await r.text()).toBe("");
    answer(() => Promise.reject(new Error("offline")));
    expect((await ask(env)).status).toBe(502);
  });
});

describe("a lobby", () => {
  test("uses the relay it is given", async () => {
    answer(() => Response.json({ iceServers: servers }));
    expect(await iceServers()).toEqual(servers);
  });

  test("opens without one", async () => {
    answer(() => new Response(null, { status: 404 }));
    expect(await iceServers()).toBeUndefined();
    // A dev server answers with the game's page.
    answer(() => new Response("<!doctype html>"));
    expect(await iceServers()).toBeUndefined();
    answer(() => Promise.reject(new Error("offline")));
    expect(await iceServers()).toBeUndefined();
  });
});
