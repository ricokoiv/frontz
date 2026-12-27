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
  const sit = (
    me: string,
    name: string,
    color = 0,
    version = 1,
    who?: string,
  ) => {
    const w = wire(me);
    const on = {
      change: vi.fn(),
      start: vi.fn<LobbyEvents["start"]>(),
      over: vi.fn(),
      closed: vi.fn(),
      outdated: vi.fn(),
    };
    const lobby = new Lobby(w, "host", on, version, who);
    lobby.set({ name, color, city: "parnu", level: 2, mode: "ffa" });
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
      mode: "ffa",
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

  it("keeps score over rematches, and through a reload", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const b = t.sit("b", "Bravo");
    const wins = (l: Lobby) =>
      Object.fromEntries(l.seats.map((s) => [s.name, s.wins]));
    const first = launch(host.lobby);
    const id = started(a.on).clientID;
    // Only the host keeps score.
    started(b.on).won([id]);
    expect(wins(host.lobby).Alpha).toBe(0);
    first.won([id]);
    first.won([id]);
    first.won(["nobody"]);
    expect(wins(b.lobby)).toEqual({ Host: 0, Alpha: 1, Bravo: 0 });

    // A rematch goes straight on, without a trip to the menu.
    const second = launch(host.lobby);
    expect(b.on.over).not.toHaveBeenCalled();
    expect(b.on.start).toHaveBeenCalledTimes(2);
    second.pass({ turnNumber: 0, intents: [] });
    expect(b.on.start.mock.calls[1][0].turns()).toHaveLength(1);
    second.won([second.clientID]);

    a.lobby.close();
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(wins(b.lobby)).toEqual({ Host: 1, Alpha: 1, Bravo: 0 });
    expect(JSON.stringify(b.lobby.seats)).not.toContain("alpha's tab");
  });

  it("lets players pick sides, and pins them there", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    const menu = { name: "Host", color: 0, city: "parnu", level: 2 };
    const sides = (l: Lobby) => l.seats.map((s) => s.side);
    host.lobby.set({ ...menu, mode: "two" });
    expect(b.lobby.mode).toBe("two");
    // Newcomers fill the smaller side.
    expect(sides(b.lobby)).toEqual([0, 1, 0]);

    b.lobby.takeSide("b", 1);
    expect(sides(a.lobby)).toEqual([0, 1, 1]);
    // Not someone else's, and not a side that isn't there.
    a.lobby.takeSide("b", 0);
    a.lobby.takeSide("a", 3);
    a.wire.send({ t: "side", side: 9 }, "host");
    expect(sides(host.lobby)).toEqual([0, 1, 1]);
    host.lobby.takeSide("a", 0);
    // A new name keeps the side.
    a.lobby.set({ ...menu, name: "Al", mode: "ffa" });
    expect(sides(b.lobby)).toEqual([0, 0, 1]);

    const game = launch(host.lobby);
    expect(game.info.players.map((p) => p.teamIndex)).toEqual([0, 0, 1]);
    // A side wins together.
    game.won([game.clientID, started(a.on).clientID]);
    expect(b.lobby.seats.map((s) => s.wins)).toEqual([1, 1, 0]);

    host.lobby.set({ ...menu, mode: "ffa" });
    expect(launch(host.lobby).info.players[0]).not.toHaveProperty("teamIndex");
  });

  it("passes on emojis", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const game = launch(host.lobby);
    const ga = started(a.on);
    ga.move({ type: "emoji", recipient: "AllPlayers", emoji: 3 });
    expect(game.moves()).toEqual([
      {
        type: "emoji",
        recipient: "AllPlayers",
        emoji: 3,
        clientID: ga.clientID,
      },
    ]);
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

  it("brings a player back into the running match after a reload", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const b = t.sit("b", "Bravo");
    const game = launch(host.lobby);
    const { clientID } = started(a.on);
    game.pass({ turnNumber: 0, intents: [] });
    a.wire.close();
    game.moves();
    expect(game.returning()).toBe(false);

    const again = t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(game.returning()).toBe(true);
    // Not before they have the game the turn belongs to.
    game.pass({ turnNumber: 1, intents: [] });
    expect(again.on.start).not.toHaveBeenCalled();
    game.bringBack("the game", 2);
    expect(game.returning()).toBe(false);
    const back = started(again.on);
    expect(back.clientID).toBe(clientID);
    expect(back.resume).toMatchObject({ turn: 2, snapshot: "the game" });
    const intents = game.moves();
    expect(intents).toEqual([
      { type: "mark_disconnected", isDisconnected: false, clientID },
    ]);
    game.pass({ turnNumber: 2, intents });
    expect(back.turns().map((x) => x.turn.turnNumber)).toEqual([2]);
    back.move({ type: "spawn", tile: 7 });
    expect(game.moves()).toEqual([{ type: "spawn", tile: 7, clientID }]);
    // Nobody else noticed.
    expect(b.on.start).toHaveBeenCalledOnce();
    // Still the same player when it comes to the score.
    game.won([clientID]);
    expect(b.lobby.seats.find((s) => s.name === "Alpha")?.wins).toBe(1);
  });

  it("replaces a connection that broke unnoticed", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const game = launch(host.lobby);
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(a.on.closed).toHaveBeenCalledWith("moved");
    expect(host.lobby.seats).toHaveLength(2);
    expect(game.returning()).toBe(true);
    // The same page can find its way back too.
    const b = t.sit("b", "Bravo");
    const next = launch(host.lobby);
    b.wire.onLeave("host");
    expect(b.lobby.lost).toBe(true);
    b.wire.onJoin("host");
    expect(next.returning()).toBe(true);
    next.pass({ turnNumber: 5, intents: [] });
    next.bringBack("the game", 6);
    expect(b.lobby.lost).toBe(false);
    expect(b.on.start).toHaveBeenCalledTimes(2);
    expect(b.on.closed).not.toHaveBeenCalled();
  });

  it("keeps turns that overtake the game they belong to", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const game = launch(host.lobby);
    a.wire.onLeave("host");
    const turn = { turnNumber: 8, intents: [] };
    host.wire.send({ t: "turn", game: game.info.gameID, turn }, "a");
    // Not for the match that missed the ones before.
    expect(started(a.on).turns()).toEqual([]);
    a.wire.onJoin("host");
    game.bringBack("the game", 8);
    expect(a.on.start.mock.calls[1][0].turns()).toEqual([{ turn }]);
  });

  it("brings nobody back who left, or to a match that is over", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const b = t.sit("b", "Bravo");
    const game = launch(host.lobby);
    a.lobby.leaveMatch();
    a.lobby.close();
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(game.returning()).toBe(false);

    b.wire.onLeave("host");
    b.wire.onJoin("host");
    game.bringBack(null, 9);
    expect(b.on.over).toHaveBeenCalledOnce();
    expect(b.lobby.lost).toBe(false);
    // The match ended while they were away.
    launch(host.lobby);
    b.wire.onLeave("host");
    host.wire.onLeave("b");
    host.lobby.leaveMatch();
    b.wire.onJoin("host");
    expect(b.on.over).toHaveBeenCalledTimes(2);
  });

  it("gives up on a host who stays gone", () => {
    vi.useFakeTimers();
    try {
      const t = table();
      const host = t.sit("host", "Host");
      const a = t.sit("a", "Alpha");
      const b = t.sit("b", "Bravo");
      launch(host.lobby);
      host.wire.close();
      expect(a.on.closed).not.toHaveBeenCalled();
      // Leaving instead of waiting.
      b.lobby.leaveMatch();
      expect(b.on.closed).toHaveBeenCalledWith("gone");
      vi.advanceTimersByTime(60_000);
      expect(a.on.closed).toHaveBeenCalledExactlyOnceWith("gone");
      expect(b.on.closed).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets nobody come back as someone else", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const b = t.sit("b", "Bravo");
    const heard: string[] = [];
    const listen = b.wire.onData;
    b.wire.onData = (data, from) => {
      heard.push(JSON.stringify(data));
      listen(data, from);
    };
    const game = launch(host.lobby);
    const { clientID } = started(a.on);
    a.wire.close();
    // Everything about Alpha that the others can see, as Bravo's key.
    for (const who of ["a", "Alpha", clientID, "0"])
      b.wire.send({ t: "hello", name: "Alpha", color: 0, who }, "host");
    expect(game.returning()).toBe(false);
    game.moves();
    b.wire.send(
      { t: "move", intent: { type: "spawn", tile: 1, clientID } },
      "host",
    );
    expect(game.moves()[0].clientID).toBe(started(b.on).clientID);
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    game.bringBack("the game", 1);
    expect(heard.join()).toContain(clientID);
    expect(heard.join()).not.toContain("alpha's tab");
  });

  it("holds the seat of who lost the connection", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    for (let i = 2; i < MAX_PLAYERS; i++) t.sit(`g${i}`, `Guest ${i}`);
    launch(host.lobby);
    a.wire.close();
    const late = t.sit("late", "Too late");
    expect(late.on.closed).toHaveBeenCalledWith("full");
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(host.lobby.seats).toHaveLength(MAX_PLAYERS);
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
