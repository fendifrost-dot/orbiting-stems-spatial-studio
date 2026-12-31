import { z } from "zod";
import { cleanLevels } from "./footprint";
import { echoesFromLayout, echoesToLayout, readEchoes, type Echo, type LayoutEcho } from "./echoes";
import { readMasterFx, readTone } from "./tone";
import { BED_CHANNELS, BED_FORMATS, type Element, type Keyframe, type Section, type Send, type Song, type Space, type SpaceKeyframe, type Stem } from "./types";

export const LAYOUT_SCHEMA = "atmos-layout/2";
export const LEGACY_LAYOUT_SCHEMA = "atmos-layout/1";
export const SPEAKER_LAYOUT = "9.1.6";

export interface LayoutInsert {
  plugin_id: string;
  name: string;
  params: Record<string, number>;
  bypass: boolean;
}
export interface LayoutKeyframe {
  time_s: number;
  x: number;
  y: number;
  z: number;
  size: number;
  gain_db: number;
  interp: "linear" | "jump";
  speaker_levels?: Record<string, number> | null;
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
  mode: "point" | "speakers";
  speaker_levels: Record<string, number>;
  diffuse: number;
  sub_send: number;
  keep_in_mains: boolean;
  fx: Record<string, unknown>;
  /** A send goes to a Space (reverb) or an echo. */
  sends: ({ space_id: string; amount: number } | { echo_id: string; amount: number })[];
  inserts: LayoutInsert[];
  keyframes: LayoutKeyframe[];
}
export interface LayoutSpace {
  id: string;
  name: string;
  plugin_id: string;
  params: Record<string, number>;
  inserts: LayoutInsert[];
  speaker_levels: Record<string, number>;
  tail_travel: number;
  gain_db: number;
  mute: boolean;
  keyframes: LayoutKeyframe[];
}
export interface LayoutJson {
  schema: typeof LAYOUT_SCHEMA;
  speaker_layout: typeof SPEAKER_LAYOUT;
  song: {
    id: string;
    title: string;
    artist: string;
    sample_rate: number;
    bed_format: string;
    stems_folder: string;
    output_folder: string;
    stereo_reference_path: string | null;
    bpm: number;
    sections: { name: string; start_s: number; end_s: number }[];
    master_fx: { limiter_on: boolean; ceiling_dbtp: number };
    master_inserts: LayoutInsert[];
  };
  elements: LayoutElement[];
  spaces: LayoutSpace[];
  echoes: LayoutEcho[];
  monitor: unknown;
}

type SongLike = Pick<Song, "id" | "title" | "artist" | "sample_rate" | "bed_format" | "stems_folder" | "output_folder" | "stereo_reference_path"> & Partial<Pick<Song, "master_inserts" | "bpm" | "master_fx">>;
const cleanInserts = (l: readonly LayoutInsert[] | null | undefined): LayoutInsert[] => (l ?? []).map((i) => ({ plugin_id: i.plugin_id, name: i.name, params: { ...i.params }, bypass: i.bypass }));
const keyOut = (k: Keyframe | SpaceKeyframe): LayoutKeyframe => ({
  time_s: k.time_s,
  x: k.x,
  y: k.y,
  z: k.z,
  size: k.size,
  gain_db: k.gain_db,
  interp: k.interp,
  ...(k.speaker_levels ? { speaker_levels: cleanLevels(k.speaker_levels) as Record<string, number> } : {}),
});

export interface LayoutExtras {
  spaces?: readonly Space[];
  spaceKeyframes?: readonly SpaceKeyframe[];
  sends?: readonly Send[];
  sections?: readonly Section[];
  monitor?: unknown;
}

