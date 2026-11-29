import type { BedChannel } from "./types";

export interface Speaker {
  id: string;
  x: number;
  y: number;
  z: number;
}

/** 7.1.4 reference layout drawn in the room views. */
export const SPEAKERS_714: Speaker[] = [
  { id: "L", x: -1, y: 1, z: 0 },
  { id: "C", x: 0, y: 1, z: 0 },
  { id: "R", x: 1, y: 1, z: 0 },
  { id: "Lss", x: -1, y: 0, z: 0 },
  { id: "Rss", x: 1, y: 0, z: 0 },
  { id: "Lrs", x: -1, y: -1, z: 0 },
  { id: "Rrs", x: 1, y: -1, z: 0 },
  { id: "Ltf", x: -0.5, y: 0.5, z: 1 },
  { id: "Rtf", x: 0.5, y: 0.5, z: 1 },
  { id: "Ltr", x: -0.5, y: -0.5, z: 1 },
  { id: "Rtr", x: 0.5, y: -0.5, z: 1 },
];

/** Where each bed channel is pinned (LFE sits beside C). */
export const BED_POSITIONS: Record<BedChannel, { x: number; y: number; z: number }> = {
  L: { x: -1, y: 1, z: 0 },
  R: { x: 1, y: 1, z: 0 },
  C: { x: 0, y: 1, z: 0 },
  LFE: { x: 0.25, y: 1, z: 0 },
  Lss: { x: -1, y: 0, z: 0 },
  Rss: { x: 1, y: 0, z: 0 },
  Lrs: { x: -1, y: -1, z: 0 },
  Rrs: { x: 1, y: -1, z: 0 },
  Lts: { x: -0.5, y: 0, z: 1 },
  Rts: { x: 0.5, y: 0, z: 1 },
};

export function nearestSpeaker(x: number, y: number, z: number): Speaker {
  let best = SPEAKERS_714[0]!;
  let bestD = Infinity;
  for (const s of SPEAKERS_714) {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2 + (s.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
