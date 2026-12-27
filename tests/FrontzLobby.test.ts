import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameType,
} from "@openfront/engine-api/game/GameTypes";
import { JoinUsernameSchema } from "@openfront/engine-api/Schemas";
import {
  gangName,
  type LobbyEvents,
  Lobby,
  MAX_PLAYERS,
  type Shared,
  upToDate,
  type Wire,
} from "../src/frontz/lobby";
import { friendsFighting } from "../src/frontz/match";
import { scriptedGameStart } from "./util/ScriptedGame";

/** Browsers on one table: what one sends arrives at the other as plain JSON. */
function table() {
  const wires = new Map<string, Wire>();
  const wire = (me: string) => {
    const w: Wire = {
      me,
      send: (data, to) =>
        wires.get(to)?.onData(JSON.parse(JSON.stringify(data)), me),
      onData: () => {},
      onJoin: () => {},
      onLeave: () => {},
      close: () => {
        wires.delete(me);
        for (const o of wires.values()) o.onLeave(me);
      },
    };
    return w;
  };
  const sit = (me: string, name: string, color = 0, version = 1) => {
    const w = wire(me);
    const on = {
      change: vi.fn(),
      start: vi.fn<LobbyEvents["start"]>(),
      over: vi.fn(),
      closed: vi.fn(),
      outdated: vi.fn(),
    };
    const lobby = new Lobby(w, "host", on, version);
    lobby.set({ name, color, city: "parnu", level: 2 });
    for (const [peer, o] of wires) {
      o.onJoin(me);
      w.onJoin(peer);
    }
    wires.set(me, w);
    // The host's greeting can only arrive once this browser listens.
    w.onJoin("host");
    return { lobby, on, wire: w };
  };
  return { sit };
}

const launch = (lobby: Lobby) =>
  lobby.launch((players) => ({
    ...scriptedGameStart({
      gameMap: GameMapType.FrontzParnu,
      gameMapSize: GameMapSize.Normal,
      gameType: GameType.Private,
      difficulty: Difficulty.Medium,
    }),
    players,
  }));

const started = (on: { start: { mock: { calls: [Shared][] } } }) =>
  on.start.mock.calls[0][0];

