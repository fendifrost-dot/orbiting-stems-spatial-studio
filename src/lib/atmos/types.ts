// Shared domain types. Coordinates: x -1 left..+1 right, y -1 back..+1 front, z 0 ear..1 ceiling.
export type BedChannel = "L" | "R" | "C" | "LFE" | "Lss" | "Rss" | "Lrs" | "Rrs" | "Lts" | "Rts";
export const BED_CHANNELS: BedChannel[] = ["L", "R", "C", "LFE", "Lss", "Rss", "Lrs", "Rrs", "Lts", "Rts"];
export type BedFormat = "2.0" | "5.1" | "7.1" | "5.1.2" | "7.1.2";
export const BED_FORMATS: BedFormat[] = ["2.0", "5.1", "7.1", "5.1.2", "7.1.2"];
export type BinauralMode = "off" | "near" | "mid" | "far";
export const BINAURAL_MODES: BinauralMode[] = ["off", "near", "mid", "far"];
export type Interp = "linear" | "jump";
export type StemChannel = "mono" | "L" | "R";
export type ElementKind = "object" | "bed";
export type JobType = "scan_stems" | "render_master" | "render_preview";
export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";

/** One plug-in in a chain. params values are normalised 0..1. */
export interface Insert {
  plugin_id: string;
  name: string;
  params: Record<string, number>;
  bypass: boolean;
}

export interface Song {
  id: string;
  user_id: string;
  title: string;
  artist: string;
  stems_folder: string;
  output_folder: string;
  sample_rate: number;
  bed_format: BedFormat;
  stereo_reference_path: string | null;
  duration_s: number | null;
  master_inserts: Insert[];
  bpm: number;
  master_fx: Record<string, unknown>;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface Stem {
  id: string;
  song_id: string;
  user_id: string;
  file_name: string;
  file_path: string;
  channels: number;
  sample_rate: number | null;
  bit_depth: number | null;
  duration_s: number | null;
  peak_dbfs: number | null;
  lufs_i: number | null;
  waveform_peaks: number[] | null;
  proxy_path: string | null;
  sort_order: number;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  size: number;
  gain_db: number;
}

export interface Element extends Pose {
  id: string;
  song_id: string;
  user_id: string;
  stem_id: string | null;
  stem_channel: StemChannel;
  name: string;
  kind: ElementKind;
  bed_channel: BedChannel | null;
  mute: boolean;
  solo: boolean;
  binaural_mode: BinauralMode;
  linked_element_id: string | null;
  colour: string;
  sort_order: number;
  inserts: Insert[];
  mode: PlaceMode;
  speaker_levels: Record<string, number>;
  diffuse: number;
  sub_send: number;
  keep_in_mains: boolean;
  fx: Record<string, unknown>;
}

export type PlaceMode = "point" | "speakers";

/** A reverb return that fills the room. Has a pose too (for moves and the cloud on the map). */
export interface Space {
  id: string;
  song_id: string;
  user_id: string;
  name: string;
  plugin_id: string;
  params: Record<string, number>;
  inserts: Insert[];
  speaker_levels: Record<string, number>;
  tail_travel: number;
  gain_db: number;
  mute: boolean;
  colour: string;
  sort_order: number;
}
export interface SpaceKeyframe extends Pose {
  id: string;
  space_id: string;
  user_id: string;
  move_id: string | null;
  time_s: number;
  speaker_levels: Record<string, number> | null;
  interp: Interp;
}
export interface Send {
  id: string;
  element_id: string;
  space_id: string;
  user_id: string;
  amount: number;
}
export interface Section {
  id: string;
  song_id: string;
  user_id: string;
  name: string;
  start_s: number;
  end_s: number;
  colour: string;
}
export interface Move {
  id: string;
  song_id: string;
  user_id: string;
  target_type: "element" | "space";
  target_id: string;
  preset: string;
  start_s: number;
  end_s: number;
  period_bars: number;
  depth: number;
  direction: number;
  params: { path?: { x: number; y: number }[] } & Record<string, unknown>;
}

export interface Keyframe extends Pose {
  id: string;
  element_id: string;
  user_id: string;
  time_s: number;
  interp: Interp;
  move_id?: string | null;
  speaker_levels?: Record<string, number> | null;
}

export interface Job {
  id: string;
  user_id: string;
  song_id: string;
  type: JobType;
  status: JobStatus;
  progress: number;
  message: string | null;
  params: Record<string, unknown>;
  layout_snapshot: unknown;
  report: Record<string, unknown> | null;
  claimed_by: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampPose<T extends Pose>(p: T): T {
  return {
    ...p,
    x: clamp(p.x, -1, 1),
    y: clamp(p.y, -1, 1),
    z: clamp(p.z, 0, 1),
    size: clamp(p.size, 0, 1),
    gain_db: clamp(p.gain_db, -60, 12),
  };
}

export const PALETTE = ["#f5a524", "#4cc9f0", "#f72585", "#80ed99", "#b388ff", "#ff6b6b", "#ffd166", "#06d6a0", "#118ab2", "#ef476f"];
