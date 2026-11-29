import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { templatesQuery } from "@/lib/atmos/queries";
import { applyTemplate, rulesFromElements, type TemplateRule } from "@/lib/atmos/templates";
import { canAddObjects, countUsage } from "@/lib/atmos/counters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEditor } from "./editor";

export function SaveTemplateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const ed = useEditor();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [rules, setRules] = useState<TemplateRule[]>([]);
  useEffect(() => {
    if (open) {
      setRules(rulesFromElements(ed.elements, ed.stems));
      setName(`${ed.song.title} placements`);
    }
  }, [open, ed.elements, ed.stems, ed.song.title]);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("templates").insert({ name, rules: rules.filter((r) => r.match.trim()) as never, user_id: ed.userId });
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["templates"] });
      onOpenChange(false);
      toast.success("Template saved");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Save placements as a template</DialogTitle>
          <DialogDescription>Each rule matches stems whose file name contains the pattern (use * as a wildcard). Edit patterns so they fit future songs, e.g. LEAD, ADLIB, 808, KICK.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="tpl-name">Template name</Label>
          <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base sm:text-sm" />
        </div>
        {rules.length === 0 ? <p className="text-sm text-muted-foreground">This song has no placed stems yet.</p> : null}
        <ul className="space-y-2">
          {rules.map((r, i) => (
            <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <Input aria-label="Pattern" value={r.match} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, match: e.target.value } : x)))} className="h-11 font-mono text-base sm:text-sm" />
              <span className="shrink-0 text-xs text-muted-foreground">
                {r.kind === "bed" ? `bed ${r.bed_channel}` : r.stereo_width > 0 ? `pair ±${r.stereo_width.toFixed(2)}` : `object ${r.x.toFixed(1)},${r.y.toFixed(1)},${r.z.toFixed(1)}`}
              </span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button className="h-11" onClick={() => save.mutate()} disabled={!name.trim() || rules.length === 0 || save.isPending}>Save template</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ApplyTemplateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const ed = useEditor();
  const { data: templates = [] } = useQuery({ ...templatesQuery(), enabled: open });
  const [result, setResult] = useState<{ matched: string[]; unmatched: string[] } | null>(null);
  useEffect(() => {
    if (open) setResult(null);
  }, [open]);
  function apply(rules: TemplateRule[]) {
    const placed = new Set(ed.elements.map((e) => e.stem_id));
    const free = ed.stems.filter((s) => !placed.has(s.id));
    const r = applyTemplate(rules, free, { songId: ed.song.id, userId: ed.userId, newId: () => crypto.randomUUID(), startOrder: ed.elements.length });
    const check = canAddObjects(countUsage(ed.elements, ed.song.bed_format), r.elements.filter((e) => e.kind === "object").length);
    if (!check.ok) {
      toast.error("Template would go over the limit", { description: check.reason });
      return;
    }
    ed.commit((s) => ({ ...s, elements: [...s.elements, ...r.elements] }));
    setResult({ matched: r.matched, unmatched: r.unmatched });
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Apply a template</DialogTitle>
          <DialogDescription>Places stems that are not in the mix yet, matching them by file name.</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-3 text-sm">
            <p><span className="font-medium text-success">{result.matched.length} placed</span>{result.matched.length ? `: ${result.matched.join(", ")}` : ""}</p>
            <p><span className="font-medium text-primary">{result.unmatched.length} unmatched</span>{result.unmatched.length ? `: ${result.unmatched.join(", ")}` : ""}</p>
            <DialogFooter><Button className="h-11" onClick={() => onOpenChange(false)}>Done</Button></DialogFooter>
          </div>
        ) : templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No templates yet. Use “Save as template” on a song you have placed.</p>
        ) : (
          <ul className="space-y-2">
            {templates.map((t) => (
              <li key={t.id}>
                <Button variant="outline" className="h-auto min-h-12 w-full justify-between py-2" onClick={() => apply(t.rules)}>
                  <span className="truncate">{t.name}</span>
                  <span className="text-xs text-muted-foreground">{t.rules.length} rules</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
