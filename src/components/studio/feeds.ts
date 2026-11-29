import { estimatePoint, stereoSplit, type Levels } from "@/lib/atmos/footprint";
import { dbToGain } from "@/lib/atmos/preview-engine";
import { BED_POSITIONS, SPEAKER_IDS, type SpeakerId } from "@/lib/atmos/speakers";
import type { BedChannel, Element, Pose, Send, Space } from "@/lib/atmos/types";

export const BED_SPEAKER: Record<BedChannel, SpeakerId> = { L: "L", R: "R", C: "C", LFE: "SUB", Lss: "Lss", Rss: "Rss", Lrs: "Lrs", Rrs: "Rrs", Lts: "Ltm", Rts: "Rtm" };

/** Static footprint of a sound at time t (no level): which speakers and how much. */
export function elementFootprint(el: Element, pose: Pose, levels: Record<string, number>): Levels {
  let out: Levels;
  if (el.kind === "bed" && el.bed_channel) out = { [BED_SPEAKER[el.bed_channel]]: 1 } as Levels;
  else if (el.mode === "speakers") out = stereoSplit(levels as Levels, el.stem_channel);
  else out = estimatePoint(pose.x, pose.y, pose.z, pose.size);
  if (el.sub_send > 0 && !(el.kind === "bed")) out = { ...out, SUB: Math.max(out.SUB ?? 0, el.sub_send) };
  return out;
}

export interface FeedSource {
  id: string;
  name: string;
  colour: string;
  kind: "element" | "space";
  amount: number; // 0..1 static
}
export interface SpeakerFeed {
  /** Live energy (static amount × current level), 0..~1. */
  energy: number;
  colour: string;
  sources: FeedSource[];
}

function mixColour(parts: { colour: string; w: number }[]): string {
  let r = 0, g = 0, b = 0, t = 0;
  for (const p of parts) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(p.colour);
    if (!m || p.w <= 0) continue;
    r += parseInt(m[1]!, 16) * p.w;
    g += parseInt(m[2]!, 16) * p.w;
    b += parseInt(m[3]!, 16) * p.w;
    t += p.w;
  }
  if (t <= 0) return "#f5a524";
  const h = (v: number) => Math.round(v / t).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function computeFeeds(args: {
  elements: Element[];
  spaces: Space[];
  sends: Send[];
  poseOf: (el: Element) => Pose;
  levelsOf: (el: Element) => Record<string, number>;
  spaceLevelsOf: (sp: Space) => Record<string, number>;
  levelOf: (el: Element) => number;
  only?: string | null;
}): Record<SpeakerId, SpeakerFeed> {
  const acc = Object.fromEntries(SPEAKER_IDS.map((s) => [s, { energy: 0, parts: [] as { colour: string; w: number }[], sources: [] as FeedSource[] }])) as Record<SpeakerId, { energy: number; parts: { colour: string; w: number }[]; sources: FeedSource[] }>;
  const anySolo = args.elements.some((e) => e.solo);
  const live = new Map<string, number>();
  for (const el of args.elements) {
    const fp = elementFootprint(el, args.poseOf(el), args.levelsOf(el));
    const lv = args.levelOf(el);
    live.set(el.id, el.mute || (anySolo && !el.solo) ? 0 : lv);
    for (const [k, v] of Object.entries(fp) as [SpeakerId, number][]) {
      if (!v) continue;
      acc[k].sources.push({ id: el.id, name: el.name, colour: el.colour, kind: "element", amount: v });
      if (args.only && args.only !== el.id) continue;
      const e = v * (live.get(el.id) ?? 0);
      acc[k].energy += e;
      acc[k].parts.push({ colour: el.colour, w: e + 0.001 });
    }
  }
  for (const sp of args.spaces) {
    const input = args.sends.filter((s) => s.space_id === sp.id).reduce((a, s) => a + s.amount * (live.get(s.element_id) ?? 0), 0);
    const g = sp.mute ? 0 : dbToGain(sp.gain_db) * Math.min(1, input) * 0.7;
    for (const [k, v] of Object.entries(args.spaceLevelsOf(sp))) {
      const id = k as SpeakerId;
      if (!acc[id] || !v) continue;
      acc[id].sources.push({ id: sp.id, name: sp.name, colour: sp.colour, kind: "space", amount: v });
      if (args.only && args.only !== sp.id) continue;
      acc[id].energy += v * g;
      acc[id].parts.push({ colour: sp.colour, w: v * g + 0.001 });
    }
  }
  return Object.fromEntries(SPEAKER_IDS.map((s) => [s, { energy: Math.min(1.5, acc[s].energy), colour: mixColour(acc[s].parts), sources: acc[s].sources }])) as Record<SpeakerId, SpeakerFeed>;
}

export const bedPos = (ch: BedChannel) => BED_POSITIONS[ch];
