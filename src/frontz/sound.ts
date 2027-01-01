/** All of the game's sound, made in the browser. Only the radio comes from outside. */
import { CITIES } from "./cities";
import { isDay } from "./day";

let ctx: AudioContext | undefined;
let out: GainNode;
let room: ConvolverNode;
let air: GainNode;
/** Turns the traffic down by day. */
let hush: GainNode;
/** The rush of taking ground. */
let front: GainNode;
/** The match's own sounds, before the mixer and before the echo. */
let game: { dry: GainNode; wet: GainNode };
/** Whether what is being made now is one of those, and not the city around it. */
let cueing = false;
let noise: AudioBuffer;
let city = "newyork";
let muted = localStorage.getItem("frontz-muted") === "1";
const lastAt = new Map<string, number>();

/** Brown noise whose end runs into its start, so the loop has no click. */
function makeNoise(c: AudioContext): AudioBuffer {
  const n = c.sampleRate * 6;
  const fade = c.sampleRate;
  const x = new Float32Array(n + fade);
  let v = 0;
  for (let i = 0; i < x.length; i++) {
    v = v * 0.985 + (Math.random() * 2 - 1) * 0.12;
    x[i] = v;
  }
  const b = c.createBuffer(1, n, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const k = i / fade;
    d[i] = k < 1 ? x[i] * Math.sqrt(k) + x[n + i] * Math.sqrt(1 - k) : x[i];
  }
  return b;
}

/** The echo of streets between tall buildings. */
function makeRoom(c: AudioContext): AudioBuffer {
  const n = Math.floor(c.sampleRate * 2.6);
  const b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++)
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2);
  }
  return b;
}

function loop(c: AudioContext, type: BiquadFilterType, hz: number, q = 0.7) {
  const s = c.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.value = 0;
  s.connect(f).connect(g);
  s.start(0, Math.random() * 5);
  return { f, g };
}

/** How much of each there is, as the player set it: 0 is none, 1 is as made, 2 the most. */
export type Ambience = "game" | "traffic" | "birds" | "radio";
const amount = (key: string) => {
  const kept = Number(localStorage.getItem(`frontz-${key}`) ?? 1);
  return kept >= 0 && kept <= 2 ? kept : 1;
};
const mix: Record<Ambience, number> = {
  game: amount("game"),
  traffic: amount("traffic"),
  birds: amount("birds"),
  radio: amount("radio"),
};
export const mixOf = (what: Ambience) => mix[what];

/** Which are switched on. Each keeps its level while it is off. */
const on: Record<Ambience, boolean> = {
  game: localStorage.getItem("frontz-game-on") !== "0",
  traffic: localStorage.getItem("frontz-traffic-on") !== "0",
  birds: localStorage.getItem("frontz-birds-on") !== "0",
  // Off until asked for: tuning in tells the station the player's address.
  radio: localStorage.getItem("frontz-radio-on") === "1",
};
export const isOn = (what: Ambience) => on[what];
const heard = (what: Ambience) => (on[what] ? mix[what] : 0);

export function setOn(what: Ambience, to: boolean) {
  on[what] = to;
  localStorage.setItem(`frontz-${what}-on`, to ? "1" : "0");
  setLight();
  tune();
}

export function setMix(what: Ambience, level: number) {
  mix[what] = level;
  localStorage.setItem(`frontz-${what}`, String(level));
  setLight();
  tune();
}

/** The city's own radio, live. It skips the mixer, which most stations forbid. */
export const radio = new Audio();
export const station = () => CITIES.find((c) => c.key === city)?.radio;

/** Plays the station of the city on screen, in other tabs too, or lets go of it: a paused stream falls behind. */
function tune() {
  const url = station()?.url;
  if (muted || heard("radio") === 0 || url === undefined) {
    if (!radio.hasAttribute("src")) return;
    radio.removeAttribute("src");
    radio.load();
    return;
  }
  // ponytail: iPhones ignore this and play at full volume, so there it is on or off.
  radio.volume = mix.radio / 2;
  if (radio.getAttribute("src") !== url) radio.src = url;
  // Refused before the first click, which then tries again.
  if (radio.paused) radio.play().catch(() => {});
}

