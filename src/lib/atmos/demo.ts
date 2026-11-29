import { supabase } from "@/integrations/supabase/client";
import { elementsForStem, type EntryMode } from "./factory";
import { allSpeakers } from "./footprint";
import { applyMove, setSend, type Scene } from "./ops";
import { demoPeaks } from "./waveform";
import type { Element, Move, Section, Space } from "./types";

type Style = "drum" | "pad" | "vocal" | "bass";
interface DemoStem {
  file: string;
  ch: 1 | 2;
  style: Style;
  entry: EntryMode;
  patch?: Partial<Element>;
}
const DEMO: DemoStem[] = [
  { file: "01_LEAD_VOX.wav", ch: 1, style: "vocal", entry: { mode: "mono" }, patch: { mode: "speakers", speaker_levels: { C: 1 } } },
  { file: "02_VOX_DBL_L.wav", ch: 1, style: "vocal", entry: { mode: "mono" }, patch: { x: -1, y: 0.1, z: 0, size: 0.15, gain_db: -4 } },
  { file: "03_VOX_DBL_R.wav", ch: 1, style: "vocal", entry: { mode: "mono" }, patch: { x: 1, y: 0.1, z: 0, size: 0.15, gain_db: -4 } },
  { file: "04_ADLIBS.wav", ch: 1, style: "vocal", entry: { mode: "mono" }, patch: { x: 0.6, y: -0.6, z: 0.5, gain_db: -6 } },
  { file: "05_808.wav", ch: 1, style: "bass", entry: { mode: "mono" }, patch: { x: 0, y: 1, z: 0, sub_send: 0.8, gain_db: -2 } },
  { file: "06_KICK.wav", ch: 1, style: "drum", entry: { mode: "mono" }, patch: { mode: "speakers", speaker_levels: { L: 0.6, C: 1, R: 0.6 }, sub_send: 0.4 } },
  { file: "07_HATS.wav", ch: 2, style: "drum", entry: { mode: "pair", width: 0.6 }, patch: { mode: "speakers", speaker_levels: { Ltf: 0.9, Rtf: 0.9 }, gain_db: -5 } },
  { file: "08_PAD.wav", ch: 2, style: "pad", entry: { mode: "pair", width: 0.8 }, patch: { mode: "speakers", speaker_levels: allSpeakers(0.7) as Record<string, number>, diffuse: 0.8, gain_db: -6 } },
  { file: "09_SYNTH.wav", ch: 1, style: "pad", entry: { mode: "mono" }, patch: { x: 0, y: 0.7, z: 0.3, size: 0.2, gain_db: -5 } },
  { file: "10_SNARE.wav", ch: 1, style: "drum", entry: { mode: "mono" }, patch: { x: 0, y: 0.9, z: 0, gain_db: -3 } },
];

/** Creates the demo project: ten placed sounds, a "Vocal plate" Space with sends, sections and a Circle move. */
export async function createDemoSong(userId: string): Promise<string> {
  const duration = 184.5;
  const bpm = 140;
  const { data: song, error } = await supabase
    .from("songs")
    .insert({ title: "Midnight Drive (demo)", artist: "Demo Artist", stems_folder: "/Users/me/Music/Stems/Midnight Drive", output_folder: "/Users/me/Music/Atmos/Midnight Drive", duration_s: duration, user_id: userId, bpm })
    .select("id")
    .single();
  if (error || !song) throw new Error(error?.message ?? "Could not create the demo song.");
  const newId = () => crypto.randomUUID();
  const stems = DEMO.map((d, i) => ({
    id: newId(),
    song_id: song.id,
    user_id: userId,
    file_name: d.file,
    file_path: `/Users/me/Music/Stems/Midnight Drive/${d.file}`,
    channels: d.ch,
    sample_rate: 48000,
    bit_depth: 24,
    duration_s: duration,
    peak_dbfs: -1.5 - i * 0.7,
    lufs_i: -16 - i * 1.3,
    waveform_peaks: demoPeaks(i + 1, 2000, d.style),
    proxy_path: null,
    sort_order: i,
  }));
  const s = await supabase.from("stems").insert(stems);
  if (s.error) throw new Error(s.error.message);
  let order = 0;
  const elements = DEMO.flatMap((d, i) => {
    const made = elementsForStem(stems[i]!, d.entry, { songId: song.id, userId, newId, startOrder: order });
    order += made.length;
    for (const m of made) {
      Object.assign(m, d.patch ?? {});
      m.name = m.name.replace(/^\d+_/, "");
      if (d.entry.mode === "pair" && m.mode === "point") m.x = m.stem_channel === "L" ? -Math.abs(m.x) : Math.abs(m.x);
    }
    return made;
  });
  const bar = (4 * 60) / bpm;
  const sections: Section[] = [
    { id: newId(), song_id: song.id, user_id: userId, name: "Intro", start_s: 0, end_s: 8 * bar, colour: "#4cc9f0" },
    { id: newId(), song_id: song.id, user_id: userId, name: "Verse", start_s: 8 * bar, end_s: 24 * bar, colour: "#80ed99" },
    { id: newId(), song_id: song.id, user_id: userId, name: "Hook", start_s: 24 * bar, end_s: 40 * bar, colour: "#f72585" },
  ];
  const plate: Space = { id: newId(), song_id: song.id, user_id: userId, name: "Vocal plate", plugin_id: "builtin.room", params: { size: 0.6, decay: 0.55, predelay: 0.25, mix: 1 }, inserts: [], speaker_levels: { L: 0.5, R: 0.5, Lss: 0.7, Rss: 0.7, Lrs: 0.8, Rrs: 0.8, Ltm: 0.6, Rtm: 0.6, Ltr: 0.5, Rtr: 0.5 }, tail_travel: 0.5, gain_db: -3, mute: false, colour: "#7dd3fc", sort_order: 0 };
  let scene: Scene = { elements, keyframes: [], spaces: [plate], sends: [], sections, moves: [], spaceKeyframes: [] };
  const byName = (n: string) => elements.find((e) => e.name.startsWith(n))!;
  for (const [n, a] of [["LEAD_VOX", 0.45], ["VOX_DBL_L", 0.3], ["VOX_DBL_R", 0.3], ["ADLIBS", 0.5]] as const) scene = setSend(scene, byName(n).id, plate.id, a, newId, userId);
  const synth = byName("SYNTH");
  const move: Move = { id: newId(), song_id: song.id, user_id: userId, target_type: "element", target_id: synth.id, preset: "circle", start_s: sections[2]!.start_s, end_s: sections[2]!.end_s, period_bars: 4, depth: 0.8, direction: 1, params: {} };
  scene = applyMove(scene, move, bpm, newId);

  const steps: [string, unknown[]][] = [
    ["sections", scene.sections ?? []],
    ["spaces", scene.spaces ?? []],
    ["elements", scene.elements],
    ["moves", scene.moves ?? []],
    ["element_sends", scene.sends ?? []],
    ["keyframes", scene.keyframes],
  ];
  for (const [table, rows] of steps) {
    if (!rows.length) continue;
    const r = await supabase.from(table as "elements").insert(rows as never);
    if (r.error) throw new Error(r.error.message);
  }
  return song.id;
}
