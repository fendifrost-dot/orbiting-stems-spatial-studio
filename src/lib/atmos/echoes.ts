import { SPEAKER, type SpeakerId } from "./speakers";

/**
 * Echoes: tempo delays whose every repeat lands on the speakers the owner picks, in order.
 * "front left, then left side, then back left, then back right" is the path [["L"], ["Lss"], ["Lrs"], ["Rrs"]].
 *
 * Stored with the song (songs.master_fx.echoes, sends included) and exported to the engine as the layout's
 * `echoes` plus `{echo_id, amount}` entries in each element's `sends`. The maths here (note lengths, repeat
 * levels, where repeats go after the path) mirrors the engine's atmos_engine/echoes.py so the panel shows what
 * the render will do.
 */

export const AFTER_PATH = ["cycle", "hold", "bounce", "stop"] as const;
export type AfterPath = (typeof AFTER_PATH)[number];
/** Speakers a repeat can land on: every room speaker (the engine has no echo to SUB). */
export type EchoSpeaker = Exclude<SpeakerId, "SUB">;
export const ECHO_SPEAKERS: EchoSpeaker[] = [
  "L",
  "C",
  "R",
  "Lw",
  "Rw",
  "Lss",
  "Rss",
  "Lrs",
  "Rrs",
  "Ltf",
  "Rtf",
  "Ltm",
  "Rtm",
  "Ltr",
  "Rtr",
];
export const isEchoSpeaker = (v: string): v is EchoSpeaker => v !== "SUB" && v in SPEAKER;

export type EchoTime = string | { ms: number };

export interface EchoSend {
  element_id: string;
  amount: number;
}
export interface Echo {
  id: string;
  name: string;
  colour: string;
  /** "1/4", "1/8d" (dotted), "1/8t" (triplet), "3/16", or {ms}. */
  time: EchoTime;
  /** 0..0.95: each repeat this much of the one before. */
  feedback: number;
  /** Level of the first repeat, dB. */
  level_db: number;
  /** Optional level of each repeat in dB against the first (a measured ping-pong); feedback continues after it. */
  repeat_db?: number[];
  /** One step per repeat; a step is one speaker or a group. */
  path: EchoSpeaker[][];
  after_path: AfterPath;
  tone: { low_cut_hz: number; high_cut_hz: number; darken: number };
  drive: number;
  mute: boolean;
  sends: EchoSend[];
}

export const ECHO_COLOURS = ["#f5a524", "#f472b6", "#a3e635", "#38bdf8"];
export const NOTE_VALUES = [
  "1/2",
  "1/4",
  "1/4d",
  "1/4t",
  "1/8",
  "1/8d",
  "1/8t",
  "1/16",
  "1/16d",
  "1/16t",
  "3/16",
];
export const MAX_REPEATS = 64;
export const FLOOR_DB = -60;
/** Below this, repeats comb against the dry sound. */
export const COMB_MS = 30;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export function newEcho(order: number, newId: () => string = () => crypto.randomUUID()): Echo {
  return {
    id: newId(),
    name: order === 0 ? "Echo" : `Echo ${order + 1}`,
    colour: ECHO_COLOURS[order % ECHO_COLOURS.length]!,
    time: "1/4",
    feedback: 0.45,
    level_db: 0,
    path: [["L"], ["Lss"], ["Lrs"], ["Rrs"]],
    after_path: "cycle",
    tone: { low_cut_hz: 150, high_cut_hz: 9000, darken: 0.25 },
    drive: 0,
    mute: false,
    sends: [],
  };
}

function readTime(v: unknown): EchoTime {
  if (typeof v === "string" && parseNote(v)) return v.trim();
  if (v && typeof v === "object" && typeof (v as { ms?: unknown }).ms === "number")
    return { ms: clamp((v as { ms: number }).ms, 1, 4000) };
  if (typeof v === "number") return { ms: clamp(v, 1, 4000) };
  return "1/4";
}

