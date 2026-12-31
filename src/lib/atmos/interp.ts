import type { Interp, Pose } from "./types";

export interface KeyLike extends Pose {
  time_s: number;
  interp: Interp;
}

/**
 * Generic keyframe rule shared by poses, Spaces and speaker_levels:
 * no keyframes -> base. Before the first / after the last keyframe -> hold that keyframe.
 * Between keyframes a and b, b.interp decides the segment: 'linear' blends, 'jump' holds a then snaps to b at b.time_s.
 */
/** Already-ordered lists are returned as-is so playback can sample without copying. */
export function orderedByTime<T extends { time_s: number }>(keyframes: readonly T[]): readonly T[] {
  for (let i = 1; i < keyframes.length; i++) {
    if (keyframes[i]!.time_s < keyframes[i - 1]!.time_s) return [...keyframes].sort((a, b) => a.time_s - b.time_s);
  }
  return keyframes;
}

export function valueAt<K extends { time_s: number; interp: Interp }, V>(base: V, keyframes: readonly K[], t: number, get: (k: K) => V, blend: (a: V, b: V, f: number) => V): V {
  if (keyframes.length === 0) return base;
  const ks = orderedByTime(keyframes);
  const first = ks[0]!;
  const last = ks[ks.length - 1]!;
  if (t <= first.time_s) return get(first);
  if (t >= last.time_s) return get(last);
  for (let i = 0; i < ks.length - 1; i++) {
    const a = ks[i]!;
    const b = ks[i + 1]!;
    if (t >= a.time_s && t < b.time_s) {
      if (b.interp === "jump") return get(a);
      const span = b.time_s - a.time_s;
      return blend(get(a), get(b), span <= 0 ? 1 : (t - a.time_s) / span);
    }
  }
  return get(last);
}

export function poseAt(base: Pose, keyframes: readonly KeyLike[], t: number): Pose {
  return valueAt(pick(base), keyframes, t, pick, (a, b, f) => ({
    x: lerp(a.x, b.x, f),
    y: lerp(a.y, b.y, f),
    z: lerp(a.z, b.z, f),
    size: lerp(a.size, b.size, f),
    gain_db: lerp(a.gain_db, b.gain_db, f),
  }));
}

/** speaker_levels at time t. Only keyframes that carry speaker_levels take part. */
export function levelsAt(base: Record<string, number>, keyframes: readonly { time_s: number; interp: Interp; speaker_levels?: Record<string, number> | null }[], t: number): Record<string, number> {
  const ks = keyframes.filter((k) => k.speaker_levels);
  return valueAt(base, ks, t, (k) => k.speaker_levels ?? {}, (a, b, f) => {
    const out: Record<string, number> = {};
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const v = lerp(a[id] ?? 0, b[id] ?? 0, f);
      if (v > 1e-6) out[id] = v;
    }
    return out;
  });
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const pick = (p: Pose): Pose => ({ x: p.x, y: p.y, z: p.z, size: p.size, gain_db: p.gain_db });