/** Whether it is still looking for the station. */
export const isTuning = () =>
  !radio.paused &&
  radio.error === null &&
  radio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;

/** How loud the traffic is: by day it leaves room for the birds. */
const traffic = () => heard("traffic") * (isDay() ? 0.45 : 1);

/** Call when day and night change over. */
export function setLight() {
  if (ctx === undefined) return;
  hush.gain.setTargetAtTime(traffic(), ctx.currentTime, 0.4);
  for (const g of [game.dry, game.wet])
    g.gain.setTargetAtTime(heard("game"), ctx.currentTime, 0.03);
}

/** Browsers only allow sound after a click or key, so the first one builds it. */
function open() {
  tune();
  if (muted) return;
  if (ctx !== undefined) {
    if (ctx.state === "suspended" && !document.hidden) void ctx.resume();
    return;
  }
  const c = (ctx = new AudioContext());
  noise = makeNoise(c);
  const limit = c.createDynamicsCompressor();
  limit.threshold.value = -14;
  limit.ratio.value = 8;
  out = c.createGain();
  out.gain.value = 0;
  out.gain.setTargetAtTime(0.8, c.currentTime, 0.8);
  out.connect(limit).connect(c.destination);
  room = c.createConvolver();
  room.buffer = makeRoom(c);
  const wet = c.createGain();
  wet.gain.value = 0.55;
  room.connect(wet).connect(out);
  game = { dry: c.createGain(), wet: c.createGain() };
  game.dry.gain.value = game.wet.gain.value = heard("game");
  game.dry.connect(out);
  game.wet.connect(room);

  // The city at rest: far traffic below, open air above, both slowly breathing.
  air = c.createGain();
  air.gain.value = 0.7;
  hush = c.createGain();
  hush.gain.value = traffic();
  air.connect(hush).connect(out);
  for (const [type, hz, level, rate] of [
    ["lowpass", 170, 0.42, 0.043],
    ["bandpass", 620, 0.1, 0.071],
  ] as const) {
    const l = loop(c, type, hz);
    l.g.gain.value = level;
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = rate;
    depth.gain.value = level * 0.4;
    lfo.connect(depth).connect(l.g.gain);
    lfo.start();
    l.g.connect(air);
  }
  // Deep, wide and without echo: it can go on for minutes, and higher up it is static.
  front = loop(c, "bandpass", 300, 0.5).g;
  front.connect(game.dry);
  setTimeout(passing, 4000);
  setTimeout(birds, 1000);
}
addEventListener("pointerdown", open);
// On a phone only the end of a touch may start sound.
addEventListener("pointerup", open);
addEventListener("keydown", open);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) void ctx?.suspend();
  else if (!muted) void ctx?.resume();
});

interface Shape {
  /** Seconds from now. */
  at?: number;
  /** Frequency it slides to. */
  to?: number;
  attack?: number;
  /** 0 is dry, 1 is all echo. */
  wet?: number;
  /** -1 left to 1 right. */
  pan?: number;
  panTo?: number;
}

/** Fades a source in and out, and places it in the street. */
function shape(source: AudioNode, secs: number, level: number, s: Shape) {
  const c = ctx!;
  const t = c.currentTime + (s.at ?? 0);
  const attack = s.attack ?? 0.004;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  const p = c.createStereoPanner();
  p.pan.setValueAtTime(s.pan ?? 0, t);
  p.pan.linearRampToValueAtTime(s.panTo ?? s.pan ?? 0, t + secs);
  source.connect(g).connect(p);
  const wet = s.wet ?? 0.25;
  const dry = c.createGain();
  dry.gain.value = 1 - wet;
  const send = c.createGain();
  send.gain.value = wet;
  p.connect(dry).connect(cueing ? game.dry : out);
  p.connect(send).connect(cueing ? game.wet : room);
  return t;
}

function tone(
  hz: number,
  secs: number,
  level: number,
  s: Shape = {},
  type: OscillatorType = "sine",
) {
  const o = ctx!.createOscillator();
  o.type = type;
  const t = shape(o, secs, level, s);
  o.frequency.setValueAtTime(hz, t);
  if (s.to !== undefined)
    o.frequency.exponentialRampToValueAtTime(s.to, t + secs);
  o.start(t);
  o.stop(t + secs + 0.05);
}

