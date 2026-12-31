import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { writeEchoes } from "@/lib/atmos/echoes";
import { buildLayout, layoutToRows, parseLayout } from "@/lib/atmos/layout";
import { canAddObjects, countUsage } from "@/lib/atmos/counters";
import { monitorQuery } from "@/lib/atmos/queries";
import { PALETTE } from "@/lib/atmos/types";
import { useEditor } from "@/components/atmos/editor";

/** Returns a function that builds the full atmos-layout/2 JSON of the open song right now. */
export function useCurrentLayout() {
  const ed = useEditor();
  const { data: profiles = [] } = useQuery(monitorQuery());
  const active = profiles.find((p) => p.active) ?? null;
  return () =>
    buildLayout(ed.song, ed.elements, ed.stems, ed.keyframes, {
      spaces: ed.spaces,
      spaceKeyframes: ed.spaceKeyframes,
      sends: ed.sends,
      sections: ed.sections,
      monitor: active ? { name: active.name, kind: active.kind, layout: active.layout, output_map: active.output_map, trims: active.trims } : null,
    });
}

export function useLayoutFiles() {
  const ed = useEditor();
  const current = useCurrentLayout();
  const exportLayout = () => {
    const blob = new Blob([JSON.stringify(current(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${ed.song.title.replace(/[^\w.-]+/g, "_") || "layout"}.atmos-layout.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importLayout = async (file: File) => {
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
    ed.commit(() => ({ elements: rows.elements, keyframes: rows.keyframes, spaces: rows.spaces, spaceKeyframes: rows.spaceKeyframes, sends: rows.sends, sections: rows.sections, moves: [] }));
    if (parsed.layout.song.bpm !== ed.song.bpm) ed.updateSong({ bpm: parsed.layout.song.bpm });
    // echoes live with the song, not in the undoable scene: an import replaces them
    ed.updateSong({ master_fx: writeEchoes(ed.song.master_fx, rows.echoes) });
    toast.success(`Imported ${rows.elements.length} sounds, ${rows.spaces.length} Spaces and ${rows.echoes.length} echoes`, {
      description: rows.missingStems.length ? `No matching stem for: ${rows.missingStems.join(", ")}` : "Use Undo to go back.",
    });
  };
  return { exportLayout, importLayout };
}
