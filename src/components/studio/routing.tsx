import { useRef } from "react";
import { setSpeaker, toggleSpeaker, type Levels } from "@/lib/atmos/footprint";
import { updateElement, updateSpace } from "@/lib/atmos/ops";
import { SPEAKERS, type SpeakerId } from "@/lib/atmos/speakers";
import type { Element, Space } from "@/lib/atmos/types";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useEditor } from "@/components/atmos/editor";
import { HFader, Lbl } from "./controls";
import { elementFootprint } from "./feeds";
import { useUi } from "./ui-state";

/** Change how much one sound or Space feeds one speaker, from the grid or the speaker sheet. */
function useFeedEditor() {
  const ed = useEditor();
  return (target: Element | Space, id: SpeakerId, v: number | "toggle", liveMode: boolean) => {
    const isEl = "stem_id" in target;
    const apply = liveMode ? ed.live : ed.commit;
    if (isEl) {
      const el = target as Element;
      if (id === "SUB") return apply((s) => updateElement(s, el.id, { sub_send: v === "toggle" ? (el.sub_send > 0 ? 0 : 0.5) : v }));
      if (el.kind === "bed") return;
      // a dot becomes a footprint when its speakers are edited directly
      const base = (el.mode === "speakers" ? ed.levelsOf(el) : elementFootprint(el, ed.poseOf(el), {})) as Levels;
      const { SUB: _s, ...rest } = base;
      void _s;
      const next = v === "toggle" ? toggleSpeaker(rest, id) : setSpeaker(rest, id, v);
      return apply((s) => updateElement(s, el.id, { mode: "speakers", speaker_levels: next as Record<string, number> }));
    }
    const sp = target as Space;
    const lv = ed.spaceLevelsOf(sp) as Levels;
    apply((s) => updateSpace(s, sp.id, { speaker_levels: (v === "toggle" ? toggleSpeaker(lv, id) : setSpeaker(lv, id, v)) as Record<string, number> }));
  };
}

function Cell({ v, colour, onToggle, onDrag, onEnd, label }: { v: number; colour: string; onToggle: () => void; onDrag: (v: number) => void; onEnd: () => void; label: string }) {
  const start = useRef<{ y: number; v: number; moved: boolean } | null>(null);
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={v > 0}
      className="relative size-9 touch-none border-r border-b border-border"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { y: e.clientY, v, moved: false }; }}
      onPointerMove={(e) => {
        const st = start.current;
        if (!st || Math.abs(e.clientY - st.y) < 4) return;
        st.moved = true;
        onDrag(Math.min(1, Math.max(0, st.v + (st.y - e.clientY) / 80)));
      }}
      onPointerUp={() => { const st = start.current; start.current = null; if (st?.moved) onEnd(); else onToggle(); }}
    >
      {v > 0 ? <span className="absolute inset-1 rounded-[2px]" style={{ background: colour, opacity: 0.25 + 0.75 * v }} /> : null}
    </button>
  );
}

export function RoutingGrid() {
  const ed = useEditor();
  const edit = useFeedEditor();
  const rows: { t: Element | Space; colour: string; name: string; levels: Record<string, number> }[] = [
    ...ed.elements.map((el) => ({ t: el, colour: el.colour, name: el.name, levels: elementFootprint(el, ed.poseOf(el), ed.levelsOf(el)) as Record<string, number> })),
    ...ed.spaces.map((sp) => ({ t: sp, colour: sp.colour, name: sp.name, levels: ed.spaceLevelsOf(sp) })),
  ];
  return (
    <div className="space-y-2 p-4">
      <p className="text-xs text-muted-foreground">Tap a cell to turn a feed on or off, drag up or down for the amount. Editing a dot here turns it into a speaker footprint.</p>
      <div className="overflow-auto rounded-[4px] border border-border">
        <table className="border-collapse">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-32 border-r border-b border-border bg-panel" />
              {SPEAKERS.map((s) => <th key={s.id} className={`size-9 border-r border-b border-border font-mono text-[9px] font-normal ${s.layer === "above" ? "text-above" : "text-muted-foreground"}`}>{s.id}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.t.id}>
                <th className="sticky left-0 z-10 border-r border-b border-border bg-panel px-2 text-left text-[11px] font-normal">
                  <span className="mr-1.5 inline-block h-3 w-1 rounded-full align-middle" style={{ background: r.colour }} />{r.name}
                </th>
                {SPEAKERS.map((s) => <td key={s.id} className="p-0"><Cell label={`${r.name} to ${s.id}`} v={r.levels[s.id] ?? 0} colour={r.colour} onToggle={() => edit(r.t, s.id, "toggle", false)} onDrag={(v) => edit(r.t, s.id, v, true)} onEnd={() => ed.endGesture()} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Sheet listing every sound and Space feeding one speaker, with an amount for each. */
export function SpeakerSheet() {
  const ed = useEditor();
  const ui = useUi();
  const edit = useFeedEditor();
  const id = ui.sheetSpeaker;
  const feeding = id
    ? [
        ...ed.elements.map((el) => ({ t: el as Element | Space, colour: el.colour, name: el.name, v: (elementFootprint(el, ed.poseOf(el), ed.levelsOf(el)) as Record<string, number>)[id] ?? 0, point: el.mode === "point" && el.kind === "object" })),
        ...ed.spaces.map((sp) => ({ t: sp as Element | Space, colour: sp.colour, name: sp.name, v: ed.spaceLevelsOf(sp)[id] ?? 0, point: false })),
      ].filter((f) => f.v > 0.001)
    : [];
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && ui.setSheetSpeaker(null)}>
      <SheetContent side="right" className="w-full border-border bg-panel sm:max-w-sm">
        <SheetHeader>
          <SheetTitle className="font-mono">Speaker {id}</SheetTitle>
          <SheetDescription>{feeding.length ? "Everything feeding this speaker." : "Nothing feeds this speaker yet."}</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4">
          {feeding.map((f) => (
            <div key={f.t.id} className="space-y-1">
              <div className="flex items-center gap-2 text-sm">
                <span className="h-4 w-1 rounded-full" style={{ background: f.colour }} />
                <button type="button" className="truncate text-left" onClick={() => { ed.setSelected([f.t.id]); ui.setSheetSpeaker(null); }}>{f.name}</button>
                {f.point ? <Lbl className="ml-auto">approximate</Lbl> : null}
              </div>
              <HFader label={`${f.name} amount`} min={0} max={1} value={f.v} colour={f.colour} onChange={(v) => edit(f.t, id!, v, true)} onCommit={() => ed.endGesture()} />
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

