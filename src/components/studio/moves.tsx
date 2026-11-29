import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { MOVE_PRESETS, presetPoint, type MovePreset } from "@/lib/atmos/moves";
import { applyMove, deleteMove } from "@/lib/atmos/ops";
import { ROOM_SPEAKERS } from "@/lib/atmos/speakers";
import type { Move } from "@/lib/atmos/types";
import type { Scene } from "@/lib/atmos/ops";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { fmtTime } from "@/components/atmos/format";
import { Knob, Lbl, Led } from "./controls";

const BARS = [1, 2, 4, 8, 16];
const presetLabel = (id: string) => MOVE_PRESETS.find((p) => p.id === id)?.label ?? id;

function usePhase(seconds = 2.4) {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = () => {
      setP((((performance.now() - t0) / 1000) % seconds) / seconds);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seconds]);
  return p;
}

function MiniMap({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="-1.25 -1.25 2.5 2.5" className={cn("aspect-square w-full", className)}>
      <rect x={-1} y={-1} width={2} height={2} fill="var(--room)" stroke="var(--border)" strokeWidth={0.02} />
      <rect x={-0.6} y={-0.6} width={1.2} height={1.2} fill="none" stroke="var(--above)" strokeOpacity={0.35} strokeWidth={0.02} strokeDasharray="0.06 0.04" />
      {ROOM_SPEAKERS.map((s) => {
        const k = s.layer === "above" ? 0.6 : 1;
        return <rect key={s.id} x={s.x * k - 0.05} y={-s.y * k - 0.05} width={0.1} height={0.1} fill="var(--raised)" stroke={s.layer === "above" ? "var(--above)" : "var(--border)"} strokeWidth={0.015} />;
      })}
      <circle r={0.07} fill="var(--muted-foreground)" />
      {children}
    </svg>
  );
}

function PresetCard({ id, label, selected, onPick, colour }: { id: MovePreset; label: string; selected: boolean; onPick: () => void; colour: string }) {
  const phase = usePhase(id === "hop" ? 4 : 2.4);
  const m = { id: "", preset: id, start_s: 0, end_s: 1, period_bars: 1, depth: 0.85, direction: 1, params: { path: [{ x: -0.8, y: 0.8 }, { x: 0.6, y: 0.2 }, { x: -0.3, y: -0.7 }, { x: 0.8, y: -0.8 }] } };
  const step = Math.floor(phase * 8);
  const pt = presetPoint(m, { x: 0, y: 0.5, z: 0, size: 0, gain_db: 0 }, id === "hop" ? 0 : phase, phase, step);
  const k = 1 - 0.4 * pt.z;
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} className={cn("raised flex flex-col items-stretch gap-1 p-1.5 text-left", selected && "ring-1 ring-primary")}>
      <MiniMap>
        <circle cx={pt.x * k} cy={-pt.y * k} r={0.09 + 0.04 * pt.z} fill={colour} />
      </MiniMap>
      <span className="text-[11px] leading-tight">{label}</span>
    </button>
  );
}

function DrawPad({ path, onChange, colour }: { path: { x: number; y: number }[]; onChange: (p: { x: number; y: number }[]) => void; colour: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const drawing = useRef(false);
  const add = (e: React.PointerEvent, reset = false) => {
    const r = ref.current!.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2.5 - 1.25));
    const y = Math.max(-1, Math.min(1, -(((e.clientY - r.top) / r.height) * 2.5 - 1.25)));
    const next = reset ? [] : path;
    const last = next[next.length - 1];
    if (!last || Math.hypot(last.x - x, last.y - y) > 0.08) onChange([...next, { x, y }].slice(-64));
  };
  return (
    <div
      ref={ref}
      className="touch-none"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; add(e, true); }}
      onPointerMove={(e) => drawing.current && add(e)}
      onPointerUp={() => (drawing.current = false)}
    >
      <MiniMap>
        {path.length > 1 ? <polyline points={path.map((p) => `${p.x},${-p.y}`).join(" ")} fill="none" stroke={colour} strokeWidth={0.04} strokeLinejoin="round" strokeLinecap="round" /> : null}
      </MiniMap>
      <Lbl className="block text-center">{path.length > 1 ? `${path.length} points · draw again to replace` : "Draw a path with your finger"}</Lbl>
    </div>
  );
}

