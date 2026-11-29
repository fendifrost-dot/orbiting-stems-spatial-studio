import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, LayoutTemplate, MoreVertical, Settings2, Trash2, Upload, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { buildLayout, layoutToRows, parseLayout } from "@/lib/atmos/layout";
import { canAddObjects, countUsage } from "@/lib/atmos/counters";
import { PALETTE, BED_FORMATS, type BedFormat } from "@/lib/atmos/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "./editor";
import { SaveTemplateDialog, ApplyTemplateDialog } from "./template-dialogs";

export function SongMenu() {
  const ed = useEditor();
  const fileRef = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState(false);
  const [saveTpl, setSaveTpl] = useState(false);
  const [applyTpl, setApplyTpl] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();

  function exportLayout() {
    const layout = buildLayout(ed.song, ed.elements, ed.stems, ed.keyframes);
    const blob = new Blob([JSON.stringify(layout, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${ed.song.title.replace(/[^\w.-]+/g, "_") || "layout"}.atmos-layout.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importLayout(file: File) {
    const parsed = parseLayout(await file.text());
    if (!parsed.ok) {
      toast.error("That layout file could not be read", { description: parsed.error });
      return;
    }
    const rows = layoutToRows(parsed.layout, { songId: ed.song.id, userId: ed.userId, stems: ed.stems, newId: () => crypto.randomUUID(), palette: PALETTE });
    const check = canAddObjects(countUsage([], ed.song.bed_format), rows.elements.filter((e) => e.kind === "object").length);
    if (!check.ok) {
      toast.error("Layout is over the limit", { description: check.reason });
      return;
    }
    ed.commit(() => ({ elements: rows.elements, keyframes: rows.keyframes }));
    toast.success(`Imported ${rows.elements.length} elements`, {
      description: rows.missingStems.length ? `No matching stem for: ${rows.missingStems.join(", ")}` : "Use Undo to go back.",
    });
  }

  const del = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("songs").delete().eq("id", ed.song.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["songs"] });
      navigate({ to: "/songs" });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11" aria-label="Song menu"><MoreVertical className="size-5" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem className="min-h-11" onSelect={() => setSettings(true)}><Settings2 className="size-4" /> Song settings</DropdownMenuItem>
          <DropdownMenuItem className="min-h-11" onSelect={exportLayout}><Download className="size-4" /> Export layout</DropdownMenuItem>
          <DropdownMenuItem className="min-h-11" onSelect={() => fileRef.current?.click()}><Upload className="size-4" /> Import layout</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-h-11" onSelect={() => setSaveTpl(true)}><LayoutTemplate className="size-4" /> Save as template</DropdownMenuItem>
          <DropdownMenuItem className="min-h-11" onSelect={() => setApplyTpl(true)}><Wand2 className="size-4" /> Apply template</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="min-h-11 text-destructive"
            onSelect={() => {
              if (confirm(`Delete “${ed.song.title}” with its stems, placements and jobs?`)) del.mutate();
            }}
          >
            <Trash2 className="size-4" /> Delete song
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importLayout(f);
          e.target.value = "";
        }}
      />
      <SongSettingsDialog open={settings} onOpenChange={setSettings} />
      <SaveTemplateDialog open={saveTpl} onOpenChange={setSaveTpl} />
      <ApplyTemplateDialog open={applyTpl} onOpenChange={setApplyTpl} />
    </>
  );
}

function SongSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const ed = useEditor();
  const qc = useQueryClient();
  const s = ed.song;
  const [f, setF] = useState({ title: s.title, artist: s.artist, stems_folder: s.stems_folder, output_folder: s.output_folder, stereo_reference_path: s.stereo_reference_path ?? "", sample_rate: String(s.sample_rate), bed_format: s.bed_format as BedFormat });
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("songs")
        .update({ title: f.title, artist: f.artist, stems_folder: f.stems_folder, output_folder: f.output_folder, stereo_reference_path: f.stereo_reference_path || null, sample_rate: Number(f.sample_rate), bed_format: f.bed_format })
        .eq("id", s.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["song", s.id] }), qc.invalidateQueries({ queryKey: ["songs"] })]);
      onOpenChange(false);
      toast.success("Song settings saved");
    },
    onError: (e) => toast.error(e.message),
  });
  const text = (k: "title" | "artist" | "stems_folder" | "output_folder" | "stereo_reference_path", label: string, mono = false) => (
    <div className="space-y-1.5">
      <Label htmlFor={`ss-${k}`}>{label}</Label>
      <Input id={`ss-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={mono ? "h-11 font-mono text-base sm:text-sm" : "h-11 text-base sm:text-sm"} />
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Song settings</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
          {text("title", "Title")}
          {text("artist", "Artist")}
          {text("stems_folder", "Stems folder", true)}
          {text("output_folder", "Output folder", true)}
          {text("stereo_reference_path", "Stereo reference file (optional)", true)}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Sample rate</Label>
              <Select value={f.sample_rate} onValueChange={(v) => setF({ ...f, sample_rate: v })}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="48000">48 kHz</SelectItem>
                  <SelectItem value="96000">96 kHz</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Bed format</Label>
              <Select value={f.bed_format} onValueChange={(v) => setF({ ...f, bed_format: v as BedFormat })}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>{BED_FORMATS.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button type="submit" className="h-11" disabled={save.isPending}>Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