function readPath(v: unknown): EchoSpeaker[][] {
  if (!Array.isArray(v)) return [["L"]];
  const steps = v
    .map((s) =>
      (Array.isArray(s) ? s : [s]).filter(
        (x): x is EchoSpeaker => typeof x === "string" && isEchoSpeaker(x),
      ),
    )
    .map((s) => [...new Set(s)])
    .filter((s) => s.length > 0);
  return steps.length ? steps : [["L"]];
}

type RawEcho = { [K in keyof Echo]?: unknown };

/** Echoes from a song's master_fx (anything malformed takes its default). */
export function readEchoes(masterFx: unknown): Echo[] {
  const list =
    masterFx && typeof masterFx === "object"
      ? (masterFx as { echoes?: unknown }).echoes
      : undefined;
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (e): e is RawEcho =>
        !!e && typeof e === "object" && typeof (e as { id?: unknown }).id === "string",
    )
    .map((e, i) => {
      const tone = (e.tone && typeof e.tone === "object" ? e.tone : {}) as {
        low_cut_hz?: unknown;
        high_cut_hz?: unknown;
        darken?: unknown;
      };
      const after = AFTER_PATH.includes(e.after_path as AfterPath)
        ? (e.after_path as AfterPath)
        : "cycle";
      return {
        id: e.id as string,
        name: typeof e.name === "string" ? e.name : `Echo ${i + 1}`,
        colour: typeof e.colour === "string" ? e.colour : ECHO_COLOURS[i % ECHO_COLOURS.length]!,
        time: readTime(e.time),
        feedback: clamp(num(e.feedback, 0.45), 0, 0.95),
        level_db: clamp(num(e.level_db, 0), -40, 6),
        ...(Array.isArray(e.repeat_db) && e.repeat_db.every((v) => typeof v === "number")
          ? { repeat_db: (e.repeat_db as number[]).map((v) => clamp(v, -96, 12)) }
          : {}),
        path: readPath(e.path),
        after_path: after,
        tone: {
          low_cut_hz: clamp(num(tone.low_cut_hz, 150), 0, 2000),
          high_cut_hz: clamp(num(tone.high_cut_hz, 9000), 0, 20000),
          darken: clamp(num(tone.darken, 0.25), 0, 1),
        },
        drive: clamp(num(e.drive, 0), 0, 1),
        mute: e.mute === true,
        sends: Array.isArray(e.sends)
          ? (e.sends as unknown[])
              .filter(
                (s): s is EchoSend =>
                  !!s &&
                  typeof s === "object" &&
                  typeof (s as EchoSend).element_id === "string" &&
                  typeof (s as EchoSend).amount === "number",
              )
              .map((s) => ({ element_id: s.element_id, amount: clamp(s.amount, 0, 1) }))
          : [],
      };
    });
}

/** master_fx with its echoes replaced; every other key (limiter settings) is kept. */
export function writeEchoes(masterFx: unknown, echoes: readonly Echo[]): Record<string, unknown> {
  const base =
    masterFx && typeof masterFx === "object" ? { ...(masterFx as Record<string, unknown>) } : {};
  return {
    ...base,
    echoes: echoes.map((e) => ({
      ...e,
      path: e.path.map((s) => [...s]),
      sends: e.sends.filter((s) => s.amount > 0),
    })),
  };
}

export function parseNote(t: string): { num: number; den: number; mod: "" | "d" | "t" } | null {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*([dt]?)\s*$/.exec(t);
  if (!m || Number(m[2]) === 0) return null;
  return { num: Number(m[1]), den: Number(m[2]), mod: m[3] as "" | "d" | "t" };
}

/** Echo time in seconds (the engine's note_seconds). Null when a note value has no tempo to go by. */
export function noteSeconds(time: EchoTime, bpm: number): number | null {
  if (typeof time === "object") return time.ms / 1000;
  const n = parseNote(time);
  if (!n || !(bpm > 0)) return null;
  const whole = (4 * 60) / bpm;
  return ((whole * n.num) / n.den) * { "": 1, d: 1.5, t: 2 / 3 }[n.mod];
}