/** "Add a move": preset cards → where → speed → done. */
function AddMoveDialog({ open, onOpenChange, target, colour, edit }: { open: boolean; onOpenChange: (v: boolean) => void; target: { type: "element" | "space"; id: string }; colour: string; edit?: Move | undefined }) {
  const ed = useEditor();
  const [preset, setPreset] = useState<MovePreset>((edit?.preset as MovePreset) ?? "circle");
  const [where, setWhere] = useState<string[]>([]); // section ids, or "region"
  const [bars, setBars] = useState(edit?.period_bars ?? 4);
  const [depth, setDepth] = useState(edit?.depth ?? 0.8);
  const [dir, setDir] = useState(edit?.direction ?? 1);
  const [path, setPath] = useState<{ x: number; y: number }[]>(edit?.params.path ?? []);
  useEffect(() => {
    if (open) setWhere(edit ? [] : ed.sections.length ? [ed.sections[0]!.id] : ["region"]);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ranges = edit && where.length === 0 ? [{ start: edit.start_s, end: edit.end_s }] : where.map((w) => (w === "region" ? { start: ed.region.start, end: ed.region.start + ed.region.length } : (() => { const s = ed.sections.find((x) => x.id === w)!; return { start: s.start_s, end: s.end_s }; })()));
  const canSave = ranges.length > 0 && (preset !== "draw" || path.length > 1);
  const save = () => {
    ed.commit((s) => {
      let next: Scene = s;
      ranges.forEach((r, i) => {
        const m: Move = { id: edit && i === 0 ? edit.id : crypto.randomUUID(), song_id: ed.song.id, user_id: ed.userId, target_type: target.type, target_id: target.id, preset, start_s: r.start, end_s: r.end, period_bars: bars, depth, direction: dir, params: preset === "draw" ? { path } : {} };
        next = applyMove(next, m, ed.song.bpm, () => crypto.randomUUID());
      });
      return next;
    });
    onOpenChange(false);
  };
  const toggleWhere = (id: string) => setWhere((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{edit ? "Edit move" : "Add a move"}</DialogTitle>
          <DialogDescription>Pick how it moves, where in the song, and how fast. The keyframes are made for you.</DialogDescription>
        </DialogHeader>
        <Lbl>1 · How it moves</Lbl>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {MOVE_PRESETS.map((p) => <PresetCard key={p.id} id={p.id} label={p.label} selected={preset === p.id} onPick={() => setPreset(p.id)} colour={colour} />)}
        </div>
        {preset === "draw" ? <div className="mx-auto w-48"><DrawPad path={path} onChange={setPath} colour={colour} /></div> : null}
        <Lbl>2 · Where</Lbl>
        <div className="flex flex-wrap gap-1.5">
          {edit ? <Led size="lg" on={where.length === 0} onClick={() => setWhere([])}>Keep {fmtTime(edit.start_s)}–{fmtTime(edit.end_s)}</Led> : null}
          {ed.sections.map((s) => <Led key={s.id} size="lg" on={where.includes(s.id)} onClick={() => toggleWhere(s.id)}>{s.name}</Led>)}
          <Led size="lg" on={where.includes("region")} onClick={() => toggleWhere("region")}>Loop range {fmtTime(ed.region.start)}–{fmtTime(ed.region.start + ed.region.length)}</Led>
        </div>
        {ed.sections.length === 0 ? <p className="text-xs text-muted-foreground">Tip: drag on the timeline ruler to make sections like Verse or Hook.</p> : null}
        <Lbl>3 · Speed</Lbl>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex gap-1">
            {BARS.map((b) => <Led key={b} size="lg" on={bars === b} onClick={() => setBars(b)}>{b} bar{b > 1 ? "s" : ""}</Led>)}
          </div>
          <Knob label="Depth" value={depth} defaultValue={0.8} onChange={setDepth} colour={colour} format={(v) => `${Math.round(v * 100)}%`} />
          <Led size="lg" on={dir < 0} onClick={() => setDir((d) => -d)}>{dir < 0 ? "Reversed" : "Forward"}</Led>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="raised h-11 px-4 text-sm" onClick={() => onOpenChange(false)}>Cancel</button>
          <button type="button" disabled={!canSave} className="h-11 rounded-[4px] bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-40" onClick={save}>Done</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MovesTab({ target, colour }: { target: { type: "element" | "space"; id: string }; colour: string }) {
  const ed = useEditor();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Move | undefined>();
  const moves = ed.moves.filter((m) => m.target_id === target.id).sort((a, b) => a.start_s - b.start_s);
  return (
    <div className="space-y-2">
      <button type="button" className="flex h-11 w-full items-center justify-center gap-2 rounded-[4px] bg-primary text-sm font-semibold text-primary-foreground" onClick={() => { setEdit(undefined); setOpen(true); }}>
        <Plus className="size-4" /> Add a move
      </button>
      {moves.length === 0 ? <p className="label-xs py-2 text-center">No moves yet</p> : null}
      {moves.map((m) => (
        <div key={m.id} className="raised flex items-center gap-2 p-2">
          <span className="h-8 w-1 rounded-full" style={{ background: colour }} />
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setEdit(m); setOpen(true); }}>
            <div className="truncate text-sm">{presetLabel(m.preset)}</div>
            <div className="font-mono text-[10px] text-muted-foreground tabular-nums">{fmtTime(m.start_s)}–{fmtTime(m.end_s)} · every {m.period_bars} bar{m.period_bars > 1 ? "s" : ""}</div>
          </button>
          <button type="button" aria-label={`Delete move ${presetLabel(m.preset)}`} className="flex size-9 items-center justify-center text-muted-foreground hover:text-destructive" onClick={() => ed.commit((s) => deleteMove(s, m.id, ed.song.bpm, () => crypto.randomUUID()))}><Trash2 className="size-4" /></button>
        </div>
      ))}
      <AddMoveDialog key={edit?.id ?? "new"} open={open} onOpenChange={setOpen} target={target} colour={colour} edit={edit} />
    </div>
  );
}
