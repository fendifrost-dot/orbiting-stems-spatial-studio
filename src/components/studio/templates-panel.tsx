import { OWNER_ID } from "@/lib/atmos/owner";
import { SaveTemplateDialog, ApplyTemplateDialog } from "@/components/atmos/template-dialogs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { songsQuery, templatesQuery, type TemplateRow } from "@/lib/atmos/queries";
import { applyTemplate, type TemplateRule } from "@/lib/atmos/templates";
import { canAddObjects, countUsage } from "@/lib/atmos/counters";
import type { Element, Song, Stem } from "@/lib/atmos/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";


export function TemplatesPanel() {
  const { data: templates = [] } = useQuery(templatesQuery());
  const [saveOpen, setSaveOpen] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="h-11 rounded-[4px] bg-primary text-sm font-semibold text-primary-foreground" onClick={() => setSaveOpen(true)}>Save this song as a template</button>
        <button type="button" className="raised h-11 text-sm" onClick={() => setApplyOpen(true)}>Apply a template here</button>
      </div>
      <p className="text-xs text-muted-foreground">Patterns match stem file names, case-insensitive; * is a wildcard.</p>
      <SaveTemplateDialog open={saveOpen} onOpenChange={setSaveOpen} />
      <ApplyTemplateDialog open={applyOpen} onOpenChange={setApplyOpen} />
      {templates.length === 0 ? <div className="rounded-[4px] border border-dashed border-border p-6 text-center text-muted-foreground">No templates yet.</div> : null}
      {templates.map((t) => <TemplateCard key={t.id} t={t} />)}
    </div>
  );
}

function TemplateCard({ t }: { t: TemplateRow }) {
  const qc = useQueryClient();
  const [rules, setRules] = useState<TemplateRule[]>(t.rules);
  const [songId, setSongId] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const { data: songs = [] } = useQuery(songsQuery());
  const dirty = JSON.stringify(rules) !== JSON.stringify(t.rules);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("templates").update({ rules: rules as never }).eq("id", t.id);
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["templates"] }); toast.success("Template saved"); },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("templates").delete().eq("id", t.id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["templates"] }),
    onError: (e) => toast.error(e.message),
  });
  const apply = useMutation({
    mutationFn: async () => {
      const song = songs.find((s) => s.id === songId) as Song | undefined;
      if (!song) throw new Error("Choose a song.");
      const [st, el] = await Promise.all([supabase.from("stems").select("*").eq("song_id", songId).order("sort_order"), supabase.from("elements").select("*").eq("song_id", songId)]);
      if (st.error || el.error) throw new Error((st.error ?? el.error)!.message);
      const stems = st.data as unknown as Stem[];
      const elements = el.data as unknown as Element[];
      const placed = new Set(elements.map((e) => e.stem_id));
      const r = applyTemplate(rules, stems.filter((s) => !placed.has(s.id)), { songId, userId: OWNER_ID, newId: () => crypto.randomUUID(), startOrder: elements.length });
      const check = canAddObjects(countUsage(elements, song.bed_format), r.elements.filter((e) => e.kind === "object").length);
      if (!check.ok) throw new Error(check.reason);
      if (r.elements.length) {
        const ins = await supabase.from("elements").insert(r.elements as never);
        if (ins.error) throw ins.error;
      }
      return r;
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["song", songId] });
      setResult(`${r.matched.length} placed${r.matched.length ? ` (${r.matched.join(", ")})` : ""}. ${r.unmatched.length} unmatched${r.unmatched.length ? `: ${r.unmatched.join(", ")}` : ""}.`);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section className="space-y-3 rounded-[4px] border border-border p-3">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto truncate text-sm font-semibold">{t.name}</h2>
        <Button variant="ghost" size="icon" className="size-11" aria-label={`Delete ${t.name}`} onClick={() => confirm("Delete this template?") && del.mutate()}><Trash2 className="size-4" /></Button>
      </div>
      <ul className="space-y-2">
        {rules.map((r, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
            <Input aria-label="Pattern" value={r.match} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, match: e.target.value } : x)))} className="h-11 font-mono text-base sm:text-sm" />
            <span className="shrink-0 text-xs text-muted-foreground">{r.kind === "bed" ? `bed ${r.bed_channel}` : r.stereo_width > 0 ? `pair ±${r.stereo_width.toFixed(2)}` : `obj ${r.x.toFixed(1)},${r.y.toFixed(1)},${r.z.toFixed(1)}`} · {r.gain_db.toFixed(1)} dB</span>
            <Button variant="ghost" size="icon" className="size-10" aria-label="Remove rule" onClick={() => setRules(rules.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
          </li>
        ))}
      </ul>
      {dirty ? <Button className="h-11" onClick={() => save.mutate()}>Save changes</Button> : null}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Select value={songId} onValueChange={setSongId}>
          <SelectTrigger className="h-11 w-64" aria-label="Song to apply to"><SelectValue placeholder="Apply to song…" /></SelectTrigger>
          <SelectContent>{songs.map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="secondary" className="h-11" disabled={!songId || apply.isPending} onClick={() => apply.mutate()}><Wand2 className="size-4" /> Apply</Button>
      </div>
      {result ? <p className="text-sm text-muted-foreground">{result}</p> : null}
    </section>
  );
}