/** The speaker group of each repeat 1..n (the engine's repeat_targets). */
export function repeatTargets(
  path: readonly (readonly EchoSpeaker[])[],
  n: number,
  after: AfterPath,
): EchoSpeaker[][] {
  const steps = path.filter((s) => s.length > 0).map((s) => [...s]);
  if (!steps.length) return [];
  const out: EchoSpeaker[][] = [];
  for (let i = 0; i < n; i++) {
    if (i < steps.length) out.push(steps[i]!);
    else if (after === "stop") break;
    else if (after === "hold") out.push(steps[steps.length - 1]!);
    else if (after === "cycle") out.push(steps[i % steps.length]!);
    else if (steps.length === 1) out.push(steps[0]!);
    else {
      const period = 2 * steps.length - 2;
      const k = i % period;
      out.push(steps[k < steps.length ? k : period - k]!);
    }
  }
  return out;
}

export interface Repeat {
  index: number;
  time_s: number;
  level_db: number;
  speakers: EchoSpeaker[];
}

/**
 * Every repeat the engine will render: when, how loud (dB), where. Stops at -60 dB, 64 repeats, the end of the
 * path (after_path "stop") or the end of the song when its length is known.
 */
export function repeatSchedule(
  echo: Pick<Echo, "time" | "feedback" | "level_db" | "path" | "after_path" | "repeat_db">,
  bpm: number,
  songSeconds?: number | null,
): Repeat[] {
  const step = noteSeconds(echo.time, bpm);
  if (!step || step <= 0) return [];
  const fb = clamp(echo.feedback, 0, 0.95);
  const shape = echo.repeat_db ?? [];
  const fbDb = fb > 0 ? 20 * Math.log10(fb) : -Infinity;
  // the engine's level(i): the shape list first, then feedback from its last entry
  const level = (i: number) => {
    if (i < shape.length) return echo.level_db + shape[i]!;
    const k = i - shape.length + (shape.length ? 1 : 0); // feedback steps past the shape
    return echo.level_db + (shape.length ? shape[shape.length - 1]! : 0) + (k > 0 ? fbDb * k : 0);
  };
  let n = 1;
  while (n < MAX_REPEATS && level(n) >= FLOOR_DB && (!songSeconds || (n + 1) * step < songSeconds))
    n++;
  if (fb === 0) n = Math.max(1, shape.length);
  return repeatTargets(echo.path, n, echo.after_path).map((speakers, i) => ({
    index: i + 1,
    time_s: (i + 1) * step,
    level_db: level(i),
    speakers,
  }));
}

export function echoWarnings(echo: Echo, bpm: number): string[] {
  const w: string[] = [];
  const s = noteSeconds(echo.time, bpm);
  if (s === null) w.push("A note-value time needs the song's tempo (BPM).");
  else if (s * 1000 < COMB_MS)
    w.push(`${(s * 1000).toFixed(1)} ms is short enough to comb-filter against the dry sound.`);
  if (echo.path.some((g) => g.length >= 3))
    w.push(
      "Repeats on 3+ speakers get phase-scrambled copies so they don't comb; one speaker or a pair is cleanest.",
    );
  if (!echo.sends.some((x) => x.amount > 0))
    w.push("Nothing is sent to this echo yet: turn up a send below.");
  return w;
}

// ---------------------------------------------------------------- editing the path

/** Click: the speaker becomes the next repeat. */
export const appendStep = (path: EchoSpeaker[][], spk: EchoSpeaker): EchoSpeaker[][] => [
  ...path.map((s) => [...s]),
  [spk],
];
/** Shift-click: add the speaker to (or take it out of) the last repeat, making a group. */
export function toggleInLastStep(path: EchoSpeaker[][], spk: EchoSpeaker): EchoSpeaker[][] {
  if (!path.length) return [[spk]];
  const last = path[path.length - 1]!;
  const next = last.includes(spk) ? last.filter((x) => x !== spk) : [...last, spk];
  return next.length
    ? [...path.slice(0, -1).map((s) => [...s]), next]
    : path.slice(0, -1).map((s) => [...s]);
}
export const removeStep = (path: EchoSpeaker[][], i: number): EchoSpeaker[][] =>
  path.filter((_, j) => j !== i).map((s) => [...s]);