function hiss(
  hz: number,
  secs: number,
  level: number,
  s: Shape = {},
  type: BiquadFilterType = "bandpass",
) {
  const b = ctx!.createBufferSource();
  b.buffer = noise;
  b.loop = true;
  const f = ctx!.createBiquadFilter();
  f.type = type;
  const t = shape(b.connect(f), secs, level, s);
  f.frequency.setValueAtTime(hz, t);
  if (s.to !== undefined)
    f.frequency.exponentialRampToValueAtTime(s.to, t + secs);
  b.start(t, Math.random() * 5);
  b.stop(t + secs + 0.05);
}

/** Far-off sirens: Europe's two notes, or the rising wail of the others. */
function siren(level: number) {
  const c = ctx!;
  const o = c.createOscillator();
  o.type = "triangle";
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 900;
  const pan = Math.random() * 1.6 - 0.8;
  const t = shape(o.connect(f), 9, level, {
    attack: level > 0.05 ? 0.6 : 3.5,
    wet: 0.85,
    pan,
    panTo: -pan,
  });
  const twoTone = ["tallinn", "parnu", "tartu", "stockholm"].includes(city);
  for (let i = 0; i < 9; i++) {
    if (twoTone) {
      o.frequency.setValueAtTime(435, t + i);
      o.frequency.setValueAtTime(580, t + i + 0.5);
    } else if (i % 3 === 0) {
      o.frequency.setValueAtTime(520, t + i);
      o.frequency.linearRampToValueAtTime(980, t + i + 1.4);
      o.frequency.linearRampToValueAtTime(520, t + i + 2.95);
    }
  }
  o.start(t);
  o.stop(t + 9.1);
}

/** Every so often something goes by. */
function passing() {
  setTimeout(passing, 5000 + Math.random() * 11000);
  const loud = traffic();
  if (ctx?.state !== "running" || loud === 0) return;
  const side = Math.random() < 0.5 ? -0.9 : 0.9;
  const roll = Math.random();
  if (roll < 0.25) siren(0.022 * loud);
  else if (roll < 0.4 && !["seoul", "pyongyang", "tartu"].includes(city))
    // A ship's horn, in the cities on the sea.
    for (const hz of [87, 131])
      tone(
        hz,
        3.4,
        0.035 * loud,
        { attack: 0.5, wet: 0.9, pan: side / 2 },
        "sawtooth",
      );
  else
    hiss(420, 5, 0.12 * loud, {
      attack: 2.4,
      to: 260,
      wet: 0.5,
      pan: side,
      panTo: -side,
    });
}

/** Each song is a run of notes: when, from and to which pitch, and how long. */
type Song = () => [at: number, hz: number, to: number, secs: number][];
const SONGS: Song[] = [
  // A sparrow: a few plain chirps, never quite in time.
  () =>
    Array.from({ length: 2 + Math.floor(Math.random() * 4) }, (_, i) => [
      i * 0.24 + Math.random() * 0.07,
      3300 + Math.random() * 500,
      4600,
      0.07,
    ]),
  // A great tit: two notes, seesawing.
  () =>
    Array.from({ length: 6 }, (_, i) => [
      i * 0.19,
      i % 2 === 0 ? 4700 : 3600,
      i % 2 === 0 ? 4600 : 3550,
      0.13,
    ]),
  // A finch: a trill running downhill.
  () =>
    Array.from({ length: 12 }, (_, i) => [
      i * 0.075,
      5400 - i * 170,
      4500 - i * 170,
      0.06,
    ]),
  // A blackbird: slow, low and made up as it goes.
  () =>
    Array.from({ length: 5 }, (_, i) => {
      const hz = 1700 + Math.random() * 1100;
      return [i * 0.27, hz, hz * (0.8 + Math.random() * 0.45), 0.22];
    }),
];