export function buildLayout(song: SongLike, elements: readonly Element[], stems: readonly Pick<Stem, "id" | "file_name">[], keyframes: readonly Keyframe[], extras: LayoutExtras = {}): LayoutJson {
  const stemName = new Map(stems.map((s) => [s.id, s.file_name]));
  const sorted = [...elements].sort((a, b) => a.sort_order - b.sort_order);
  const byTime = <T extends { time_s: number }>(l: T[]) => l.sort((a, b) => a.time_s - b.time_s);
  const echo = echoesToLayout(readEchoes(song.master_fx), new Set(elements.map((e) => e.id)));
  const mfx = readMasterFx(song.master_fx);
  return {
    schema: LAYOUT_SCHEMA,
    speaker_layout: SPEAKER_LAYOUT,
    song: {
      id: song.id,
      title: song.title,
      artist: song.artist,
      sample_rate: song.sample_rate,
      bed_format: song.bed_format,
      stems_folder: song.stems_folder,
      output_folder: song.output_folder,
      stereo_reference_path: song.stereo_reference_path,
      bpm: song.bpm ?? 120,
      sections: [...(extras.sections ?? [])].sort((a, b) => a.start_s - b.start_s).map((s) => ({ name: s.name, start_s: s.start_s, end_s: s.end_s })),
      master_fx: { limiter_on: mfx.limiter_on, ceiling_dbtp: mfx.ceiling_dbtp },
      master_inserts: cleanInserts(song.master_inserts),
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
      mode: e.mode ?? "point",
      speaker_levels: cleanLevels(e.speaker_levels) as Record<string, number>,
      diffuse: e.diffuse ?? 0,
      sub_send: e.sub_send ?? 0,
      keep_in_mains: e.keep_in_mains ?? true,
      fx: readTone(e.fx) as unknown as Record<string, unknown>,
      sends: [...(extras.sends ?? []).filter((s) => s.element_id === e.id && s.amount > 0).map((s) => ({ space_id: s.space_id, amount: s.amount })), ...(echo.sends.get(e.id) ?? [])],
      inserts: cleanInserts(e.inserts),
      keyframes: byTime(keyframes.filter((k) => k.element_id === e.id).map(keyOut)),
    })),
    spaces: [...(extras.spaces ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => ({
        id: s.id,
        name: s.name,
        plugin_id: s.plugin_id,
        params: { ...s.params },
        inserts: cleanInserts(s.inserts),
        speaker_levels: cleanLevels(s.speaker_levels) as Record<string, number>,
        tail_travel: s.tail_travel,
        gain_db: s.gain_db,
        mute: s.mute,
        keyframes: byTime((extras.spaceKeyframes ?? []).filter((k) => k.space_id === s.id).map(keyOut)),
      })),
    echoes: echo.echoes,
    monitor: extras.monitor ?? null,
  };
}

const pose = {
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
  z: z.number().min(0).max(1),
  size: z.number().min(0).max(1),
  gain_db: z.number().min(-60).max(12),
};
const unit = z.number().min(0).max(1);
const levels = z.record(z.string(), unit);
const insertSchema = z.object({ plugin_id: z.string().min(1), name: z.string(), params: z.record(z.string(), unit), bypass: z.boolean() });
const keyframeSchema = z.object({ time_s: z.number().min(0), ...pose, interp: z.enum(["linear", "jump"]), speaker_levels: levels.nullable().optional() });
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
    mode: z.enum(["point", "speakers"]).default("point"),
    speaker_levels: levels.default({}),
    diffuse: unit.default(0),
    sub_send: unit.default(0),
    keep_in_mains: z.boolean().default(true),
    fx: z.record(z.string(), z.unknown()).default({}),
    sends: z.array(z.union([z.object({ space_id: z.string(), amount: unit }), z.object({ echo_id: z.string(), amount: unit })])).default([]),
    inserts: z.array(insertSchema).default([]),
    keyframes: z.array(keyframeSchema),
  })
  .refine((e) => (e.kind === "bed") === (e.bed_channel !== null), { message: "bed_channel is required for beds and must be null for objects" });
const spaceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  plugin_id: z.string().min(1),
  params: z.record(z.string(), unit).default({}),
  inserts: z.array(insertSchema).default([]),
  speaker_levels: levels.default({}),
  tail_travel: unit.default(0.3),
  gain_db: z.number().min(-60).max(12).default(0),
  mute: z.boolean().default(false),
  keyframes: z.array(keyframeSchema).default([]),
});
const echoSpeaker = z.enum(["L", "C", "R", "Lw", "Rw", "Lss", "Rss", "Lrs", "Rrs", "Ltf", "Rtf", "Ltm", "Rtm", "Ltr", "Rtr"]);
const echoSchema = z.object({
  id: z.string().min(1),
  name: z.string().default("Echo"),
  time: z.union([z.string().regex(/^\s*\d+\s*\/\s*\d+\s*[dt]?\s*$/), z.object({ ms: z.number().positive().max(4000) })]).default("1/4"),
  feedback: z.number().min(0).lt(1).default(0.5),
  level_db: z.number().min(-60).max(12).default(0),
  repeat_db: z.array(z.number()).optional(),
  path: z.array(z.union([echoSpeaker, z.array(echoSpeaker).min(1)])).min(1).default([["L"]]),
  after_path: z.enum(["cycle", "hold", "bounce", "stop"]).default("cycle"),
  tone: z.object({ low_cut_hz: z.number().min(0).default(0), high_cut_hz: z.number().min(0).default(0), darken: unit.default(0.25) }).partial().default({}),
  drive: unit.default(0),
  mute: z.boolean().default(false),
});
const layoutSchema = z.object({
  schema: z.union([z.literal(LAYOUT_SCHEMA), z.literal(LEGACY_LAYOUT_SCHEMA)]),
  speaker_layout: z.literal(SPEAKER_LAYOUT).default(SPEAKER_LAYOUT),
  song: z.object({
    id: z.string(),
    title: z.string(),
    artist: z.string(),
    sample_rate: z.union([z.literal(48000), z.literal(96000)]),
    bed_format: z.enum(BED_FORMATS as [string, ...string[]]),
    stems_folder: z.string(),
    output_folder: z.string(),
    stereo_reference_path: z.string().nullable(),
    bpm: z.number().positive().max(400).default(120),
    sections: z.array(z.object({ name: z.string(), start_s: z.number().min(0), end_s: z.number().min(0) })).default([]),
    master_fx: z.object({ limiter_on: z.boolean(), ceiling_dbtp: z.number() }).default({ limiter_on: false, ceiling_dbtp: -1 }),
    master_inserts: z.array(insertSchema).default([]),
  }),
  elements: z.array(elementSchema),
  spaces: z.array(spaceSchema).default([]),
  echoes: z.array(echoSchema).default([]),
  monitor: z.unknown().optional(),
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
  const spaceIds = new Set(r.data.spaces.map((s) => s.id));
  const echoIds = new Set(r.data.echoes.map((s) => s.id));
  for (const e of r.data.elements) {
    if (e.linked_element_id && !ids.has(e.linked_element_id)) return { ok: false, error: `Element ${e.name}: linked_element_id points to a missing element.` };
    for (const s of e.sends) {
      if ("space_id" in s && !spaceIds.has(s.space_id)) return { ok: false, error: `Element ${e.name}: a send points to a missing space.` };
      if ("echo_id" in s && !echoIds.has(s.echo_id)) return { ok: false, error: `Element ${e.name}: a send points to a missing echo.` };
    }
  }
  // a path step may be one speaker or a group: always a group from here on
  const echoes = r.data.echoes.map((e) => ({ ...e, path: e.path.map((p) => (Array.isArray(p) ? p : [p])) }));
  // v1 files are upgraded: every new field takes its default.
  return { ok: true, layout: { ...(r.data as unknown as LayoutJson), echoes: echoes as unknown as LayoutEcho[], schema: LAYOUT_SCHEMA, monitor: r.data.monitor ?? null } };
}

/**
 * Turn a parsed layout into fresh rows for a song. New ids are generated; links, sends and stems are remapped.
 * Stems are matched by file name; unmatched stem files are reported.
 */
export function layoutToRows(
  layout: LayoutJson,
  ctx: { songId: string; userId: string; stems: readonly Pick<Stem, "id" | "file_name">[]; newId: () => string; palette: readonly string[] },
): { elements: Element[]; keyframes: Keyframe[]; spaces: Space[]; spaceKeyframes: SpaceKeyframe[]; sends: Send[]; sections: Section[]; echoes: Echo[]; missingStems: string[] } {
  const idMap = new Map(layout.elements.map((e) => [e.id, ctx.newId()]));
  const spaceMap = new Map(layout.spaces.map((s) => [s.id, ctx.newId()]));
  const stemByName = new Map(ctx.stems.map((s) => [s.file_name, s.id]));
  const missing = new Set<string>();
  const elements: Element[] = [];
  const keyframes: Keyframe[] = [];
  const sends: Send[] = [];
  const echoSends: { element_id: string; echo_id: string; amount: number }[] = [];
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
      inserts: cleanInserts(e.inserts),
      mode: e.mode,
      speaker_levels: cleanLevels(e.speaker_levels) as Record<string, number>,
      diffuse: e.diffuse,
      sub_send: e.sub_send,
      keep_in_mains: e.keep_in_mains,
      fx: e.fx,
    });
    for (const k of e.keyframes) keyframes.push({ id: ctx.newId(), element_id: id, user_id: ctx.userId, move_id: null, ...k, speaker_levels: k.speaker_levels ?? null });
    for (const s of e.sends) {
      if ("echo_id" in s) echoSends.push({ element_id: id, echo_id: s.echo_id, amount: s.amount });
      else sends.push({ id: ctx.newId(), element_id: id, space_id: spaceMap.get(s.space_id)!, user_id: ctx.userId, amount: s.amount });
    }
  });
  const spaces: Space[] = [];
  const spaceKeyframes: SpaceKeyframe[] = [];
  layout.spaces.forEach((s, i) => {
    const id = spaceMap.get(s.id)!;
    spaces.push({ id, song_id: ctx.songId, user_id: ctx.userId, name: s.name, plugin_id: s.plugin_id, params: s.params, inserts: cleanInserts(s.inserts), speaker_levels: s.speaker_levels, tail_travel: s.tail_travel, gain_db: s.gain_db, mute: s.mute, colour: "#7dd3fc", sort_order: i });
    for (const k of s.keyframes) spaceKeyframes.push({ id: ctx.newId(), space_id: id, user_id: ctx.userId, move_id: null, ...k, speaker_levels: k.speaker_levels ?? null });
  });
  const sections: Section[] = layout.song.sections.filter((s) => s.end_s > s.start_s).map((s, i) => ({ id: ctx.newId(), song_id: ctx.songId, user_id: ctx.userId, name: s.name, start_s: s.start_s, end_s: s.end_s, colour: ctx.palette[i % ctx.palette.length] ?? "#f5a524" }));
  const echoes = echoesFromLayout(layout.echoes ?? [], echoSends, ctx.newId);
  return { elements, keyframes, spaces, spaceKeyframes, sends, sections, echoes, missingStems: [...missing] };
}