describe("Frontz lobby", () => {
  it("shows everyone the same players, city and rivals", () => {
    const t = table();
    const host = t.sit("host", "Night Shift");
    const guest = t.sit("a", "Night Shift");
    expect(guest.lobby.seats).toEqual(host.lobby.seats);
    expect(guest.lobby.city).toBe("parnu");
    expect(guest.lobby.level).toBe(2);
    // Same name and colour asked for, but nobody shares either.
    expect(host.lobby.seats.map((s) => s.name)).toEqual([
      "Night Shift",
      "Night Shift 2",
    ]);
    expect(new Set(host.lobby.seats.map((s) => s.color)).size).toBe(2);
    host.lobby.set({
      name: "Night Shift",
      color: 0,
      city: "tallinn",
      level: 0,
    });
    expect(guest.lobby.city).toBe("tallinn");
  });

  it.each([
    ["Pärnu Boys", "Pärnu Boys"],
    ["Šefid & co!", "Sefid  co"],
    ["RK", "RK crew"],
    ["  ", "Night Shift"],
    ["🔥🔥🔥", "Night Shift"],
    ["...", "Night Shift"],
    ["A name that goes on and on", "A name that goes on"],
  ])("makes a name the engine takes from %j", (typed, name) => {
    expect(gangName(typed, "Night Shift")).toBe(name);
    expect(JoinUsernameSchema.safeParse(name).success).toBe(true);
  });

  it("turns the last one away when it is full", () => {
    const t = table();
    const host = t.sit("host", "Host");
    for (let i = 1; i < MAX_PLAYERS; i++) t.sit(`g${i}`, `Guest ${i}`);
    const late = t.sit("late", "Too late");
    expect(host.lobby.seats).toHaveLength(MAX_PLAYERS);
    expect(late.on.closed).toHaveBeenCalledWith("full");
  });

  it("seats nobody on another version, and says who has to reload", () => {
    const t = table();
    const host = t.sit("host", "Host", 0, 5);
    const old = t.sit("old", "Old", 0, 4);
    expect(old.on.closed).toHaveBeenCalledWith("older");
    expect(host.on.outdated).not.toHaveBeenCalled();
    const fresh = t.sit("fresh", "Fresh", 0, 6);
    expect(fresh.on.closed).toHaveBeenCalledWith("newer");
    expect(host.on.outdated).toHaveBeenCalled();
    // Not even one that skips the question.
    fresh.wire.send({ t: "hello", name: "Fresh", color: 0 }, "host");
    expect(host.lobby.seats).toHaveLength(1);
    t.sit("same", "Same", 0, 5);
    expect(host.lobby.seats).toHaveLength(2);
  });

  it("gives every player the same turns, with each move under its own name", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    const game = launch(host.lobby);
    const ga = started(a.on);
    const gb = started(b.on);
    expect(ga.info).toEqual(game.info);
    expect(new Set([game, ga, gb].map((g) => g.clientID)).size).toBe(3);

    expect(game.waiting()).toBe(true);
    ga.loaded();
    gb.loaded();
    expect(game.waiting()).toBe(false);

    ga.move({ type: "spawn", tile: 7 });
    gb.move({ type: "spawn", tile: 9 });
    const intents = game.moves();
    expect(intents).toEqual([
      { type: "spawn", tile: 7, clientID: ga.clientID },
      { type: "spawn", tile: 9, clientID: gb.clientID },
    ]);
    game.pass({ turnNumber: 0, intents }, [0, 123.5]);
    const got = ga.turns();
    expect(got).toEqual([
      { turn: { turnNumber: 0, intents }, check: [0, 123.5] },
    ]);
    expect(gb.turns()).toEqual(got);
    expect(ga.turns()).toEqual([]);
  });

  it("ignores what a guest may not do", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const game = launch(host.lobby);
    const ga = started(a.on);
    const send = (data: unknown) => a.wire.send(data, "host");
    send({ t: "move", intent: { type: "toggle_pause", paused: true } });
    send({
      t: "move",
      intent: { type: "mark_disconnected", isDisconnected: true },
    });
    send({ t: "move", intent: { type: "attack", targetID: null, troops: -5 } });
    send({ t: "move", intent: { type: "spawn", tile: 1.5 } });
    send({ t: "turn", game: game.info.gameID, turn: {} });
    send("nonsense");
    send(null);
    expect(game.moves()).toEqual([]);
    // A forged sender is overwritten.
    send({
      t: "move",
      intent: { type: "spawn", tile: 3, clientID: game.clientID },
    });
    expect(game.moves()[0].clientID).toBe(ga.clientID);
    for (let i = 0; i < 100; i++) ga.move({ type: "spawn", tile: i });
    expect(game.moves().length).toBeLessThanOrEqual(20);
  });

  it("listens to nobody but the host", () => {
    const t = table();
    t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    b.wire.send({ t: "over" }, "a");
    b.wire.send(
      { t: "lobby", seats: [], city: "berlin", level: 0, playing: true },
      "a",
    );
    expect(a.lobby.city).toBe("parnu");
    expect(a.lobby.seats).toHaveLength(3);
  });

  it("marks who leaves, and ends for everyone with the host", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    const game = launch(host.lobby);
    const gone = started(a.on).clientID;
    a.lobby.close();
    expect(game.moves()).toEqual([
      { type: "mark_disconnected", isDisconnected: true, clientID: gone },
    ]);
    expect(b.lobby.seats).toHaveLength(2);

    game.pause(true);
    expect(started(b.on).paused).toBe(true);
    host.lobby.leaveMatch();
    expect(b.on.over).toHaveBeenCalledOnce();
    expect(b.lobby.playing).toBe(false);
    // The lobby is still there for another round.
    launch(host.lobby);
    expect(b.on.start).toHaveBeenCalledTimes(2);
    host.lobby.close();
    expect(b.on.closed).toHaveBeenCalledWith("gone");
  });
});

test("the host is needed only while a friend can still win", () => {
  const needed = (o: {
    id?: string;
    alive?: boolean;
    gone?: boolean;
    over?: boolean;
    spawning?: boolean;
  }) =>
    friendsFighting(
      {
        gameOver: () => o.over ?? false,
        inSpawnPhase: () => o.spawning ?? false,
        playerViews: () =>
          [
            {
              clientID: () => o.id ?? "friend",
              isAlive: () => o.alive ?? true,
              isDisconnected: () => o.gone ?? false,
            },
          ] as never,
      },
      [{ clientID: "host" }, { clientID: "friend" }],
      "host",
    );
  expect(needed({})).toBe(true);
  expect(needed({ alive: false, spawning: true })).toBe(true);
  expect(needed({ alive: false })).toBe(false);
  expect(needed({ gone: true })).toBe(false);
  expect(needed({ over: true })).toBe(false);
  expect(needed({ id: "host" })).toBe(false);
  expect(needed({ id: "a rival gang" })).toBe(false);
});

test("the host learns whether friends would get the same version", async () => {
  const serve = (body: string, status = 200) =>
    vi.stubGlobal("fetch", async () => new Response(body, { status }));
  serve("5");
  expect(await upToDate(5)).toBe(true);
  expect(await upToDate(4)).toBe(false);
  // No such file: a dev server sends the page, a host its 404.
  serve("<!doctype html>");
  expect(await upToDate(5)).toBeUndefined();
  serve("", 404);
  expect(await upToDate(5)).toBeUndefined();
  vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
  expect(await upToDate(5)).toBeUndefined();
  vi.unstubAllGlobals();
});