const OWLS: Song[] = [
  // A tawny owl: one long hoot, a wait, then a wavering one.
  () => [
    [0, 780, 720, 0.9],
    [2.2, 760, 750, 0.22],
    ...Array.from({ length: 6 }, (_, i): [number, number, number, number] => [
      2.7 + i * 0.13,
      i % 2 === 0 ? 800 : 770,
      780,
      0.24,
    ]),
    [3.48, 800, 700, 1.1],
  ],
  // Its mate, who answers: ke-wick.
  () =>
    [0, 1.3].flatMap((at): ReturnType<Song> => [
      [at, 1050, 1250, 0.14],
      [at + 0.15, 1300, 1900, 0.3],
    ]),
  // An eagle owl: deep, slow and always the same.
  () => [0, 3.4].map((at) => [at, 370, 310, 1]),
];

/** By day birds sing over the traffic, near and far. By night there is an owl now and then. */
function birds() {
  const wait = 4000 + Math.random() * 10000;
  setTimeout(birds, ((isDay() ? 1 : 2) * wait) / Math.max(0.5, mix.birds));
  sing();
}

/** One bird, or an owl at night. More birds are both more often and louder. */
export function sing() {
  if (ctx?.state !== "running" || heard("birds") === 0) return;
  const loud = Math.sqrt(mix.birds);
  const songs = isDay() ? SONGS : OWLS;
  const song = songs[Math.floor(Math.random() * songs.length)];
  const far = Math.random();
  const key = 0.92 + Math.random() * 0.16;
  const pan = Math.random() * 1.6 - 0.8;
  for (const [at, hz, to, secs] of song())
    tone(hz * key, secs, (0.07 - 0.045 * far) * loud, {
      at,
      to: to * key,
      attack: isDay() ? 0.012 : 0.07,
      wet: 0.3 + 0.5 * far,
      pan,
    });
}

const CUES = {
  /** Crew sent out. */
  attack(pan: number) {
    tone(130, 0.38, 0.5, { to: 42, pan });
    hiss(500, 0.35, 0.22, { attack: 0.03, to: 160, pan });
  },
  /** Someone is coming for you. */
  alarm(pan: number) {
    for (const at of [0, 0.19]) {
      tone(196, 0.16, 0.16, { at, pan, wet: 0.35 }, "triangle");
      tone(98, 0.2, 0.3, { at, pan });
    }
  },
  /** A police raid is on its way. */
  siren() {
    siren(0.1);
  },
  /** Manhole covers, not sitting still. */
  rattle(pan: number) {
    for (const at of [0, 0.07, 0.16, 0.42, 0.48]) {
      tone(620, 0.16, 0.09, { at, to: 540, pan, wet: 0.5 }, "triangle");
      tone(1430, 0.09, 0.05, { at, to: 1380, pan, wet: 0.5 });
      hiss(2200, 0.04, 0.12, { at, pan });
    }
  },
  /** Doors go in. */
  raid(pan: number) {
    tone(95, 0.9, 0.6, { to: 34, pan, wet: 0.4 });
    for (const at of [0, 0.13, 0.31])
      hiss(1500, 0.22, 0.4, { at, to: 240, pan, wet: 0.5 });
  },
  build(pan: number) {
    hiss(2600, 0.06, 0.3, { pan });
    tone(170, 0.2, 0.35, { at: 0.05, to: 70, pan });
    hiss(3400, 0.05, 0.2, { at: 0.14, pan, wet: 0.5 });
  },
  /** A rival gang is gone. */
  takeover(pan: number) {
    tone(82, 1.3, 0.6, { to: 30, wet: 0.35, pan });
    hiss(500, 1.6, 0.5, { to: 70, wet: 0.7, pan }, "lowpass");
    for (const [i, hz] of [220, 330, 440].entries())
      tone(hz, 1.5, 0.07, { at: 0.12 + i * 0.07, wet: 0.7 }, "triangle");
  },
  truce() {
    tone(330, 0.5, 0.12, { wet: 0.5 });
    tone(495, 0.8, 0.12, { at: 0.12, wet: 0.5 });
  },
  betrayed() {
    tone(311, 0.5, 0.14, { wet: 0.5 }, "triangle");
    tone(208, 0.9, 0.16, { at: 0.13, to: 196, wet: 0.5 }, "triangle");
  },
  won() {
    tone(55, 3.5, 0.5, { wet: 0.4 });
    for (const [i, hz] of [220, 277, 330, 440, 660].entries())
      tone(hz, 4.5, 0.09, { at: i * 0.11, attack: 0.25, wet: 0.7 }, "triangle");
  },
  lost() {
    tone(73, 4, 0.5, { to: 49, attack: 0.1, wet: 0.5 });
    for (const hz of [147, 175, 220])
      tone(hz, 3.6, 0.07, { to: hz * 0.94, attack: 0.3, wet: 0.7 }, "triangle");
  },
  click() {
    hiss(3800, 0.03, 0.16, { wet: 0.05 });
  },
  /** The mouse comes onto a button: a click's little sister. */
  hover() {
    hiss(5200, 0.02, 0.07, { attack: 0.002, wet: 0.05 });
  },
  /** The departure board's tiles turning over, never quite together. */
  flip() {
    for (let i = 0; i < 3; i++)
      hiss(2400 + Math.random() * 1400, 0.022, 0.16, {
        at: Math.random() * 0.035,
        attack: 0.001,
        wet: 0.08,
      });
  },
  /** One of them stops at its letter. */
  land() {
    hiss(1700 + Math.random() * 300, 0.045, 0.24, { attack: 0.001, wet: 0.12 });
    tone(210, 0.05, 0.06, { to: 110, attack: 0.001, wet: 0.12 });
  },
};

