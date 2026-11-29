import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderSearch } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { bedChannelsFor, canAddObjects, countUsage } from "@/lib/atmos/counters";
import { elementsForStem, stereoMixStart, type EntryMode } from "@/lib/atmos/factory";
import { deleteElement } from "@/lib/atmos/ops";
import { Lbl } from "./controls";
import type { BedChannel, Stem } from "@/lib/atmos/types";
import { useEditor } from "@/components/atmos/editor";
import { MiniWave } from "@/components/atmos/waveform";
import { fmtDb, fmtTime } from "@/components/atmos/format";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";


function currentMode(ed: ReturnType<typeof useEditor>, stem: Stem): string {
  const els = ed.elements.filter((e) => e.stem_id === stem.id);
  if (els.length === 0) return "none";
  const first = els[0]!;
  if (first.kind === "bed") return els.length === 2 ? "bed:L" : `bed:${first.bed_channel}`;
  return els.length === 2 ? "pair" : "mono";
}

export function StemsPanel() {
  const ed = useEditor();
  const qc = useQueryClient();
  const scan = useMutation({
    mutationFn: async () => {
      if (!ed.song.stems_folder) throw new Error("Set the stems folder in Song settings first.");
      const { error } = await supabase.from("jobs").insert({ user_id: ed.userId, song_id: ed.song.id, type: "scan_stems", params: { stems_folder: ed.song.stems_folder, sample_rate: ed.song.sample_rate } });
      if (error) throw error;
      await supabase.from("songs").update({ status: "scan_queued" }).eq("id", ed.song.id);
    },
    onSuccess: () => {
      toast.success("Scan queued", { description: "Your engine will pick it up and fill in the stems." });
      void qc.invalidateQueries({ queryKey: ["jobs", ed.song.id] });
    },
    onError: (e) => toast.error(e.message),
  });

  function setMode(stem: Stem, value: string) {
    let entry: EntryMode | null = null;
    if (value === "mono") entry = { mode: "mono" };
    else if (value === "pair") entry = { mode: "pair", width: 0.5 };
    else if (value.startsWith("bed:")) entry = { mode: "bed", channel: value.slice(4) as BedChannel };
    const others = ed.elements.filter((e) => e.stem_id !== stem.id);
    const made = entry ? elementsForStem(stem, entry, { songId: ed.song.id, userId: ed.userId, newId: () => crypto.randomUUID(), startOrder: Math.max(0, ...ed.elements.map((e) => e.sort_order + 1)) }) : [];
    const check = canAddObjects(countUsage(others, ed.song.bed_format), made.filter((e) => e.kind === "object").length);
    if (!check.ok) {
      toast.error("Over the Atmos limit", { description: check.reason });
      return;
    }
    const removed = ed.elements.filter((e) => e.stem_id === stem.id).map((e) => e.id);
    ed.commit((s) => {
      let n = s as Parameters<typeof deleteElement>[0];
      for (const id of removed) n = deleteElement(n, id);
      return { ...n, elements: [...n.elements, ...made] };
    });
  }

  function startFromStereo() {
    if (ed.elements.length && !confirm("Replace every placed sound with a fresh start from your stereo mix? You can undo this.")) return;
    const made = stereoMixStart(ed.stems, { songId: ed.song.id, userId: ed.userId, newId: () => crypto.randomUUID() });
    const check = canAddObjects(countUsage([], ed.song.bed_format), made.length);
    if (!check.ok) return void toast.error("Over the Atmos limit", { description: check.reason });
    ed.commit((s) => ({ ...s, elements: made, keyframes: [], sends: [], moves: [] }));
    toast.success(`Placed ${made.length} sounds like your stereo record`, { description: "Spread them out from here." });
  }

  const bedChans = bedChannelsFor(ed.song.bed_format);
  return (
    <div className="space-y-4 p-4">
      <button type="button" disabled={ed.stems.length === 0} onClick={startFromStereo} className="h-12 w-full rounded-[4px] bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-40">Start from my stereo mix</button>
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto min-w-0">
          <Lbl>Stems folder</Lbl>
          <div className="truncate font-mono text-sm">{ed.song.stems_folder || "Not set — open Song settings"}</div>
        </div>
        <Button variant="secondary" className="h-11" onClick={() => scan.mutate()} disabled={scan.isPending}>
          <FolderSearch className="size-5" /> Scan stems folder
        </Button>
      </div>
      {ed.stems.length === 0 ? (
        <div className="rounded-[4px] border border-dashed border-border p-6 text-center text-muted-foreground">
          No stems yet. Press “Scan stems folder” — your engine reads the folder on your Mac and reports the stems here.
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-[4px] border border-border">
          {ed.stems.map((s) => (
            <li key={s.id} className="grid gap-3 p-3  md:items-center">
              <div className="min-w-0">
                <div className="truncate font-mono text-sm">{s.file_name}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span>{s.channels === 2 ? "Stereo" : "Mono"}</span>
                  <span>{fmtTime(s.duration_s)}</span>
                  <span>peak {fmtDb(s.peak_dbfs, "dBFS")}</span>
                  <span>{fmtDb(s.lufs_i, "LUFS")}</span>
                  {!s.proxy_path ? <span className="text-primary">no preview audio</span> : null}
                </div>
              </div>
              <MiniWave peaks={s.waveform_peaks} className="h-10 w-full text-primary/70" />
              <Select value={currentMode(ed, s)} onValueChange={(v) => setMode(s, v)}>
                <SelectTrigger className="h-12 w-full" aria-label={`How ${s.file_name} enters the mix`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not in mix</SelectItem>
                  <SelectItem value="mono">Mono dot</SelectItem>
                  {s.channels === 2 ? <SelectItem value="pair">Stereo pair of dots</SelectItem> : null}
                  {s.channels === 2 && bedChans.includes("L") ? <SelectItem value="bed:L">Bed L/R</SelectItem> : null}
                  {s.channels === 1 ? bedChans.map((c) => <SelectItem key={c} value={`bed:${c}`}>Bed {c}</SelectItem>) : null}
                </SelectContent>
              </Select>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
