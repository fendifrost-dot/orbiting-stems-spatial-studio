import type { BedChannel, BedFormat, Element } from "./types";

export const MAX_OBJECTS = 118;
export const MAX_TRACKS = 128;

const FORMAT_CHANNELS: Record<BedFormat, BedChannel[]> = {
  "2.0": ["L", "R"],
  "5.1": ["L", "R", "C", "LFE", "Lss", "Rss"],
  "7.1": ["L", "R", "C", "LFE", "Lss", "Rss", "Lrs", "Rrs"],
  "5.1.2": ["L", "R", "C", "LFE", "Lss", "Rss", "Lts", "Rts"],
  "7.1.2": ["L", "R", "C", "LFE", "Lss", "Rss", "Lrs", "Rrs", "Lts", "Rts"],
};

export function bedChannelsFor(format: BedFormat): BedChannel[] {
  return FORMAT_CHANNELS[format];
}

export interface Usage {
  objects: number;
  bedTracks: number;
  total: number;
}

/** The bed always occupies all channels of its format; each object element takes one track. */
export function countUsage(elements: readonly Pick<Element, "kind">[], format: BedFormat): Usage {
  const objects = elements.filter((e) => e.kind === "object").length;
  const bedTracks = FORMAT_CHANNELS[format].length;
  return { objects, bedTracks, total: objects + bedTracks };
}

export function canAddObjects(usage: Usage, add: number): { ok: true } | { ok: false; reason: string } {
  if (usage.objects + add > MAX_OBJECTS)
    return { ok: false, reason: `That would use ${usage.objects + add} objects; the limit is ${MAX_OBJECTS}.` };
  if (usage.total + add > MAX_TRACKS)
    return { ok: false, reason: `That would use ${usage.total + add} tracks; the limit is ${MAX_TRACKS}.` };
  return { ok: true };
}
