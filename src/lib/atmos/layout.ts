import { z } from "zod";
import { BED_CHANNELS, BED_FORMATS, type Element, type Keyframe, type Song, type Stem } from "./types";

export const LAYOUT_SCHEMA = "atmos-layout/1";

export interface LayoutKeyframe {
  time_s: number;
  x: number;
  y: number;
  z: number;
  size: number;
  gain_db: number;
  interp: "linear" | "jump";
}
export interface LayoutElement {
  id: string;
  name: string;
  kind: "object" | "bed";
  bed_channel: string | null;
  stem_file: string | null;
  stem_channel: "mono" | "L" | "R";
  x: number;
  y: number;
  z: number;
  size: number;
  gain_db: number;
  mute: boolean;
  binaural_mode: "off" | "near" | "mid" | "far";
  linked_element_id: string | null;
  keyframes: LayoutKeyframe[];
}
export interface LayoutJson {
  schema: typeof LAYOUT_SCHEMA;
  song: {
    id: string;
    title: string;
    artist: string;
    sample_rate: number;
    bed_format: string;
    stems_folder: string;
    output_folder: string;
    stereo_reference_path: string | null;
  };
  elements: LayoutElement[];
}

type SongLike = Pick<Song, "id" | "title" | "artist" | "sample_rate" | "bed_format" | "stems_folder" | "output_folder" | "stereo_reference_path">;

export function buildLayout(song: SongLike, elements: readonly Element[], stems: readonly Pick<Stem, "id" | "file_name">[], keyframes: readonly Keyframe[]): LayoutJson {
  const stemName = new Map(stems.map((s) => [s.id, s.file_name]));
  const sorted = [...elements].sort((a, b) => a.sort_order - b.sort_order);
  return {
    schema: LAYOUT_SCHEMA,
    song: {
      id: song.id,
      title: song.title,
      artist: song.artist,
      sample_rate: song.sample_rate,
      bed_format: song.bed_format,
      stems_folder: song.stems_folder,
      output_folder: song.output_folder,
      stereo_reference_path: song.stereo_reference_path,
    },
    elements: sorted.map((e) => ({
      id: e.id,
      name: e.name,
      kind: e.kind,
      bed_channel: e.kind === "bed" ? e.bed_channel : null,
      stem_file: e.stem_id ? (stemName.get(e.stem_id) ?? null) : null,
      stem_channel: e.stem_channel,
      x: e.x,
      y: e.y,
      z: e.z,
      size: e.size,
      gain_db: e.gain_db,
      mute: e.mute,
      binaural_mode: e.binaural_mode,
      linked_element_id: e.linked_element_id,
      keyframes: keyframes
        .filter((k) => k.element_id === e.id)
        .sort((a, b) => a.time_s - b.time_s)
        .map((k) => ({ time_s: k.time_s, x: k.x, y: k.y, z: k.z, size: k.size, gain_db: k.gain_db, interp: k.interp })),
    })),
  };
}

const pose = {
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
  z: z.number().min(0).max(1),
  size: z.number().min(0).max(1),
  gain_db: z.number().min(-60).max(12),
};
const keyframeSchema = z.object({ time_s: z.number().min(0), ...pose, interp: z.enum(["linear", "jump"]) });
const elementSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    kind: z.enum(["object", "bed"]),
    bed_channel: z.enum(BED_CHANNELS as [string, ...string[]]).nullable(),
    stem_file: z.string().nullable(),
    stem_channel: z.enum(["mono", "L", "R"]),
    ...pose,
    mute: z.boolean(),
    binaural_mode: z.enum(["off", "near", "mid", "far"]),
    linked_element_id: z.string().nullable(),
    keyframes: z.array(keyframeSchema),
  })
  .refine((e) => (e.kind === "bed") === (e.bed_channel !== null), { message: "bed_channel is required for beds and must be null for objects" });
const layoutSchema = z.object({
  schema: z.literal(LAYOUT_SCHEMA),
  song: z.object({
    id: z.string(),
    title: z.string(),
    artist: z.string(),
    sample_rate: z.union([z.literal(48000), z.literal(96000)]),
    bed_format: z.enum(BED_FORMATS as [string, ...string[]]),
    stems_folder: z.string(),
    output_folder: z.string(),
    stereo_reference_path: z.string().nullable(),
  }),
  elements: z.array(elementSchema),
});

export function parseLayout(input: unknown): { ok: true; layout: LayoutJson } | { ok: false; error: string } {
  let data = input;
  if (typeof input === "string") {
    try {
      data = JSON.parse(input);
    } catch {
      return { ok: false, error: "Not valid JSON." };
    }
  }
  const r = layoutSchema.safeParse(data);
  if (!r.success) {
    const issue = r.error.issues[0];
    return { ok: false, error: issue ? `${issue.path.join(".") || "layout"}: ${issue.message}` : "Invalid layout." };
  }
  const ids = new Set(r.data.elements.map((e) => e.id));
  for (const e of r.data.elements) {
    if (e.linked_element_id && !ids.has(e.linked_element_id)) return { ok: false, error: `Element ${e.name}: linked_element_id points to a missing element.` };
  }
  return { ok: true, layout: r.data as LayoutJson };
}

/**
 * Turn a parsed layout into fresh rows for a song. New ids are generated; links and stems are remapped.
 * Stems are matched by file name; unmatched stem files are reported.
 */
export function layoutToRows(
  layout: LayoutJson,
  ctx: { songId: string; userId: string; stems: readonly Pick<Stem, "id" | "file_name">[]; newId: () => string; palette: readonly string[] },
): { elements: Element[]; keyframes: Keyframe[]; missingStems: string[] } {
  const idMap = new Map(layout.elements.map((e) => [e.id, ctx.newId()]));
  const stemByName = new Map(ctx.stems.map((s) => [s.file_name, s.id]));
  const missing = new Set<string>();
  const elements: Element[] = [];
  const keyframes: Keyframe[] = [];
  layout.elements.forEach((e, i) => {
    const id = idMap.get(e.id)!;
    let stemId: string | null = null;
    if (e.stem_file) {
      stemId = stemByName.get(e.stem_file) ?? null;
      if (!stemId) missing.add(e.stem_file);
    }
    elements.push({
      id,
      song_id: ctx.songId,
      user_id: ctx.userId,
      stem_id: stemId,
      stem_channel: e.stem_channel,
      name: e.name,
      kind: e.kind,
      bed_channel: (e.kind === "bed" ? e.bed_channel : null) as Element["bed_channel"],
      x: e.x,
      y: e.y,
      z: e.z,
      size: e.size,
      gain_db: e.gain_db,
      mute: e.mute,
      solo: false,
      binaural_mode: e.binaural_mode,
      linked_element_id: e.linked_element_id ? (idMap.get(e.linked_element_id) ?? null) : null,
      colour: ctx.palette[i % ctx.palette.length] ?? "#f5a524",
      sort_order: i,
    });
    for (const k of e.keyframes) keyframes.push({ id: ctx.newId(), element_id: id, user_id: ctx.userId, ...k });
  });
  return { elements, keyframes, missingStems: [...missing] };
}
