import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TemplateRule } from "./templates";
import type { MonitorProfile } from "./monitor";
import type { Element, Job, Keyframe, Move, Section, Send, Song, Space, SpaceKeyframe, Stem } from "./types";

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

export interface SongListItem extends Song {
  lastRender: Pick<Job, "id" | "status" | "report" | "finished_at" | "created_at"> | null;
}

const numField = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const boolField = (v: unknown): boolean | null => (typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : null);

/** Pass/fail fields only. The songs list does not need the rest of the render report. */
function passReport(row: Record<string, unknown>): Record<string, unknown> {
  return {
    integrated_lkfs: numField(row["integrated_lkfs"]),
    true_peak_dbtp: numField(row["true_peak_dbtp"]),
    lfe_ok: boolField(row["lfe_ok"]),
    duration_s: numField(row["duration_s"]),
    reference_duration_s: numField(row["reference_duration_s"]),
    object_count: numField(row["object_count"]),
    bed_count: numField(row["bed_count"]),
  };
}

export const songsQuery = () =>
  queryOptions({
    queryKey: ["songs"],
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    queryFn: async (): Promise<SongListItem[]> => {
      const songs = must(await supabase.from("songs").select("*").order("updated_at", { ascending: false })) as unknown as Song[];
      const jobs = must(
        await supabase
          .from("jobs")
          .select("id,song_id,status,finished_at,created_at,integrated_lkfs:report->integrated_lkfs,true_peak_dbtp:report->true_peak_dbtp,lfe_ok:report->lfe_ok,duration_s:report->duration_s,reference_duration_s:report->reference_duration_s,object_count:report->object_count,bed_count:report->bed_count")
          .eq("type", "render_master")
          .order("created_at", { ascending: false })
          .limit(500),
      ) as unknown as (Record<string, unknown> & { id: string; song_id: string; status: Job["status"]; finished_at: string | null; created_at: string })[];
      const last = new Map<string, SongListItem["lastRender"]>();
      for (const j of jobs) {
        if (last.has(j.song_id)) continue;
        last.set(j.song_id, { id: j.id, status: j.status, finished_at: j.finished_at, created_at: j.created_at, report: passReport(j) });
      }
      return songs.map((s) => ({ ...s, lastRender: last.get(s.id) ?? null }));
    },
  });

export interface SongBundle {
  song: Song;
  stems: Stem[];
  elements: Element[];
  keyframes: Keyframe[];
  spaces: Space[];
  spaceKeyframes: SpaceKeyframe[];
  sends: Send[];
  sections: Section[];
  moves: Move[];
}

export const songQuery = (songId: string) =>
  queryOptions({
    queryKey: ["song", songId],
    // Local edits are the source of truth while the studio is open; never refetch on focus.
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<SongBundle | null> => {
      const song = must(await supabase.from("songs").select("*").eq("id", songId).maybeSingle()) as unknown as Song | null;
      if (!song) return null;
      const [stems, elements, spaces, sections, moves] = await Promise.all([
        supabase.from("stems").select("*").eq("song_id", songId).order("sort_order"),
        supabase.from("elements").select("*").eq("song_id", songId).order("sort_order"),
        supabase.from("spaces").select("*").eq("song_id", songId).order("sort_order"),
        supabase.from("sections").select("*").eq("song_id", songId).order("start_s"),
        supabase.from("moves").select("*").eq("song_id", songId),
      ]);
      const els = must(elements) as unknown as Element[];
      const sps = must(spaces) as unknown as Space[];
      const elIds = els.map((e) => e.id);
      const spIds = sps.map((x) => x.id);
      const [kfs, sends, skfs] = await Promise.all([
        elIds.length ? supabase.from("keyframes").select("*").in("element_id", elIds) : Promise.resolve({ data: [], error: null }),
        elIds.length ? supabase.from("element_sends").select("*").in("element_id", elIds) : Promise.resolve({ data: [], error: null }),
        spIds.length ? supabase.from("space_keyframes").select("*").in("space_id", spIds) : Promise.resolve({ data: [], error: null }),
      ]);
      return {
        song,
        stems: must(stems) as unknown as Stem[],
        elements: els,
        keyframes: must(kfs) as unknown as Keyframe[],
        spaces: sps,
        spaceKeyframes: must(skfs) as unknown as SpaceKeyframe[],
        sends: must(sends) as unknown as Send[],
        sections: must(sections) as unknown as Section[],
        moves: must(moves) as unknown as Move[],
      };
    },
  });

export const monitorQuery = () =>
  queryOptions({
    queryKey: ["monitor_profiles"],
    queryFn: async () => must(await supabase.from("monitor_profiles").select("*").order("created_at")) as unknown as MonitorProfile[],
  });

export const stemsQuery = (songId: string) =>
  queryOptions({
    queryKey: ["stems", songId],
    queryFn: async () => must(await supabase.from("stems").select("*").eq("song_id", songId).order("sort_order")) as unknown as Stem[],
  });

export const jobsQuery = (songId: string) =>
  queryOptions({
    queryKey: ["jobs", songId],
    queryFn: async () =>
      must(await supabase.from("jobs").select("id,user_id,song_id,type,status,progress,message,params,report,claimed_by,created_at,started_at,finished_at").eq("song_id", songId).order("created_at", { ascending: false }).limit(50)) as unknown as Job[],
    // Realtime pushes changes; this poll is a fallback while a job is active.
    refetchInterval: (q) => ((q.state.data ?? []).some((j) => j.status === "queued" || j.status === "running") ? 4000 : false),
  });

export interface JobOutput {
  id: string;
  job_id: string;
  kind: string;
  local_path: string;
  storage_path: string | null;
  bytes: number | null;
  created_at: string;
}
export const outputsQuery = (songId: string, jobIds: string[]) =>
  queryOptions({
    queryKey: ["outputs", songId, jobIds],
    queryFn: async () => (jobIds.length ? (must(await supabase.from("job_outputs").select("*").in("job_id", jobIds).order("created_at")) as unknown as JobOutput[]) : []),
  });

export interface TemplateRow {
  id: string;
  name: string;
  rules: TemplateRule[];
  created_at: string;
}
export const templatesQuery = () =>
  queryOptions({
    queryKey: ["templates"],
    queryFn: async () => must(await supabase.from("templates").select("*").order("created_at", { ascending: false })) as unknown as TemplateRow[],
  });

export const workersQuery = () =>
  queryOptions({
    queryKey: ["workers"],
    queryFn: async () => must(await supabase.from("workers").select("*").order("last_seen_at", { ascending: false })),
    refetchInterval: 15000,
  });

export const tokensQuery = () =>
  queryOptions({
    queryKey: ["worker_tokens"],
    queryFn: async () => must(await supabase.from("worker_tokens").select("id,name,created_at,last_used_at,revoked_at").order("created_at", { ascending: false })),
  });