export function moveStep(path: EchoSpeaker[][], i: number, dir: -1 | 1): EchoSpeaker[][] {
  const j = i + dir;
  if (j < 0 || j >= path.length) return path;
  const out = path.map((s) => [...s]);
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
/** Which repeat numbers (1-based, within the path itself) land on a speaker: the badges on the map. */
export function stepsOnSpeaker(
  path: readonly (readonly EchoSpeaker[])[],
  spk: EchoSpeaker,
): number[] {
  return path.flatMap((g, i) => (g.includes(spk) ? [i + 1] : []));
}

/** Ready-made paths. */
export const PATH_PRESETS: { name: string; path: EchoSpeaker[][]; after: AfterPath }[] = [
  { name: "Ping-pong", path: [["L"], ["R"]], after: "cycle" },
  {
    name: "Around the room",
    path: [["L"], ["Lw"], ["Lss"], ["Lrs"], ["Rrs"], ["Rss"], ["Rw"], ["R"]],
    after: "cycle",
  },
  {
    name: "Front to back",
    path: [
      ["L", "R"],
      ["Lw", "Rw"],
      ["Lss", "Rss"],
      ["Lrs", "Rrs"],
    ],
    after: "stop",
  },
  {
    name: "Up and over",
    path: [
      ["L", "R"],
      ["Ltf", "Rtf"],
      ["Ltm", "Rtm"],
      ["Ltr", "Rtr"],
      ["Lrs", "Rrs"],
    ],
    after: "stop",
  },
  { name: "Left side down", path: [["L"], ["Lss"], ["Lrs"], ["Rrs"]], after: "cycle" },
];

// ---------------------------------------------------------------- layout (contract with the engine)

export interface LayoutEcho {
  id: string;
  name: string;
  time: EchoTime;
  feedback: number;
  level_db: number;
  repeat_db?: number[];
  path: string[][];
  after_path: AfterPath;
  tone: { low_cut_hz: number; high_cut_hz: number; darken: number };
  drive: number;
  mute: boolean;
}

/** The layout's `echoes`, and the echo sends of each element id (only elements that exist). */
export function echoesToLayout(
  echoes: readonly Echo[],
  elementIds: ReadonlySet<string>,
): { echoes: LayoutEcho[]; sends: Map<string, { echo_id: string; amount: number }[]> } {
  const sends = new Map<string, { echo_id: string; amount: number }[]>();
  for (const e of echoes)
    for (const s of e.sends)
      if (s.amount > 0 && elementIds.has(s.element_id))
        sends.set(s.element_id, [
          ...(sends.get(s.element_id) ?? []),
          { echo_id: e.id, amount: s.amount },
        ]);
  return {
    echoes: echoes.map((e) => ({
      id: e.id,
      name: e.name,
      time: e.time,
      feedback: e.feedback,
      level_db: e.level_db,
      ...(e.repeat_db ? { repeat_db: [...e.repeat_db] } : {}),
      path: e.path.map((g) => [...g]),
      after_path: e.after_path,
      tone: { ...e.tone },
      drive: e.drive,
      mute: e.mute,
    })),
    sends,
  };
}

/** Echoes back from a layout, with element ids remapped and sends gathered from the elements. */
export function echoesFromLayout(
  list: readonly LayoutEcho[],
  elementSends: readonly { element_id: string; echo_id: string; amount: number }[],
  newId: () => string,
): Echo[] {
  return readEchoes({
    echoes: list.map((e, i) => ({
      ...e,
      id: newId(),
      colour: ECHO_COLOURS[i % ECHO_COLOURS.length],
      sends: elementSends
        .filter((s) => s.echo_id === e.id)
        .map((s) => ({ element_id: s.element_id, amount: s.amount })),
    })),
  });
}
