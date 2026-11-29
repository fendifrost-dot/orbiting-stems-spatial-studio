import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ChevronDown, Copy, Play, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { buildLayout } from "@/lib/atmos/layout";
import { canAddObjects, countUsage } from "@/lib/atmos/counters";
import { jobsQuery, outputsQuery, type JobOutput } from "@/lib/atmos/queries";
import { APPLE_MUSIC, evaluateReport } from "@/lib/atmos/report";
import type { Job } from "@/lib/atmos/types";
import { useEditor } from "@/components/atmos/editor";
import { PluginRack } from "@/components/atmos/plugin-rack";
import type { Insert } from "@/lib/atmos/types";
import { PassBadge, StatusBadge } from "@/components/atmos/badges";
import { ago, fmtBytes } from "@/components/atmos/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/songs/$songId/render")({
  component: RenderPage,
});

const OUTPUTS = [
  { key: "binaural_wav", label: "Binaural WAV (headphones)" },
  { key: "stereo_wav", label: "Stereo re-render" },
  { key: "surround_51_wav", label: "5.1 re-render" },
] as const;

function useJobsRealtime(songId: string) {
  const qc = useQueryClient();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const bump = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        void qc.invalidateQueries({ queryKey: ["jobs", songId] });
        void qc.invalidateQueries({ queryKey: ["outputs", songId] });
      }, 250);
    };
    const ch = supabase
      .channel(`jobs-${songId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "jobs", filter: `song_id=eq.${songId}` }, bump)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "jobs", filter: `song_id=eq.${songId}` }, bump)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "job_outputs" }, bump)
      .subscribe();
    return () => {
      clearTimeout(t);
      void supabase.removeChannel(ch);
    };
  }, [qc, songId]);
}

function RenderPage() {
  const ed = useEditor();
  const qc = useQueryClient();
  const [opts, setOpts] = useState<Record<string, boolean>>({ binaural_wav: true, stereo_wav: false, surround_51_wav: false });
  useJobsRealtime(ed.song.id);
  const { data: jobs = [] } = useQuery(jobsQuery(ed.song.id));
  const { data: outputs = [] } = useQuery(outputsQuery(ed.song.id, jobs.map((j) => j.id)));

  const queue = useMutation({
    mutationFn: async () => {
      const usage = countUsage(ed.elements, ed.song.bed_format);
      const check = canAddObjects(usage, 0);
      if (!check.ok) throw new Error(check.reason);
      if (ed.elements.length === 0) throw new Error("Nothing is placed yet. Add stems to the mix on the Stems tab.");
      const layout = buildLayout(ed.song, ed.elements, ed.stems, ed.keyframes);
      const outputsWanted = ["adm_bwf", ...OUTPUTS.filter((o) => opts[o.key]).map((o) => o.key)];
      const { error } = await supabase.from("jobs").insert({
        user_id: ed.userId,
        song_id: ed.song.id,
        type: "render_master",
        params: { outputs: outputsWanted, preset: { id: APPLE_MUSIC.id, max_integrated_lkfs: APPLE_MUSIC.maxIntegratedLkfs, max_true_peak_dbtp: APPLE_MUSIC.maxTruePeakDbtp }, output_folder: ed.song.output_folder },
        layout_snapshot: layout as never,
      });
      if (error) throw error;
      await supabase.from("songs").update({ status: "render_queued" }).eq("id", ed.song.id);
    },
    onSuccess: () => {
      toast.success("Render queued", { description: "Your engine will pick it up." });
      void qc.invalidateQueries({ queryKey: ["jobs", ed.song.id] });
      void qc.invalidateQueries({ queryKey: ["songs"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const latestReport = jobs.find((j) => j.type === "render_master" && j.status === "done" && j.report);

  return (
    <main className="mx-auto grid w-full max-w-7xl gap-4 px-3 py-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-semibold">Render master</h2>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox checked disabled /> ADM BWF master (always)
          </label>
          {OUTPUTS.map((o) => (
            <label key={o.key} className="flex min-h-11 items-center gap-3 text-sm">
              <Checkbox checked={!!opts[o.key]} onCheckedChange={(v) => setOpts({ ...opts, [o.key]: v === true })} /> {o.label}
            </label>
          ))}
          <div className="rounded-lg border border-border p-3 text-sm">
            <div className="text-xs text-muted-foreground">Target preset</div>
            {APPLE_MUSIC.label}
          </div>
          <div className="truncate font-mono text-xs text-muted-foreground">→ {ed.song.output_folder || "no output folder set"}</div>
          <Button className="h-12 w-full text-base" onClick={() => queue.mutate()} disabled={queue.isPending}>
            {queue.isPending ? "Queuing…" : "Render master"}
          </Button>
        </section>
        <MasterRack />
        {latestReport ? <ReportPanel job={latestReport} /> : null}
      </div>
      <section className="space-y-2">
        <h2 className="font-semibold">Jobs</h2>
        {jobs.length === 0 ? <p className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">No jobs yet.</p> : null}
        {jobs.map((j) => (
          <JobCard key={j.id} job={j} outputs={outputs.filter((o) => o.job_id === j.id)} />
        ))}
      </section>
    </main>
  );
}

function ReportPanel({ job }: { job: Job }) {
  const r = evaluateReport(job.report);
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Latest report</h2>
        <PassBadge pass={r.pass} />
      </div>
      <ul className="divide-y divide-border text-sm">
        {r.items.map((i) => (
          <li key={i.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
            <div className="min-w-0">
              <div>{i.label}</div>
              <div className="truncate font-mono text-xs text-muted-foreground">{i.value}</div>
            </div>
            <span className={cn("shrink-0 text-xs font-semibold", i.pass === null ? "text-muted-foreground" : i.pass ? "text-success" : "text-destructive")}>
              {i.pass === null ? "info" : i.pass ? "PASS" : "FAIL"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function JobCard({ job, outputs }: { job: Job; outputs: JobOutput[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("jobs").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", job.id).in("status", ["queued", "running"]);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["jobs", job.song_id] }),
    onError: (e) => toast.error(e.message),
  });
  const active = job.status === "queued" || job.status === "running";
  return (
    <div className="rounded-2xl border border-border bg-card">
      <div className="space-y-2 p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <div className="min-w-0">
            <div className="truncate font-medium">{job.type.replace(/_/g, " ")}</div>
            <div className="truncate text-xs text-muted-foreground">
              {ago(job.created_at)}
              {job.claimed_by ? ` · ${job.claimed_by}` : ""}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {job.type === "render_master" && job.status === "done" ? <PassBadge pass={evaluateReport(job.report).pass} /> : null}
            <StatusBadge status={job.status} />
            {active ? (
              <Button variant="ghost" size="icon" className="size-10" aria-label="Cancel job" onClick={() => cancel.mutate()}>
                <X className="size-4" />
              </Button>
            ) : null}
          </div>
        </div>
        {active || job.progress > 0 ? <Progress value={job.progress * 100} className="h-2" /> : null}
        {job.message ? <p className="text-sm text-muted-foreground">{job.message}</p> : null}
        {outputs.length ? (
          <ul className="space-y-2 pt-1">
            {outputs.map((o) => (
              <OutputRow key={o.id} o={o} />
            ))}
          </ul>
        ) : null}
      </div>
      <button type="button" onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-center gap-1 border-t border-border text-xs text-muted-foreground" aria-expanded={open}>
        Log <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open ? <JobLog jobId={job.id} /> : null}
    </div>
  );
}

function OutputRow({ o }: { o: JobOutput }) {
  const [url, setUrl] = useState<string | null>(null);
  async function listen() {
    if (!o.storage_path) return;
    const { data, error } = await supabase.storage.from("previews").createSignedUrl(o.storage_path, 3600);
    if (error || !data) toast.error("Could not open that file");
    else setUrl(data.signedUrl);
  }
  return (
    <li className="rounded-lg border border-border p-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium uppercase tracking-wide text-primary">{o.kind.replace(/_/g, " ")} · {fmtBytes(o.bytes)}</div>
          <div className="truncate font-mono text-xs">{o.local_path}</div>
        </div>
        <div className="flex shrink-0 gap-1">
          {o.storage_path && !url ? (
            <Button variant="ghost" size="icon" className="size-10" aria-label="Play output" onClick={listen}>
              <Play className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="size-10"
            aria-label="Copy path"
            onClick={() => {
              void navigator.clipboard.writeText(o.local_path);
              toast.success("Path copied");
            }}
          >
            <Copy className="size-4" />
          </Button>
        </div>
      </div>
      {url ? <audio controls src={url} className="mt-2 w-full" autoPlay /> : null}
    </li>
  );
}

function JobLog({ jobId }: { jobId: string }) {
  const qc = useQueryClient();
  const { data: lines = [] } = useQuery({
    queryKey: ["job_logs", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.from("job_logs").select("id,at,level,line").eq("job_id", jobId).order("id").limit(1000);
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    const ch = supabase
      .channel(`logs-${jobId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "job_logs", filter: `job_id=eq.${jobId}` }, () => void qc.invalidateQueries({ queryKey: ["job_logs", jobId] }))
      .subscribe();
    return () => void supabase.removeChannel(ch);
  }, [qc, jobId]);
  return (
    <pre className="max-h-72 overflow-auto border-t border-border bg-room p-3 font-mono text-[11px] leading-relaxed">
      {lines.length === 0 ? <span className="text-muted-foreground">No log lines yet.</span> : null}
      {lines.map((l) => (
        <div key={l.id} className={cn(l.level === "error" ? "text-destructive" : l.level === "warn" || l.level === "warning" ? "text-primary" : "text-foreground/80")}>
          <span className="text-muted-foreground">{new Date(l.at).toLocaleTimeString()} </span>
          {l.line}
        </div>
      ))}
    </pre>
  );
}

function MasterRack() {
  const ed = useEditor();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Insert[] | null>(null);
  const value = draft ?? ed.song.master_inserts ?? [];
  const save = async (v: Insert[]) => {
    setDraft(v);
    const { error } = await supabase.from("songs").update({ master_inserts: v as never }).eq("id", ed.song.id);
    if (error) toast.error("Could not save the master chain", { description: error.message });
    else await qc.invalidateQueries({ queryKey: ["song", ed.song.id] });
  };
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <h2 className="font-semibold">Master chain</h2>
      <p className="text-xs text-muted-foreground">Plug-ins on the whole mix, run in order by the engine.</p>
      <PluginRack title="Master plug-ins" value={value} onChange={(v) => void save(v)} onLive={setDraft} onLiveEnd={() => void save(value)} />
    </section>
  );
}
