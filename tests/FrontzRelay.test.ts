import { onRequestGet } from "../functions/ice";
import { iceServers } from "../src/frontz/lobby";

const env = { TURN_KEY_ID: "id", TURN_KEY_API_TOKEN: "secret" };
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
    const r = await onRequestGet({ env });
    expect(f.mock.calls[0][0]).toContain("/turn/keys/id/credentials/");
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const text = await r.text();
    expect(text).not.toContain("secret");
    expect(JSON.parse(text)).toEqual({ iceServers: servers });
  });

  test("is not asked for without a key", async () => {
    const f = answer(() => new Response());
    expect((await onRequestGet({ env: {} })).status).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });

  test("fails without giving away why", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(() => new Response("secret details", { status: 401 }));
    const r = await onRequestGet({ env });
    expect(r.status).toBe(502);
    expect(await r.text()).toBe("");
    answer(() => Promise.reject(new Error("offline")));
    expect((await onRequestGet({ env })).status).toBe(502);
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
