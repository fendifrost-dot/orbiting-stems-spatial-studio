import { allSpeakers, type Levels } from "./footprint";

export type ChipId = "centre" | "front_wide" | "sides" | "rear" | "above" | "everywhere" | "middle";
export interface PlacementPatch {
  mode: "point" | "speakers";
  speaker_levels: Levels;
  x?: number;
  y?: number;
  z?: number;
  size?: number;
}
export const CHIPS: { id: ChipId; label: string }[] = [
  { id: "centre", label: "Centre" },
  { id: "front_wide", label: "Front wide" },
  { id: "sides", label: "Sides only" },
  { id: "rear", label: "Rear" },
  { id: "above", label: "Above" },
  { id: "everywhere", label: "Everywhere" },
  { id: "middle", label: "Middle of the room" },
];

/** A chip only fills in mode / position / levels; the owner shapes it by hand afterwards. */
export function chipPatch(id: ChipId): PlacementPatch {
  switch (id) {
    case "centre":
      return { mode: "speakers", speaker_levels: { C: 1 } };
    case "front_wide":
      return { mode: "speakers", speaker_levels: { L: 0.9, R: 0.9, C: 0.5, Lw: 0.7, Rw: 0.7 } };
    case "sides":
      return { mode: "speakers", speaker_levels: { Lss: 1, Rss: 1 } };
    case "rear":
      return { mode: "speakers", speaker_levels: { Lrs: 1, Rrs: 1 } };
    case "above":
      return { mode: "speakers", speaker_levels: { Ltf: 0.8, Rtf: 0.8, Ltm: 0.8, Rtm: 0.8, Ltr: 0.8, Rtr: 0.8 } };
    case "everywhere":
      return { mode: "speakers", speaker_levels: allSpeakers(0.7) };
    case "middle":
      return { mode: "point", speaker_levels: {}, x: 0, y: 0, z: 0, size: 0.6 };
  }
}
