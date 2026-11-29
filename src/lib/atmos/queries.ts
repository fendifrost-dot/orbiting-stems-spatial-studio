import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TemplateRule } from "./templates";
import type { Element, Job, Keyframe, Song, Stem } from "./types";

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

export interface SongListItem extends Song {
  lastRender: Pick<Job, "id" | "status" | "report" | "finished_at" | "created_at"> | null;
}

export const songsQuery = () =>
  queryOptions({
    queryKey: ["songs"],
    queryFn: async (): Promise<SongListItem[]> => {
      const songs = must(await supabase.from("songs").select("*").order("updated_at", { ascending: false })) as unknown as Song[];
      const jobs = must(
        await supabase.from("jobs").select("id,song_id,status,report,finished_at,created_at").eq("type", "render_master").order("created_at", { ascending: false }).limit(500),
      ) as unknown as (Job & { song_id: string })[];
      return songs.map((s) => ({ ...s, lastRender: jobs.find((j) => j.song_id === s.id) ?? null }));
    },
  });

export interface SongBundle {
  song: Song;
  stems: Stem[];
  elements: Element[];
  keyframes: Keyframe[];
}

export const songQuery = (songId: string) =>
  queryOptions({
    queryKey: ["song", songId],
    queryFn: async (): Promise<SongBundle | null> => {
      const song = must(await supabase.from("songs").select("*").eq("id", songId).maybeSingle()) as unknown as Song | null;
      if (!song) return null;
      const [stems, elements] = await Promise.all([
        supabase.from("stems").select("*").eq("song_id", songId).order("sort_order"),
        supabase.from("elements").select("*").eq("song_id", songId).order("sort_order"),
      ]);
      const els = must(elements) as unknown as Element[];
      const kfs = els.length ? (must(await supabase.from("keyframes").select("*").in("element_id", els.map((e) => e.id))) as unknown as Keyframe[]) : [];
      return { song, stems: must(stems) as unknown as Stem[], elements: els, keyframes: kfs };
    },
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
