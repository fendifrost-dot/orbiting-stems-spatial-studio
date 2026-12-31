import { useMemo, useRef, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { secondsPerBar } from "@/lib/atmos/timecode";
import { PALETTE, type Keyframe, type Section } from "@/lib/atmos/types";
import { cn } from "@/lib/utils";
import { useEditor, usePlayhead } from "@/components/atmos/editor";
import { Lbl, Led } from "./controls";

const HEAD = 132;
const SECTION_NAMES = ["Intro", "Verse", "Pre", "Hook", "Verse 2", "Bridge", "Hook 2", "Outro"];

function Wave({ peaks, width, colour }: { peaks: number[] | null | undefined; width: number; colour: string }) {
  const d = useMemo(() => {
    if (!peaks?.length) return "";
    const n = Math.min(peaks.length, Math.max(50, Math.floor(width / 2)));
    const pts: string[] = [];
    for (let i = 0; i < n; i++) {
      const v = peaks[Math.floor((i / n) * peaks.length)] ?? 0;
      pts.push(`${(i / n) * 100},${50 - v * 45}`);
    }
    for (let i = n - 1; i >= 0; i--) {
      const v = peaks[Math.floor((i / n) * peaks.length)] ?? 0;
      pts.push(`${(i / n) * 100},${50 + v * 45}`);
    }
    return `M${pts.join("L")}Z`;
  }, [peaks, width]);
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true"><path d={d} fill={colour} opacity={0.28} /></svg>;
}

export function Timeline() {
  const ed = useEditor();
  const [pps, setPps] = useState(6); // pixels per second
  const [rulerMode, setRulerMode] = useState<"section" | "loop">("section");
  const width = Math.max(400, ed.duration * pps);
  const scroller = useRef<HTMLDivElement>(null);
  const spb = secondsPerBar(ed.song.bpm);
  const bars = Math.ceil(ed.duration / spb);
  const barStep = Math.max(1, Math.ceil(28 / (spb * pps)));
  const tAt = (clientX: number) => {
    const r = scroller.current!.getBoundingClientRect();
    return Math.max(0, Math.min(ed.duration, (clientX - r.left - HEAD + scroller.current!.scrollLeft) / pps));
  };
  const snap = (t: number) => Math.round(t / spb) * spb;

  // ruler drag: new section or loop region
  const [ghost, setGhost] = useState<{ a: number; b: number } | null>(null);
  const rulerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const a = snap(tAt(e.clientX));
    setGhost({ a, b: a });
  };
  const rulerMove = (e: React.PointerEvent) => ghost && setGhost({ ...ghost, b: snap(tAt(e.clientX)) });
  const rulerUp = (e: React.PointerEvent) => {
    if (!ghost) return;
    const s = Math.min(ghost.a, ghost.b);
    const en = Math.max(ghost.a, ghost.b);
    setGhost(null);
    if (en - s < spb * 0.5) return ed.setTime(tAt(e.clientX));
    if (rulerMode === "loop") return ed.setRegion({ start: s, length: en - s });
    const sec: Section = { id: crypto.randomUUID(), song_id: ed.song.id, user_id: ed.userId, name: SECTION_NAMES[ed.sections.length % SECTION_NAMES.length]!, start_s: s, end_s: Math.min(ed.duration, en), colour: PALETTE[(ed.sections.length + 3) % PALETTE.length]! };
    ed.commit((x) => ({ ...x, sections: [...(x.sections ?? []), sec] }));
  };

  const kfDrag = useRef<{ id: string; dx: number } | null>(null);

  const renameSection = (s: Section) => {
    const v = window.prompt("Section name", s.name);
    if (v && v.trim()) ed.commit((x) => ({ ...x, sections: (x.sections ?? []).map((q) => (q.id === s.id ? { ...q, name: v.trim() } : q)) }));
  };
  const sel = ed.selected[0];

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2">
        <Lbl>Ruler drag makes</Lbl>
        <Led on={rulerMode === "section"} onClick={() => setRulerMode("section")}>SECTION</Led>
        <Led on={rulerMode === "loop"} onClick={() => setRulerMode("loop")}>LOOP</Led>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Zoom out" className="raised flex size-7 items-center justify-center" onClick={() => setPps((p) => Math.max(1, p / 1.5))}><Minus className="size-3" /></button>
          <button type="button" aria-label="Zoom in" className="raised flex size-7 items-center justify-center" onClick={() => setPps((p) => Math.min(80, p * 1.5))}><Plus className="size-3" /></button>
        </div>
      </div>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto">
        <div className="relative" style={{ width: width + HEAD }}>
          {/* ruler */}
          <div className="sticky top-0 z-20 flex h-11 border-b border-border bg-panel">
            <div className="sticky left-0 z-10 flex w-[132px] shrink-0 items-end border-r border-border bg-panel px-2 pb-1"><Lbl>Bars</Lbl></div>
            <div className="relative flex-1 cursor-col-resize touch-none" data-testid="ruler" onPointerDown={rulerDown} onPointerMove={rulerMove} onPointerUp={rulerUp}>
              {Array.from({ length: Math.ceil(bars / barStep) }, (_, i) => i * barStep).map((b) => (
                <div key={b} className="absolute top-0 h-3 border-l border-border" style={{ left: b * spb * pps }}>
                  <span className="pl-0.5 font-mono text-[9px] text-muted-foreground">{b + 1}</span>
                </div>
              ))}
              {/* loop region */}
              <div className="absolute top-3 h-1.5 rounded-[1px] bg-primary/40" style={{ left: ed.region.start * pps, width: ed.region.length * pps }} title="Loop range" />
              {/* sections */}
              {ed.sections.map((s) => (
                <div key={s.id} className="group absolute bottom-0.5 flex h-5 items-center overflow-hidden rounded-[3px] px-1 text-[10px] font-semibold text-background" style={{ left: s.start_s * pps, width: (s.end_s - s.start_s) * pps, background: s.colour }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={() => renameSection(s)} onClick={() => ed.setTime(s.start_s)}>
                  <span className="truncate">{s.name}</span>
                  <button type="button" aria-label={`Delete section ${s.name}`} className="ml-auto hidden group-hover:block" onClick={(e) => { e.stopPropagation(); ed.commit((x) => ({ ...x, sections: (x.sections ?? []).filter((q) => q.id !== s.id) })); }}><Trash2 className="size-3" /></button>
                </div>
              ))}
              {ghost ? <div className="absolute inset-y-0 bg-foreground/15" style={{ left: Math.min(ghost.a, ghost.b) * pps, width: Math.abs(ghost.b - ghost.a) * pps }} /> : null}
            </div>
          </div>
          {/* lanes */}
          {ed.elements.map((el) => {
            const stem = ed.stems.find((s) => s.id === el.stem_id);
            const kfs = ed.keyframes.filter((k) => k.element_id === el.id);
            const moves = ed.moves.filter((m) => m.target_id === el.id);
            const active = ed.selected.includes(el.id);
            return (
              <div key={el.id} className={cn("flex h-12 border-b border-border", active && "bg-raised/60")}>
                <button type="button" onClick={() => ed.setSelected([el.id])} className="sticky left-0 z-10 flex w-[132px] shrink-0 items-center gap-1.5 border-r border-border bg-panel px-2 text-left">
                  <span className="h-6 w-1 rounded-full" style={{ background: el.colour }} />
                  <span className="truncate text-[11px]">{el.name}</span>
                </button>
                <div className="relative flex-1" onPointerDown={(e) => { if (e.target === e.currentTarget) ed.setTime(tAt(e.clientX)); }}>
                  <div className="pointer-events-none absolute inset-0"><Wave peaks={stem?.waveform_peaks} width={width} colour={el.colour} /></div>
                  {moves.map((m) => <div key={m.id} className="pointer-events-none absolute bottom-0.5 h-2 rounded-[2px]" style={{ left: m.start_s * pps, width: (m.end_s - m.start_s) * pps, background: el.colour, opacity: 0.8 }} />)}
                  {kfs.filter((k) => !k.move_id).map((k) => <Diamond key={k.id} k={k} pps={pps} colour={el.colour} onDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); kfDrag.current = { id: k.id, dx: 0 }; ed.setTime(k.time_s); ed.setSelected([el.id]); }} onMove={(e) => { if (kfDrag.current?.id === k.id) { const t = tAt(e.clientX); ed.live((s) => ({ ...s, keyframes: s.keyframes.map((q) => (q.id === k.id ? { ...q, time_s: t } : q)) })); ed.setTime(t); } }} onUp={() => { kfDrag.current = null; ed.endGesture(); }} onDelete={() => ed.commit((s) => ({ ...s, keyframes: s.keyframes.filter((q) => q.id !== k.id) }))} />)}
                </div>
              </div>
            );
          })}
          {ed.spaces.map((sp) => (
            <div key={sp.id} className="flex h-8 border-b border-border">
              <button type="button" onClick={() => ed.setSelected([sp.id])} className="sticky left-0 z-10 flex w-[132px] shrink-0 items-center gap-1.5 border-r border-border bg-panel px-2 text-left">
                <span className="h-4 w-1 rounded-full opacity-70" style={{ background: sp.colour }} />
                <span className="truncate text-[11px] text-muted-foreground">{sp.name}</span>
              </button>
              <div className="relative flex-1">
                {ed.moves.filter((m) => m.target_id === sp.id).map((m) => <div key={m.id} className="absolute top-2.5 h-3 rounded-[2px]" style={{ left: m.start_s * pps, width: (m.end_s - m.start_s) * pps, background: sp.colour, opacity: 0.6 }} />)}
              </div>
            </div>
          ))}
          <Playhead pps={pps} duration={ed.duration} onScrub={(clientX) => ed.setTime(tAt(clientX))} />
        </div>
        {sel && ed.keyframes.some((k) => k.element_id === sel && !k.move_id) ? <div className="label-xs sticky bottom-0 left-0 bg-panel/90 px-2 py-1">Drag a diamond to move a keyframe · double-tap to delete</div> : null}
      </div>
    </div>
  );
}

