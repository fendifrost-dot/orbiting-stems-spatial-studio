import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { BED_FORMATS, type BedFormat } from "@/lib/atmos/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "./editor";

export function SongSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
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
