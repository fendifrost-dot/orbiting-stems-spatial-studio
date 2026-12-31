import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { buildLayout } from "./layout";
import { sha256Hex } from "./token";
import { canTransition } from "./jobs";
import type { Element, Keyframe, Section, Send, Song, Space, SpaceKeyframe, Stem } from "./types";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Max-Age": "86400",
};

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "content-type": "application/json", "cache-control": "no-store" } });

const JOB_TYPES = ["scan_stems", "render_master", "render_preview"] as const;
const uuid = z.string().uuid();
const finite = z.number().finite();

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("heartbeat"), name: z.string().min(1).max(100), version: z.string().max(50).optional(), capabilities: z.record(z.string(), z.unknown()).optional() }),
  z.object({ action: z.literal("claim_job"), types: z.array(z.enum(JOB_TYPES)).min(1), worker_name: z.string().max(100).optional() }),
  z.object({
    action: z.literal("update_job"),
    job_id: uuid,
    status: z.enum(["running", "done", "failed"]).optional(),
    progress: z.number().min(0).max(1).optional(),
    message: z.string().max(2000).optional(),
    report: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({ action: z.literal("append_log"), job_id: uuid, lines: z.array(z.object({ level: z.string().max(20).default("info"), line: z.string().max(4000) })).min(1).max(500) }),
  z.object({
    action: z.literal("upsert_stems"),
    song_id: uuid,
    stems: z
      .array(
        z.object({
          file_name: z.string().min(1).max(500),
          file_path: z.string().max(2000).default(""),
          channels: z.union([z.literal(1), z.literal(2)]),
          sample_rate: z.number().int().nullable().optional(),
          bit_depth: z.number().int().nullable().optional(),
          duration_s: finite.nonnegative().nullable().optional(),
          peak_dbfs: finite.nullable().optional(),
          lufs_i: finite.nullable().optional(),
          waveform_peaks: z.array(finite).max(8000).nullable().optional(),
          proxy_path: z.string().max(1000).nullable().optional(),
          sort_order: z.number().int().optional(),
        }),
      )
      .max(500),
  }),
  z.object({
    action: z.literal("add_output"),
    job_id: uuid,
    kind: z.enum(["adm_bwf", "binaural_wav", "stereo_wav", "surround_51_wav", "report_json", "preview_audio"]),
    local_path: z.string().min(1).max(2000),
    bytes: z.number().int().nonnegative().optional(),
    storage_path: z.string().max(1000).nullable().optional(),
  }),
  z.object({ action: z.literal("create_upload_url"), path: z.string().min(1).max(500), content_type: z.string().max(100).optional() }),
  z.object({ action: z.literal("get_layout"), song_id: uuid }),
]);

/** Resolve "foo/bar.mp3" to "{userId}/foo/bar.mp3"; refuse traversal or other users' folders. */
function userPath(userId: string, path: string): string {
  const clean = path.replace(/^\/+/, "");
  if (clean.split("/").some((seg) => seg === ".." || seg === ".")) throw new ApiError(400, "Path may not contain '.' or '..' segments.");
  const full = clean.startsWith(`${userId}/`) ? clean : `${userId}/${clean}`;
  return full;
}

