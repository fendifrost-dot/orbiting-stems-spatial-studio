import { supabase } from "@/integrations/supabase/client";
import { elementsForStem, type EntryMode } from "./factory";
import { demoPeaks } from "./waveform";

const DEMO: { file: string; ch: 1 | 2; style: "drum" | "pad" | "vocal" | "bass"; entry: EntryMode; pos?: { x: number; y: number; z: number } }[] = [
  { file: "01_KICK.wav", ch: 1, style: "drum", entry: { mode: "bed", channel: "C" } },
  { file: "02_808.wav", ch: 1, style: "bass", entry: { mode: "bed", channel: "LFE" } },
  { file: "03_DRUMS.wav", ch: 2, style: "drum", entry: { mode: "bed", channel: "L" } },
  { file: "04_LEAD_VOX.wav", ch: 1, style: "vocal", entry: { mode: "mono" }, pos: { x: 0, y: 0.8, z: 0 } },
  { file: "05_ADLIB.wav", ch: 1, style: "vocal", entry: { mode: "mono" }, pos: { x: 0.6, y: -0.4, z: 0.5 } },
  { file: "06_PAD.wav", ch: 2, style: "pad", entry: { mode: "pair", width: 0.8 } },
  { file: "07_KEYS.wav", ch: 2, style: "pad", entry: { mode: "pair", width: 0.5 } },
  { file: "08_FX_RISER.wav", ch: 1, style: "pad", entry: { mode: "mono" }, pos: { x: -0.5, y: -0.6, z: 0.8 } },
];

/** Creates a demo song with 8 fake stems (waveforms only, no audio) and a starter placement. */
export async function createDemoSong(userId: string): Promise<string> {
  const duration = 184.5;
  const { data: song, error } = await supabase
    .from("songs")
    .insert({ title: "Demo — Midnight Drive", artist: "Demo Artist", stems_folder: "/Users/me/Music/Stems/Midnight Drive", output_folder: "/Users/me/Music/Atmos/Midnight Drive", duration_s: duration, user_id: userId })
    .select("id")
    .single();
  if (error || !song) throw new Error(error?.message ?? "Could not create the demo song.");
  const stems = DEMO.map((d, i) => ({
    id: crypto.randomUUID(),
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
    const made = elementsForStem(stems[i]!, d.entry, { songId: song.id, userId, newId: () => crypto.randomUUID(), startOrder: order });
    order += made.length;
    if (d.pos) for (const m of made) Object.assign(m, d.pos);
    return made;
  });
  const e = await supabase.from("elements").insert(elements as never);
  if (e.error) throw new Error(e.error.message);
  const riser = elements.find((el) => el.name.startsWith("08_FX"));
  if (riser) {
    await supabase.from("keyframes").insert([
      { element_id: riser.id, user_id: userId, time_s: 20, x: -0.9, y: -0.9, z: 0, size: 0.1, gain_db: -12, interp: "linear" },
      { element_id: riser.id, user_id: userId, time_s: 28, x: 0, y: 0.6, z: 1, size: 0.5, gain_db: 0, interp: "linear" },
      { element_id: riser.id, user_id: userId, time_s: 36, x: 0.9, y: -0.9, z: 0.4, size: 0.2, gain_db: -6, interp: "jump" },
    ]);
  }
  return song.id;
}
