import { BED_POSITIONS } from "./speakers";
import { PALETTE, type BedChannel, type Element, type Stem } from "./types";

export interface Ctx {
  songId: string;
  userId: string;
  newId: () => string;
  startOrder: number;
}

export type EntryMode = { mode: "mono" } | { mode: "pair"; width: number } | { mode: "bed"; channel: BedChannel };

function base(ctx: Ctx, stem: Pick<Stem, "id">, order: number): Omit<Element, "id" | "name" | "kind" | "bed_channel" | "stem_channel" | "x" | "y" | "z"> {
  return {
    song_id: ctx.songId,
    user_id: ctx.userId,
    stem_id: stem.id,
    size: 0,
    gain_db: 0,
    mute: false,
    solo: false,
    binaural_mode: "mid",
    linked_element_id: null,
    colour: PALETTE[order % PALETTE.length] ?? "#f5a524",
    sort_order: order,
    inserts: [],
    mode: "point",
    speaker_levels: {},
    diffuse: 0,
    sub_send: 0,
    keep_in_mains: true,
    fx: {},
  };
}

export const stemLabel = (fileName: string) => fileName.replace(/\.[a-z0-9]+$/i, "");

/**
 * Elements a stem creates for the chosen entry mode.
 * pair: two linked objects, L at x=-width, R at x=+width. Stereo bed on L or R: L/R bed pair.
 */
export function elementsForStem(stem: Pick<Stem, "id" | "file_name" | "channels">, entry: EntryMode, ctx: Ctx): Element[] {
  const name = stemLabel(stem.file_name);
  const o = ctx.startOrder;
  if (entry.mode === "mono") {
    return [{ ...base(ctx, stem, o), id: ctx.newId(), name, kind: "object", bed_channel: null, stem_channel: "mono", x: 0, y: 0.5, z: 0 }];
  }
  if (entry.mode === "pair") {
    const w = Math.min(1, Math.max(0, entry.width));
    const lId = ctx.newId();
    const rId = ctx.newId();
    const b = base(ctx, stem, o);
    return [
      { ...b, id: lId, name: `${name} L`, kind: "object", bed_channel: null, stem_channel: "L", x: -w, y: 0.5, z: 0, linked_element_id: rId, sort_order: o },
      { ...b, id: rId, name: `${name} R`, kind: "object", bed_channel: null, stem_channel: "R", x: w, y: 0.5, z: 0, linked_element_id: lId, sort_order: o + 1 },
    ];
  }
  const b = base(ctx, stem, o);
  if (stem.channels === 2 && (entry.channel === "L" || entry.channel === "R")) {
    const lId = ctx.newId();
    const rId = ctx.newId();
    return [
      { ...b, id: lId, name: `${name} L`, kind: "bed", bed_channel: "L", stem_channel: "L", ...BED_POSITIONS.L, linked_element_id: rId },
      { ...b, id: rId, name: `${name} R`, kind: "bed", bed_channel: "R", stem_channel: "R", ...BED_POSITIONS.R, linked_element_id: lId, sort_order: o + 1 },
    ];
  }
  return [{ ...b, id: ctx.newId(), name, kind: "bed", bed_channel: entry.channel, stem_channel: "mono", ...BED_POSITIONS[entry.channel] }];
}

/**
 * "Start from my stereo mix": one element per stem so the room first sounds like the stereo record.
 * Stereo stems: a linked front pair at L/R. Mono stems: a dot at the front centre. Sub 0, no sends.
 */
export function stereoMixStart(stems: readonly Pick<Stem, "id" | "file_name" | "channels">[], ctx: Omit<Ctx, "startOrder">): Element[] {
  const out: Element[] = [];
  stems.forEach((st, i) => {
    const made = elementsForStem(st, st.channels === 2 ? { mode: "pair", width: 1 } : { mode: "mono" }, { ...ctx, startOrder: out.length });
    for (const m of made) {
      m.y = 1;
      m.z = 0;
      m.x = m.stem_channel === "L" ? -1 : m.stem_channel === "R" ? 1 : 0;
      m.sub_send = 0;
      m.colour = PALETTE[i % PALETTE.length] ?? m.colour;
    }
    out.push(...made);
  });
  return out;
}