async function authenticate(request: Request): Promise<string> {
  const h = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  if (!m || !m[1]) throw new ApiError(401, "Missing 'Authorization: Bearer <worker token>' header.");
  const hash = await sha256Hex(m[1].trim());
  const { data, error } = await supabaseAdmin.from("worker_tokens").select("id,user_id").eq("token_hash", hash).is("revoked_at", null).maybeSingle();
  if (error) throw new ApiError(500, "Token lookup failed.");
  if (!data) throw new ApiError(401, "Invalid or revoked worker token.");
  await supabaseAdmin.from("worker_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data.user_id;
}

async function ownJob(userId: string, jobId: string) {
  const { data } = await supabaseAdmin.from("jobs").select("id,status,type,song_id").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (!data) throw new ApiError(404, "Job not found.");
  return data;
}

async function ownSong(userId: string, songId: string) {
  const { data } = await supabaseAdmin.from("songs").select("*").eq("id", songId).eq("user_id", userId).maybeSingle();
  if (!data) throw new ApiError(404, "Song not found.");
  return data as unknown as Song;
}

export async function getLayoutFor(userId: string, songId: string) {
  const song = await ownSong(userId, songId);
  const [els, stems, spaces, sections, monitor] = await Promise.all([
    supabaseAdmin.from("elements").select("*").eq("song_id", songId).eq("user_id", userId),
    supabaseAdmin.from("stems").select("id,file_name").eq("song_id", songId).eq("user_id", userId),
    supabaseAdmin.from("spaces").select("*").eq("song_id", songId).eq("user_id", userId),
    supabaseAdmin.from("sections").select("*").eq("song_id", songId).eq("user_id", userId),
    supabaseAdmin.from("monitor_profiles").select("name,kind,layout,output_map,trims").eq("user_id", userId).eq("active", true).maybeSingle(),
  ]);
  const elements = (els.data ?? []) as unknown as Element[];
  const ids = elements.map((e) => e.id);
  const spaceIds = (spaces.data ?? []).map((s) => s.id);
  const [kfs, sends, skfs] = await Promise.all([
    ids.length ? supabaseAdmin.from("keyframes").select("*").in("element_id", ids).eq("user_id", userId) : { data: [] },
    ids.length ? supabaseAdmin.from("element_sends").select("*").in("element_id", ids).eq("user_id", userId) : { data: [] },
    spaceIds.length ? supabaseAdmin.from("space_keyframes").select("*").in("space_id", spaceIds).eq("user_id", userId) : { data: [] },
  ]);
  return buildLayout(song, elements, (stems.data ?? []) as Pick<Stem, "id" | "file_name">[], (kfs.data ?? []) as unknown as Keyframe[], {
    spaces: (spaces.data ?? []) as unknown as Space[],
    spaceKeyframes: (skfs.data ?? []) as unknown as SpaceKeyframe[],
    sends: (sends.data ?? []) as unknown as Send[],
    sections: (sections.data ?? []) as unknown as Section[],
    monitor: monitor.data ?? null,
  });
}

async function handle(userId: string, raw: unknown): Promise<unknown> {
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    throw new ApiError(400, i ? `Invalid body at '${i.path.join(".") || "action"}': ${i.message}` : "Invalid body.");
  }
  const b = parsed.data;
  const now = new Date().toISOString();
  switch (b.action) {
    case "heartbeat": {
      // A heartbeat without capabilities keeps the plug-in list already stored: the engine sends the full
      // list once when it starts and a light heartbeat every few seconds after that.
      const row: Record<string, unknown> = { user_id: userId, name: b.name, version: b.version ?? null, last_seen_at: now };
      if (b.capabilities !== undefined) row["capabilities"] = b.capabilities;
      const { data, error } = await supabaseAdmin
        .from("workers")
        .upsert(row as never, { onConflict: "user_id,name" })
        .select()
        .single();
      if (error) throw new ApiError(500, "Could not record heartbeat.");
      return { worker: data };
    }
    case "claim_job": {
      const { data, error } = await supabaseAdmin.rpc("claim_job", { _user_id: userId, _types: b.types, _worker: b.worker_name ?? "worker" });
      if (error) throw new ApiError(500, "Could not claim a job.");
      const job = Array.isArray(data) ? (data[0] ?? null) : (data ?? null);
      return { job };
    }
    case "update_job": {
      const job = await ownJob(userId, b.job_id);
      const to = b.status ?? job.status;
      if (!canTransition(job.status, to)) {
        throw new ApiError(409, job.status === "done" || job.status === "failed" || job.status === "cancelled" ? `Job is already ${job.status} and can no longer be changed.` : `Job cannot go from ${job.status} to ${to}.`);
      }
      const patch: Record<string, unknown> = {};
      if (b.status) patch["status"] = b.status;
      if (b.progress !== undefined) patch["progress"] = b.progress;
      if (b.message !== undefined) patch["message"] = b.message;
      if (b.report !== undefined) patch["report"] = b.report;
      if (b.status === "done" || b.status === "failed") patch["finished_at"] = now;
      if (b.status === "done") patch["progress"] = 1;
      const { data, error } = await supabaseAdmin.from("jobs").update(patch as never).eq("id", job.id).eq("user_id", userId).eq("status", job.status).select("id,status,progress").single();
      if (error) throw new ApiError(409, "The job changed while updating (it may have been cancelled). Fetch it again.");
      if (b.status === "done" || b.status === "failed") {
        const songStatus = job.type === "scan_stems" ? (b.status === "done" ? "scanned" : "scan_failed") : job.type === "render_master" ? (b.status === "done" ? "rendered" : "render_failed") : null;
        if (songStatus) await supabaseAdmin.from("songs").update({ status: songStatus }).eq("id", job.song_id).eq("user_id", userId);
      }
      return { job: data, cancelled: false };
    }
    case "append_log": {
      await ownJob(userId, b.job_id);
      const rows = b.lines.map((l) => ({ job_id: b.job_id, user_id: userId, level: l.level, line: l.line }));
      const { error } = await supabaseAdmin.from("job_logs").insert(rows);
      if (error) throw new ApiError(500, "Could not append log lines.");
      return { appended: rows.length };
    }
    case "upsert_stems": {
      await ownSong(userId, b.song_id);
      const rows = b.stems.map((s, i) => {
        const proxy = s.proxy_path ? userPath(userId, s.proxy_path) : null;
        return {
          song_id: b.song_id,
          user_id: userId,
          file_name: s.file_name,
          file_path: s.file_path,
          channels: s.channels,
          sample_rate: s.sample_rate ?? null,
          bit_depth: s.bit_depth ?? null,
          duration_s: s.duration_s ?? null,
          peak_dbfs: s.peak_dbfs ?? null,
          lufs_i: s.lufs_i ?? null,
          waveform_peaks: (s.waveform_peaks ?? null) as never,
          proxy_path: proxy,
          sort_order: s.sort_order ?? i,
        };
      });
      const { data, error } = rows.length
        ? await supabaseAdmin.from("stems").upsert(rows, { onConflict: "song_id,file_name" }).select("id,file_name")
        : { data: [], error: null };
      if (error) throw new ApiError(500, "Could not save stems.");
      const durations = b.stems.map((s) => s.duration_s ?? 0);
      const duration = durations.length ? Math.max(...durations) : null;
      await supabaseAdmin.from("songs").update({ duration_s: duration }).eq("id", b.song_id).eq("user_id", userId);
      return { stems: data, duration_s: duration };
    }
    case "add_output": {
      await ownJob(userId, b.job_id);
      const storage = b.storage_path ? userPath(userId, b.storage_path) : null;
      const { data, error } = await supabaseAdmin
        .from("job_outputs")
        .insert({ job_id: b.job_id, user_id: userId, kind: b.kind, local_path: b.local_path, bytes: b.bytes ?? null, storage_path: storage })
        .select()
        .single();
      if (error) throw new ApiError(500, "Could not add the output.");
      return { output: data };
    }
    case "create_upload_url": {
      const full = userPath(userId, b.path);
      const { data, error } = await supabaseAdmin.storage.from("previews").createSignedUploadUrl(full, { upsert: true });
      if (error || !data) throw new ApiError(500, "Could not create an upload URL.");
      return { path: full, signed_url: data.signedUrl, token: data.token, content_type: b.content_type ?? null, method: "PUT" };
    }
    case "get_layout":
      return { layout: await getLayoutFor(userId, b.song_id) };
  }
}

export async function workerApi(request: Request): Promise<Response> {
  try {
    const userId = await authenticate(request);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, "Body must be JSON: {\"action\": ...}.");
    }
    return json({ ok: true, ...(await handle(userId, body) as object) });
  } catch (e) {
    if (e instanceof ApiError) return json({ ok: false, error: e.message }, e.status);
    console.error("worker-api error", e);
    return json({ ok: false, error: "Internal error." }, 500);
  }
}

export const workerApiOptions = () => new Response(null, { status: 204, headers: CORS_HEADERS });
export const workerApiNotAllowed = () => json({ ok: false, error: "Use POST with a JSON body {action, ...}." }, 405);
