import { ROOM_SPEAKERS, SPEAKER, SPEAKER_IDS, isSpeakerId, speakerSide, type SpeakerId } from "./speakers";

export type Levels = Partial<Record<SpeakerId, number>>;
const c01 = (v: number) => Math.min(1, Math.max(0, v));

/** Drop zeros and unknown ids, clamp to 0..1. */
export function cleanLevels(l: Record<string, unknown> | null | undefined): Levels {
  const out: Levels = {};
  for (const [k, v] of Object.entries(l ?? {})) if (isSpeakerId(k) && typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = c01(v);
  return out;
}

export type ZoneId = "front" | "wide" | "sides" | "rear" | "above_front" | "above_middle" | "above_rear";
export const ZONES: { id: ZoneId; label: string; speakers: SpeakerId[] }[] = [
  { id: "front", label: "Front", speakers: ["L", "C", "R"] },
  { id: "wide", label: "Wide", speakers: ["Lw", "Rw"] },
  { id: "sides", label: "Sides", speakers: ["Lss", "Rss"] },
  { id: "rear", label: "Rear", speakers: ["Lrs", "Rrs"] },
  { id: "above_front", label: "Above front", speakers: ["Ltf", "Rtf"] },
  { id: "above_middle", label: "Above mid", speakers: ["Ltm", "Rtm"] },
  { id: "above_rear", label: "Above rear", speakers: ["Ltr", "Rtr"] },
];

/** A zone fader shows the loudest speaker in its group. */
export function zoneLevel(l: Levels, zone: ZoneId): number {
  const z = ZONES.find((q) => q.id === zone)!;
  return Math.max(0, ...z.speakers.map((s) => l[s] ?? 0));
}

/**
 * Move a zone fader. Speakers keep their balance inside the zone (scaled to the new max);
 * a zone that was silent is filled evenly.
 */
export function setZoneLevel(l: Levels, zone: ZoneId, value: number): Levels {
  const z = ZONES.find((q) => q.id === zone)!;
  const v = c01(value);
  const cur = zoneLevel(l, zone);
  const out: Levels = { ...l };
  for (const s of z.speakers) {
    const n = cur > 0 ? ((l[s] ?? 0) / cur) * v : v;
    if (n > 0) out[s] = c01(n);
    else delete out[s];
  }
  return out;
}

export function toggleSpeaker(l: Levels, id: SpeakerId, onLevel = 0.8): Levels {
  const out = { ...l };
  if ((out[id] ?? 0) > 0) delete out[id];
  else out[id] = onLevel;
  return out;
}

export function setSpeaker(l: Levels, id: SpeakerId, v: number): Levels {
  const out = { ...l };
  if (v <= 0) delete out[id];
  else out[id] = c01(v);
  return out;
}

/** Sum to 1 (empty stays empty). */
export function normalise(l: Levels): Levels {
  const sum = Object.values(l).reduce((a, b) => a + (b ?? 0), 0);
  if (sum <= 0) return {};
  return Object.fromEntries(Object.entries(l).map(([k, v]) => [k, (v ?? 0) / sum])) as Levels;
}

/**
 * Display-only estimate of which speakers a point at (x,y,z) hits.
 * weight = max(0, 1 - d/1.3)^2 per speaker, blended between the ear and above layers by z, then normalised.
 * Size widens the reach (d is shrunk by up to 60%).
 */
export function estimatePoint(x: number, y: number, z: number, size = 0): Levels {
  const reach = 1 - 0.6 * c01(size);
  const layerW = (layer: "ear" | "above") => (layer === "ear" ? 1 - c01(z) : c01(z));
  const out: Levels = {};
  for (const s of ROOM_SPEAKERS) {
    const lw = layerW(s.layer as "ear" | "above");
    if (lw <= 0) continue;
    const d = Math.hypot(s.x - x, s.y - y) * reach;
    const w = Math.max(0, 1 - d / 1.3) ** 2 * lw;
    if (w > 0) out[s.id] = w;
  }
  return normalise(out);
}

/** For a stereo stem in speakers mode: the side of a footprint each channel feeds. C and SUB get both. */
export function stereoSplit(l: Levels, channel: "L" | "R" | "mono"): Levels {
  if (channel === "mono") return { ...l };
  const out: Levels = {};
  for (const [k, v] of Object.entries(l) as [SpeakerId, number][]) {
    const side = speakerSide(k);
    if (side === "both" || side === channel) out[k] = v;
  }
  return out;
}

/** Same footprint, every speaker with the same amount (scaled by the loudest). */
export const allSpeakers = (v: number): Levels => Object.fromEntries(SPEAKER_IDS.filter((s) => s !== "SUB").map((s) => [s, c01(v)])) as Levels;

/** Mix of several feeds into per-speaker amount plus the colours feeding each speaker. */
export function aggregateFeeds(feeds: { id: string; colour: string; levels: Levels; gain: number }[]): Record<SpeakerId, { amount: number; sources: { id: string; colour: string; amount: number }[] }> {
  const out = Object.fromEntries(SPEAKER_IDS.map((s) => [s, { amount: 0, sources: [] as { id: string; colour: string; amount: number }[] }])) as Record<SpeakerId, { amount: number; sources: { id: string; colour: string; amount: number }[] }>;
  for (const f of feeds) {
    for (const [k, v] of Object.entries(f.levels) as [SpeakerId, number][]) {
      const a = v * f.gain;
      if (a <= 0 || !out[k]) continue;
      out[k].amount += a;
      out[k].sources.push({ id: f.id, colour: f.colour, amount: a });
    }
  }
  return out;
}

export const speakerPos = (id: SpeakerId) => SPEAKER[id];
