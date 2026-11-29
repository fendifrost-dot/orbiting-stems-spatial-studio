import { estimatePoint, type Levels } from "./footprint";
import { SPEAKER, type SpeakerId } from "./speakers";
import { secondsPerBar } from "./timecode";
import type { Interp, Pose } from "./types";

export type MovePreset = "front_to_back" | "back_to_front" | "ping_pong" | "circle" | "circle_rise" | "spiral_up" | "fly_over" | "hop" | "draw";
export const MOVE_PRESETS: { id: MovePreset; label: string }[] = [
  { id: "front_to_back", label: "Front to back" },
  { id: "back_to_front", label: "Back to front" },
  { id: "ping_pong", label: "Left-right ping-pong" },
  { id: "circle", label: "Circle" },
  { id: "circle_rise", label: "Circle and rise" },
  { id: "spiral_up", label: "Spiral up" },
  { id: "fly_over", label: "Fly over the top" },
  { id: "hop", label: "Hop between speakers" },
  { id: "draw", label: "Draw my own path" },
];

export interface MoveLike {
  id: string;
  preset: MovePreset | string;
  start_s: number;
  end_s: number;
  period_bars: number;
  depth: number;
  direction: number;
  params: { path?: { x: number; y: number }[] } & Record<string, unknown>;
}
export interface MoveBase extends Pose {
  mode: "point" | "speakers";
  speaker_levels: Levels;
}
export interface GeneratedKey extends Pose {
  time_s: number;
  interp: Interp;
  move_id: string;
  speaker_levels: Levels | null;
}

export const KEYS_PER_PERIOD = 8;
const HOP_RING: SpeakerId[] = ["L", "R", "Rss", "Rrs", "Lrs", "Lss", "Lw", "Rw"];
const ONE_WAY = new Set(["front_to_back", "back_to_front", "fly_over", "draw"]);
const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

/** Position on the preset's path. p = phase in the period 0..1, g = progress through the whole move 0..1. */
export function presetPoint(m: MoveLike, base: Pose, p: number, g: number, step: number): { x: number; y: number; z: number } {
  const d = c(m.depth, 0, 1);
  const dir = m.direction < 0 ? -1 : 1;
  switch (m.preset) {
    case "front_to_back":
      return { x: base.x, y: d * (1 - 2 * p), z: base.z };
    case "back_to_front":
      return { x: base.x, y: -d * (1 - 2 * p), z: base.z };
    case "ping_pong":
      return { x: dir * d * Math.sin(TAU * p), y: base.y, z: base.z };
    case "circle":
      return { x: d * Math.sin(TAU * p * dir), y: d * Math.cos(TAU * p), z: base.z };
    case "circle_rise":
      return { x: d * Math.sin(TAU * p * dir), y: d * Math.cos(TAU * p), z: g };
    case "spiral_up": {
      const r = d * (1 - 0.8 * g);
      return { x: r * Math.sin(TAU * p * dir), y: r * Math.cos(TAU * p), z: g };
    }
    case "fly_over":
      return { x: base.x, y: d * (1 - 2 * p) * dir, z: Math.sin(Math.PI * p) };
    case "hop": {
      const n = HOP_RING.length;
      const s = SPEAKER[HOP_RING[(((step * dir) % n) + n) % n]!];
      return { x: s.x * d, y: s.y * d, z: base.z };
    }
    case "draw": {
      const path = m.params.path ?? [];
      if (path.length === 0) return { x: base.x, y: base.y, z: base.z };
      if (path.length === 1) return { x: path[0]!.x * d, y: path[0]!.y * d, z: base.z };
      const f = p * (path.length - 1);
      const i = Math.min(path.length - 2, Math.floor(f));
      const t = f - i;
      const a = path[i]!;
      const b = path[i + 1]!;
      return { x: (a.x + (b.x - a.x) * t) * d, y: (a.y + (b.y - a.y) * t) * d, z: base.z };
    }
    default:
      return { x: base.x, y: base.y, z: base.z };
  }
}

/** Footprint for a speakers-mode move: base footprint blended toward the speakers under the moving point. */
function chaseLevels(base: Levels, pt: { x: number; y: number; z: number }, depth: number, hop: boolean, step: number): Levels {
  let est: Levels;
  if (hop) est = { [HOP_RING[step % HOP_RING.length]!]: 1 } as Levels;
  else {
    const e = estimatePoint(pt.x, pt.y, pt.z, 0.2);
    const mx = Math.max(0, ...Object.values(e).map((v) => v ?? 0));
    est = mx > 0 ? (Object.fromEntries(Object.entries(e).map(([k, v]) => [k, (v ?? 0) / mx])) as Levels) : {};
  }
  const out: Levels = {};
  for (const id of new Set([...Object.keys(base), ...Object.keys(est)]) as Set<SpeakerId>) {
    const v = (1 - depth) * (base[id] ?? 0) + depth * (est[id] ?? 0);
    if (v > 0.001) out[id] = Math.min(1, v);
  }
  return out;
}

/**
 * Keyframes for one move: 8 per period, 'linear' (Hop uses 'jump').
 * One-way presets restart each period with a 'jump'. All keys are tagged with move_id.
 */
export function generateMoveKeyframes(m: MoveLike, base: MoveBase, bpm: number, mirrorX = false): GeneratedKey[] {
  const start = Math.max(0, m.start_s);
  const end = Math.max(start, m.end_s);
  const period = secondsPerBar(bpm) * Math.max(0.25, m.period_bars);
  const len = end - start;
  if (len <= 0) return [];
  const dt = period / KEYS_PER_PERIOD;
  const n = Math.max(1, Math.round(len / dt));
  const hop = m.preset === "hop";
  const oneWay = ONE_WAY.has(m.preset);
  const out: GeneratedKey[] = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.min(end, start + i * dt);
    const inPeriod = i % KEYS_PER_PERIOD;
    // the last key of a one-way period lands at the end of the path
    const p = oneWay && i > 0 && inPeriod === 0 && i === n ? 1 : inPeriod / KEYS_PER_PERIOD;
    const pt = presetPoint(m, base, p, len > 0 ? (t - start) / len : 0, i);
    const x = c(mirrorX ? -pt.x : pt.x, -1, 1);
    const interp: Interp = hop ? "jump" : oneWay && inPeriod === 0 && i > 0 && i < n ? "jump" : "linear";
    out.push({
      time_s: Math.round(t * 1000) / 1000,
      x,
      y: c(pt.y, -1, 1),
      z: c(pt.z, 0, 1),
      size: base.size,
      gain_db: base.gain_db,
      interp,
      move_id: m.id,
      speaker_levels: base.mode === "speakers" ? chaseLevels(base.speaker_levels, { ...pt, x }, c(m.depth, 0, 1), hop, i) : null,
    });
  }
  return out;
}
