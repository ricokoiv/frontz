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
  savedRules,
  type Shared,
  STANDARD,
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
      ping: async () => 42,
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
    who = `key of ${me}`,
  ) => {
    const w = wire(me);
    const on = {
      change: vi.fn(),
      start: vi.fn<LobbyEvents["start"]>(),
      over: vi.fn(),
      closed: vi.fn(),
      outdated: vi.fn(),
    };
    const keys = {
      who,
      sign: (text: string) => `${who}: ${text}`,
      check: (who: string, text: string, proof: string) =>
        proof === `${who}: ${text}`,
    };
    const lobby = new Lobby(w, "host", on, keys, "room", version);
    lobby.set({
      name,
      color,
      city: "parnu",
      level: 2,
      mode: "ffa",
      rules: STANDARD,
    });
    const others = [...wires];
    wires.set(me, w);
    for (const [peer, o] of others) {
      o.onJoin(me);
      w.onJoin(peer);
    }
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

test("only the way to the host has a ping", async () => {
  const t = table();
  const host = t.sit("host", "Host");
  const a = t.sit("a", "Alpha", 1);
  const b = t.sit("b", "Bravo", 2);
  const pings = (l: Lobby) => ["host", "a", "b"].map((p) => l.pingOf(p));
  for (const x of [host, a]) x.lobby.measure();
  await Promise.resolve();
  expect(pings(host.lobby)).toEqual([undefined, 42, 42]);
  expect(pings(a.lobby)).toEqual([42, undefined, undefined]);
  b.wire.close();
  expect(pings(host.lobby)).toEqual([undefined, 42, undefined]);
  a.wire.onLeave("host");
  expect(pings(a.lobby)).toEqual([undefined, undefined, undefined]);
  a.lobby.close();
});

describe("when the host goes", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Host, Alpha and Bravo in a match, three turns in. */
  function match(mode: "ffa" | "two" = "ffa") {
    const t = table();
    const host = t.sit("host", "Host", 0, 1, "host's tab");
    const a = t.sit("a", "Alpha", 1);
    const b = t.sit("b", "Bravo", 2, 1, "bravo's tab");
    const menu = {
      name: "Host",
      color: 0,
      city: "parnu",
      level: 2,
      rules: STANDARD,
    };
    host.lobby.set({ ...menu, mode });
    const game = launch(host.lobby);
    for (let turnNumber = 0; turnNumber < 3; turnNumber++)
      game.pass({ turnNumber, intents: [] });
    return { t, host, a, b, game, ga: started(a.on), gb: started(b.on) };
  }
  const numbers = (g: Shared) => g.turns().map((x) => x.turn.turnNumber);
  const marks = (g: Shared) =>
    Object.fromEntries(
      g
        .moves()
        .map((i) => [
          i.clientID,
          i.type === "mark_disconnected" && i.isDisconnected,
        ]),
    );

  it("lets the next player carry on where it was", () => {
    const { host, a, b, game, ga, gb } = match();
    host.wire.close();
    // It could be a hiccup.
    vi.advanceTimersByTime(3000);
    expect(a.lobby.host).toBe(false);
    expect(a.lobby.lost).toBe(true);
    ga.move({ type: "spawn", tile: 5 });
    vi.advanceTimersByTime(2000);
    expect(ga.host).toBe(true);
    expect(gb.host).toBe(false);
    expect(b.lobby.hostPeer).toBe("a");
    expect(b.lobby.invite).toBe("room.a");
    expect([a.lobby.lost, b.lobby.lost]).toEqual([false, false]);
    expect(ga.waiting()).toBe(false);
    expect(b.on.start).toHaveBeenCalledOnce();

    expect(numbers(ga)).toEqual([0, 1, 2]);
    const intents = ga.moves();
    expect(intents).toContainEqual({
      type: "spawn",
      tile: 5,
      clientID: ga.clientID,
    });
    expect(intents).toContainEqual({
      type: "mark_disconnected",
      isDisconnected: true,
      clientID: game.clientID,
    });
    ga.pass({ turnNumber: 3, intents });
    expect(numbers(gb)).toEqual([0, 1, 2, 3]);
    gb.move({ type: "spawn", tile: 6 });
    expect(ga.moves()).toEqual([
      { type: "spawn", tile: 6, clientID: gb.clientID },
    ]);
    // Colours stay, and the score counts on.
    expect(b.lobby.seats.map((s) => [s.name, s.color])).toEqual([
      ["Alpha", 1],
      ["Bravo", 2],
    ]);
    ga.won([gb.clientID]);
    expect(a.lobby.seats.map((s) => s.wins)).toEqual([0, 1]);
  });

  it("catches up who missed the last turns, and brings back who is ahead", () => {
    const { t, host, a, b, game, ga, gb } = match();
    const c = t.sit("c", "Charlie");
    const turn = (turnNumber: number) => ({
      t: "turn",
      game: game.info.gameID,
      turn: { turnNumber, intents: [] },
    });
    // The connection broke before the last ones reached everyone.
    host.wire.send(turn(3), "a");
    host.wire.close();
    vi.advanceTimersByTime(5000);
    expect(ga.returning()).toBe(false);
    ga.pass({ turnNumber: 4, intents: [] });
    expect(numbers(gb)).toEqual([0, 1, 2, 3, 4]);
    expect(c.on.start).not.toHaveBeenCalled();

    // Now Bravo is next, and Charlie was not in the match.
    a.wire.send(turn(5), "b");
    a.wire.close();
    vi.advanceTimersByTime(5000);
    expect(b.lobby.host).toBe(true);
    expect(c.lobby.hostPeer).toBe("b");
  });

  it("gives the whole game to who has turns the new host never got", () => {
    const { host, b, game, ga } = match();
    host.wire.send(
      {
        t: "turn",
        game: game.info.gameID,
        turn: { turnNumber: 3, intents: [] },
      },
      "b",
    );
    host.wire.close();
    vi.advanceTimersByTime(5000);
    expect(ga.returning()).toBe(true);
    ga.pass({ turnNumber: 3, intents: [] });
    ga.bringBack("the game", 4);
    expect(b.on.start).toHaveBeenCalledTimes(2);
    expect(numbers(b.on.start.mock.calls[1][0])).toEqual([]);
  });

  it("goes on at once when the host leaves the match to them", () => {
    const { host, a, b, game, ga } = match("two");
    const sides = b.lobby.seats.map((s) => s.side);
    host.lobby.leaveMatch(true);
    expect(ga.host).toBe(true);
    expect(b.on.over).not.toHaveBeenCalled();
    expect(marks(ga)[game.clientID]).toBe(true);
    // They stay in the lobby, but out of the match.
    expect(host.lobby.host).toBe(false);
    expect(host.lobby.lost).toBe(false);
    expect(host.on.start).not.toHaveBeenCalled();
    expect(ga.returning()).toBe(false);
    expect(a.lobby.seats.map((s) => s.name).sort()).toEqual([
      "Alpha",
      "Bravo",
      "Host",
    ]);
    expect(a.lobby.seats.find((s) => s.name === "Bravo")?.side).toBe(sides[2]);
    // And are in the next one.
    launch(a.lobby);
    expect(host.on.start).toHaveBeenCalledOnce();
  });

  it("waits out a hiccup of the host", () => {
    const { host, a, b, ga } = match();
    for (const x of [a, b]) x.wire.onLeave("host");
    vi.advanceTimersByTime(2000);
    for (const x of [a, b]) x.wire.onJoin("host");
    vi.advanceTimersByTime(60_000);
    expect(host.lobby.host).toBe(true);
    expect(ga.host).toBe(false);
    expect(a.lobby.lost).toBe(false);
  });

  it("takes nothing over while the others still have the host", () => {
    const { a, b, ga } = match();
    a.wire.onLeave("host");
    vi.advanceTimersByTime(20_000);
    expect(ga.host).toBe(false);
    expect(b.lobby.lost).toBe(false);
    vi.advanceTimersByTime(20_000);
    expect(a.on.closed).toHaveBeenCalledExactlyOnceWith("gone");
  });

  it("takes the old host back as a player", () => {
    const { host, a, b, game, ga } = match();
    // Cut off, with the match running on in their browser.
    for (const x of [a, b]) x.wire.onLeave("host");
    for (const peer of ["a", "b"]) host.wire.onLeave(peer);
    vi.advanceTimersByTime(5000);
    for (let turnNumber = 3; turnNumber < 50; turnNumber++)
      game.pass({ turnNumber, intents: [] });
    expect(ga.host).toBe(true);
    host.wire.onJoin("a");
    a.wire.onJoin("host");
    expect(host.lobby.host).toBe(false);
    expect(ga.host).toBe(true);
    expect(ga.returning()).toBe(true);
    ga.bringBack("the game", 3);
    const back = started(host.on);
    expect(back.clientID).toBe(game.clientID);
    expect(back.host).toBe(false);
  });

  it("lets a reload in through the link to the old host", () => {
    const { t, host, b, gb, ga } = match();
    host.wire.close();
    b.wire.close();
    vi.advanceTimersByTime(5000);
    expect(ga.host).toBe(true);
    const again = t.sit("b2", "Bravo", 2, 1, "bravo's tab");
    expect(again.lobby.seats).toEqual([]);
    vi.advanceTimersByTime(6000);
    expect(ga.returning()).toBe(true);
    ga.bringBack("the game", 3);
    expect(started(again.on).clientID).toBe(gb.clientID);
  });

  it("follows nobody who only says they host", () => {
    const { t, host, a, b } = match();
    b.wire.send({ t: "lead", term: 99 }, "a");
    b.wire.send({ t: "lead", term: 99 }, "host");
    const late = t.sit("late", "Late");
    b.wire.send({ t: "lead", term: 99 }, "late");
    vi.advanceTimersByTime(10_000);
    expect([a, host, late].map((x) => x.lobby.hostPeer)).toEqual([
      "host",
      "host",
      "host",
    ]);
  });

  it("keeps the lobby open without a match", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    host.lobby.close();
    expect(a.lobby.host).toBe(true);
    expect(b.lobby.hostPeer).toBe("a");
    expect(b.lobby.lost).toBe(false);
    launch(a.lobby);
    expect(b.on.start).toHaveBeenCalledOnce();
  });
});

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
      rules: STANDARD,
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
  });

  it("lets players pick sides, and pins them there", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    const menu = {
      name: "Host",
      color: 0,
      city: "parnu",
      level: 2,
      rules: STANDARD,
    };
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

  it("shows who is ready, and asks again after every match", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo");
    const ready = (l: Lobby) => l.seats.map((s) => s.ready);
    expect(ready(a.lobby)).toEqual([true, false, false]);
    a.lobby.setReady(true);
    b.lobby.setReady(true);
    b.lobby.setReady(false);
    expect(ready(b.lobby)).toEqual([true, true, false]);
    // Whoever takes over knows it too.
    b.lobby.setReady(true);
    host.lobby.close();
    expect(ready(b.lobby)).toEqual([true, true]);
    launch(a.lobby);
    expect(ready(b.lobby)).toEqual([true, false]);
  });

  it("keeps out who the host removed, also under the next host", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const b = t.sit("b", "Bravo", 0, 1, "bravo's tab");
    // Only the host can.
    a.lobby.kick("b");
    host.lobby.kick("host");
    expect(host.lobby.seats).toHaveLength(3);
    const game = launch(host.lobby);
    const { clientID } = started(b.on);
    host.lobby.kick("b");
    expect(b.on.closed).toHaveBeenCalledExactlyOnceWith("kicked");
    expect(a.lobby.seats.map((s) => s.name)).toEqual(["Host", "Alpha"]);
    expect(game.moves()).toEqual([
      { type: "mark_disconnected", isDisconnected: true, clientID },
    ]);
    b.lobby.close();
    const again = t.sit("b2", "Bravo", 0, 1, "bravo's tab");
    expect(again.on.closed).toHaveBeenCalledWith("kicked");
    expect(game.returning()).toBe(false);
    again.lobby.close();
    host.lobby.leaveMatch();
    host.lobby.close();
    expect(a.lobby.host).toBe(true);
    a.lobby.kick("nobody");
    t.sit("c", "Charlie").lobby.close();
    expect(a.lobby["kicked"].has("bravo's tab")).toBe(true);
  });

  it("tells everyone the house rules, and the next host keeps them", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const rules = {
      minutes: 20,
      cash: 250_000,
      banned: ["raid" as const],
      tribes: 200,
      goal: 80,
    };
    host.lobby.set({
      name: "Host",
      color: 0,
      city: "parnu",
      level: 2,
      mode: "ffa",
      rules,
    });
    expect(a.lobby.rules).toEqual(rules);
    host.lobby.close();
    expect(a.lobby.host).toBe(true);
    expect(a.lobby.rules).toEqual(rules);
    expect(savedRules({ ...rules, banned: ["tax"] })).toEqual(STANDARD);
    // Saved before there was a choice of tribes, or of the share that wins.
    expect(
      savedRules({ ...rules, tribes: undefined, goal: undefined }),
    ).toEqual({
      ...rules,
      tribes: STANDARD.tribes,
      goal: STANDARD.goal,
    });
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
      { t: "lobby", seats: [], city: "tallinn", level: 0, playing: true },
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
    // It outlives its host too.
    host.lobby.close();
    expect(b.lobby.host).toBe(true);
    expect(b.on.closed).not.toHaveBeenCalled();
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
  });

  it("catches up who missed a few turns, without the whole game", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const game = launch(host.lobby);
    const ga = started(a.on);
    const pass = (turnNumber: number) =>
      game.pass({ turnNumber, intents: [] }, [turnNumber, 7]);
    const got = () => ga.turns().map((x) => x.turn.turnNumber);
    pass(0);
    a.wire.onLeave("host");
    host.wire.onLeave("a");
    expect(a.lobby.lost).toBe(true);
    pass(1);
    pass(2);
    // It waits for the host instead of getting lost.
    ga.move({ type: "spawn", tile: 4 });
    host.wire.onJoin("a");
    a.wire.onJoin("host");
    expect(a.lobby.lost).toBe(false);
    pass(3);
    expect(got()).toEqual([0, 1, 2, 3]);
    expect(game.returning()).toBe(false);
    expect(a.on.start).toHaveBeenCalledOnce();
    expect(game.moves()).toEqual([
      {
        type: "mark_disconnected",
        isDisconnected: false,
        clientID: ga.clientID,
      },
      { type: "spawn", tile: 4, clientID: ga.clientID },
    ]);
  });

  it("keeps turns that overtake the game they belong to", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const game = launch(host.lobby);
    a.wire.close();
    const again = t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    const turn = { turnNumber: 8, intents: [] };
    host.wire.send({ t: "turn", game: game.info.gameID, turn }, "a2");
    game.bringBack("the game", 8);
    expect(started(again.on).turns()).toEqual([{ turn }]);
  });

  it("brings nobody back who left, or to a match that is over", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const b = t.sit("b", "Bravo", 0, 1, "bravo's tab");
    const game = launch(host.lobby);
    a.lobby.leaveMatch();
    a.lobby.close();
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(game.returning()).toBe(false);

    b.wire.close();
    const again = t.sit("b2", "Bravo", 0, 1, "bravo's tab");
    game.bringBack(null, 9);
    expect(again.on.start).not.toHaveBeenCalled();
    // The match ended while they were away.
    launch(host.lobby);
    again.wire.onLeave("host");
    host.wire.onLeave("b2");
    host.lobby.leaveMatch();
    host.wire.onJoin("b2");
    again.wire.onJoin("host");
    expect(again.on.over).toHaveBeenCalledOnce();
    expect(again.lobby.lost).toBe(false);
  });

  it("lets nobody come back as someone else", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha", 0, 1, "alpha's tab");
    const b = t.sit("b", "Bravo");
    const game = launch(host.lobby);
    const { clientID } = started(a.on);
    // What Alpha sent the host, in case the host is the one posing.
    const { who, proof } = {
      who: "alpha's tab",
      proof: "alpha's tab: a>host",
    };
    a.wire.close();
    // Every key is known to all, but only Alpha can sign with it.
    expect(b.lobby.seats[0].who).toBe("key of host");
    for (const p of [proof, "key of b: b>host", "", who])
      b.wire.send(
        { t: "hello", name: "Alpha", color: 0, who, proof: p },
        "host",
      );
    expect(game.returning()).toBe(false);
    game.moves();
    b.wire.send(
      { t: "move", intent: { type: "spawn", tile: 1, clientID } },
      "host",
    );
    expect(game.moves()[0].clientID).toBe(started(b.on).clientID);
    t.sit("a2", "Alpha", 0, 1, "alpha's tab");
    expect(game.returning()).toBe(true);
  });

  it("doesn't pile up work for who keeps coming and going", () => {
    const t = table();
    const host = t.sit("host", "Host");
    const a = t.sit("a", "Alpha");
    const game = launch(host.lobby);
    const { clientID } = started(a.on);
    for (let i = 0; i < 50; i++) a.wire.onJoin("host");
    game.bringBack("the game", 1);
    expect(a.on.start.mock.calls.length).toBeLessThanOrEqual(2);
    expect(game.moves()).toEqual([
      { type: "mark_disconnected", isDisconnected: false, clientID },
    ]);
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

test("a guest's move can't be too big for the others to receive", () => {
  const t = table();
  const host = t.sit("host", "Host");
  const a = t.sit("a", "Alpha", 1);
  const game = launch(host.lobby);
  const guest = started(a.on);
  guest.move({ type: "cancel_attack", attackID: "x".repeat(5000) });
  guest.move({
    type: "move_warship",
    unitIds: Array<number>(5000).fill(1) as [number, ...number[]],
    tile: 1,
  });
  guest.move({ type: "cancel_attack", attackID: "fine" });
  expect(game.moves()).toMatchObject([{ attackID: "fine" }]);
  a.lobby.close();
  host.lobby.close();
});