export type Cue = keyof typeof CUES;

/** Plays a cue. The same one twice at once would only be louder, so it waits. */
export function play(cue: Cue, pan = 0) {
  if (ctx?.state !== "running" || muted || heard("game") === 0) return;
  const now = performance.now();
  // The board's tiles land closer together than the rest ever comes.
  const gap =
    cue === "alarm" ? 1500 : cue === "flip" || cue === "land" ? 30 : 70;
  if (now - (lastAt.get(cue) ?? -1e9) < gap) return;
  lastAt.set(cue, now);
  cueing = true;
  CUES[cue](Math.max(-0.8, Math.min(0.8, pan)));
  cueing = false;
}

/** When the crew started on the ground it's taking now, and when it last got some. */
let rushing = { since: -Infinity, last: -Infinity };

/**
 * The rush of taking ground, felt more than heard: a little louder the more
 * blocks are taken this tick. It swells and fades slowly, and the longer it
 * goes on the further back it sinks, to half.
 */
export function taking(tiles: number) {
  if (ctx === undefined || tiles === 0) return;
  const t = ctx.currentTime;
  if (t - rushing.last > 3) rushing.since = t;
  rushing.last = t;
  const settled = 0.5 + 0.5 * Math.exp((rushing.since - t) / 6);
  const g = front.gain;
  g.cancelScheduledValues(t);
  g.setTargetAtTime(
    Math.min(0.05, 0.009 + Math.sqrt(tiles) * 0.0031) * settled,
    t,
    0.6,
  );
  g.setTargetAtTime(0, t + 0.3, 0.9);
}

/** Five notes that sound right in any order, going up. */
const LADDER = [196, 220, 247, 294, 330];

/**
 * Another percent of the city is yours: one soft note, each a step above the
 * last, and every fifth rings out.
 */
export function ground(percent: number) {
  if (ctx?.state !== "running" || muted || heard("game") === 0) return;
  const rung = (percent - 1) % LADDER.length;
  const hz = LADDER[rung];
  cueing = true;
  tone(hz, 0.7, 0.07, { attack: 0.015, wet: 0.5 });
  if (rung === LADDER.length - 1)
    tone(hz * 1.5, 1.2, 0.05, { at: 0.09, attack: 0.015, wet: 0.6 });
  cueing = false;
}

export function setCity(key: string) {
  city = key;
  tune();
}

/** Streets are louder from close by. */
export function setZoom(scale: number) {
  if (ctx === undefined) return;
  air.gain.setTargetAtTime(
    Math.min(1, 0.45 + scale * 0.1),
    ctx.currentTime,
    0.4,
  );
}

export const isMuted = () => muted;

export function toggleMuted() {
  muted = !muted;
  localStorage.setItem("frontz-muted", muted ? "1" : "0");
  tune();
  if (muted) void ctx?.suspend();
  else open();
}

/** For the dev console: the last node before the speakers, to measure. */
export const tap = () => ({ ctx, out });
