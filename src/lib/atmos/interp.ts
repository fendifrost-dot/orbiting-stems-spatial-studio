import type { Interp, Pose } from "./types";

export interface KeyLike extends Pose {
  time_s: number;
  interp: Interp;
}

/**
 * Pose of an element at time t.
 * No keyframes -> base pose. Before the first / after the last keyframe -> hold that keyframe.
 * Between keyframes a and b, b.interp decides the segment: 'linear' blends, 'jump' holds a then snaps to b at b.time_s.
 */
export function poseAt(base: Pose, keyframes: readonly KeyLike[], t: number): Pose {
  if (keyframes.length === 0) return pick(base);
  const ks = [...keyframes].sort((a, b) => a.time_s - b.time_s);
  const first = ks[0]!;
  const last = ks[ks.length - 1]!;
  if (t <= first.time_s) return pick(first);
  if (t >= last.time_s) return pick(last);
  for (let i = 0; i < ks.length - 1; i++) {
    const a = ks[i]!;
    const b = ks[i + 1]!;
    if (t >= a.time_s && t < b.time_s) {
      if (b.interp === "jump") return pick(a);
      const span = b.time_s - a.time_s;
      const f = span <= 0 ? 1 : (t - a.time_s) / span;
      return {
        x: lerp(a.x, b.x, f),
        y: lerp(a.y, b.y, f),
        z: lerp(a.z, b.z, f),
        size: lerp(a.size, b.size, f),
        gain_db: lerp(a.gain_db, b.gain_db, f),
      };
    }
  }
  return pick(last);
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const pick = (p: Pose): Pose => ({ x: p.x, y: p.y, z: p.z, size: p.size, gain_db: p.gain_db });
