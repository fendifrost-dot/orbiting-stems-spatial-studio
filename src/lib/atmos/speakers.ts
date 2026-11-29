import type { BedChannel } from "./types";

export type SpeakerId = "L" | "R" | "C" | "SUB" | "Lw" | "Rw" | "Lss" | "Rss" | "Lrs" | "Rrs" | "Ltf" | "Rtf" | "Ltm" | "Rtm" | "Ltr" | "Rtr";
export type Layer = "ear" | "above" | "sub";

export interface Speaker {
  id: SpeakerId;
  x: number;
  y: number;
  z: number;
  layer: Layer;
  /** Interface output 1..16 in the default speaker order. */
  order: number;
}

/** The fixed 9.1.6 layout: the only speaker table in the app. SUB has no room position; it is drawn at the front. */
export const SPEAKERS: Speaker[] = [
  { id: "L", x: -1, y: 1, z: 0, layer: "ear", order: 1 },
  { id: "R", x: 1, y: 1, z: 0, layer: "ear", order: 2 },
  { id: "C", x: 0, y: 1, z: 0, layer: "ear", order: 3 },
  { id: "SUB", x: 0, y: 1, z: 0, layer: "sub", order: 4 },
  { id: "Lw", x: -1, y: 0.5, z: 0, layer: "ear", order: 5 },
  { id: "Rw", x: 1, y: 0.5, z: 0, layer: "ear", order: 6 },
  { id: "Lss", x: -1, y: 0, z: 0, layer: "ear", order: 7 },
  { id: "Rss", x: 1, y: 0, z: 0, layer: "ear", order: 8 },
  { id: "Lrs", x: -1, y: -1, z: 0, layer: "ear", order: 9 },
  { id: "Rrs", x: 1, y: -1, z: 0, layer: "ear", order: 10 },
  { id: "Ltf", x: -1, y: 1, z: 1, layer: "above", order: 11 },
  { id: "Rtf", x: 1, y: 1, z: 1, layer: "above", order: 12 },
  { id: "Ltm", x: -1, y: 0, z: 1, layer: "above", order: 13 },
  { id: "Rtm", x: 1, y: 0, z: 1, layer: "above", order: 14 },
  { id: "Ltr", x: -1, y: -1, z: 1, layer: "above", order: 15 },
  { id: "Rtr", x: 1, y: -1, z: 1, layer: "above", order: 16 },
];
export const SPEAKER_IDS = SPEAKERS.map((s) => s.id);
export const SPEAKER = Object.fromEntries(SPEAKERS.map((s) => [s.id, s])) as Record<SpeakerId, Speaker>;
/** Speakers that have a room position (all except SUB). */
export const ROOM_SPEAKERS = SPEAKERS.filter((s) => s.layer !== "sub");
export const isSpeakerId = (v: string): v is SpeakerId => v in SPEAKER;

/** Which side of the room a speaker is on. C and SUB are both. */
export const speakerSide = (id: SpeakerId): "L" | "R" | "both" => (id === "C" || id === "SUB" ? "both" : id.startsWith("L") ? "L" : "R");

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
  Lts: { x: -1, y: 0, z: 1 },
  Rts: { x: 1, y: 0, z: 1 },
};

export function nearestSpeaker(x: number, y: number, z: number): Speaker {
  let best = ROOM_SPEAKERS[0]!;
  let bestD = Infinity;
  for (const s of ROOM_SPEAKERS) {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2 + (s.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
