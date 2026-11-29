import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { createDemoSong } from "@/lib/atmos/demo";
import { OWNER_ID } from "@/lib/atmos/owner";
import { songsQuery } from "@/lib/atmos/queries";
import { evaluateReport } from "@/lib/atmos/report";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PassBadge, StatusBadge } from "@/components/atmos/badges";
import { fmtTime } from "@/components/atmos/format";
import { SongSettingsDialog } from "@/components/atmos/song-menu";
import { Lbl } from "./controls";

export function SongsPanel({ currentId, onPicked }: { currentId?: string; onPicked?: () => void }) {
  const { data: songs = [] } = useQuery(songsQuery());
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({ title: "", artist: "", stems_folder: "", output_folder: "" });
  const [settings, setSettings] = useState(false);
  const open = (id: string) => {
    navigate({ to: "/", search: { song: id } });
    onPicked?.();
  };
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("songs").insert({ ...f, user_id: OWNER_ID }).select("id").single();
      if (error) throw error;
      return data.id;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ["songs"] });
      setF({ title: "", artist: "", stems_folder: "", output_folder: "" });
      open(id);
    },
    onError: (e) => toast.error(e.message),
  });
  const demo = useMutation({
    mutationFn: () => createDemoSong(OWNER_ID),
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ["songs"] });
      open(id);
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("songs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["songs"] });
      navigate({ to: "/", search: {} });
    },
    onError: (e) => toast.error(e.message),
  });
  const field = (k: keyof typeof f, placeholder: string, mono = false) => (
    <Input aria-label={placeholder} required={k !== "artist"} placeholder={placeholder} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={cn("h-10 text-base sm:text-sm", mono && "font-mono")} />
  );
  return (
    <div className="divide-y divide-border">
      <ul>
        {songs.map((s) => {
          const r = s.lastRender;
          return (
            <li key={s.id} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2", s.id === currentId && "bg-raised")}>
              <button type="button" className="min-w-0 text-left" onClick={() => open(s.id)}>
                <div className="truncate text-sm font-medium">{s.title}</div>
                <div className="truncate font-mono text-[10px] text-muted-foreground">{s.artist || "—"} · {s.bpm} BPM · {fmtTime(s.duration_s)}</div>
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <StatusBadge status={s.status} />
                {r?.status === "done" ? <PassBadge pass={evaluateReport(r.report).pass} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      {currentId ? (
        <div className="flex gap-2 p-4">
          <button type="button" className="raised h-10 flex-1 text-xs" onClick={() => setSettings(true)}>Song settings…</button>
          <button type="button" className="raised h-10 flex-1 text-xs text-destructive" onClick={() => confirm("Delete this song with its stems, placements and jobs?") && del.mutate(currentId)}>Delete this song</button>
        </div>
      ) : null}
      <form className="space-y-2 p-4" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }}>
        <Lbl>New song</Lbl>
        {field("title", "Title")}
        {field("artist", "Artist")}
        {field("stems_folder", "Stems folder on your Mac", true)}
        {field("output_folder", "Output folder on your Mac", true)}
        <button type="submit" disabled={create.isPending} className="h-11 w-full rounded-[4px] bg-primary text-sm font-semibold text-primary-foreground">Create song</button>
      </form>
      <div className="p-4">
        <button type="button" className="raised h-10 w-full text-xs" disabled={demo.isPending} onClick={() => demo.mutate()}>{demo.isPending ? "Creating…" : "Load another demo song"}</button>
      </div>
      {currentId ? <SongSettingsDialog open={settings} onOpenChange={setSettings} /> : null}
    </div>
  );
}