function Playhead({ pps, duration, onScrub }: { pps: number; duration: number; onScrub: (clientX: number) => void }) {
  const time = usePlayhead();
  const scrubbing = useRef(false);
  return (
    <div
      className="absolute top-0 bottom-0 z-30 w-3 -translate-x-1/2 cursor-ew-resize touch-none"
      style={{ left: HEAD + time * pps }}
      role="slider"
      aria-label="Playhead"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Number(time.toFixed(2))}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrubbing.current = true; }}
      onPointerMove={(e) => scrubbing.current && onScrub(e.clientX)}
      onPointerUp={() => (scrubbing.current = false)}
    >
      <div className="mx-auto h-full w-px bg-primary shadow-[0_0_6px_var(--primary)]" />
      <div className="absolute top-0 left-1/2 size-3 -translate-x-1/2 rotate-45 bg-primary" />
    </div>
  );
}

function Diamond({ k, pps, colour, onDown, onMove, onUp, onDelete }: { k: Keyframe; pps: number; colour: string; onDown: (e: React.PointerEvent) => void; onMove: (e: React.PointerEvent) => void; onUp: () => void; onDelete: () => void }) {
  return (
    <div
      role="button"
      aria-label={`Keyframe at ${k.time_s.toFixed(1)} s`}
      className="absolute top-1/2 z-10 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-ew-resize touch-none border border-background"
      style={{ left: k.time_s * pps, background: k.interp === "jump" ? "var(--foreground)" : colour }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={onDelete}
    />
  );
}
