import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { Diamond, Minus, Plus, Trash2 } from "lucide-react";
import { combinePeaks } from "@/lib/atmos/waveform";
import { clampPose, type Element, type Keyframe } from "@/lib/atmos/types";
import { useEditor } from "@/components/atmos/editor";
import { RoomView } from "@/components/atmos/room-view";
import { fmtTime } from "@/components/atmos/format";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export const Route = createFileRoute("/_authenticated/songs/$songId/timeline")({
  component: TimelinePage,
});

const LANE_H = 64;

function TimelinePage() {
  const ed = useEditor();
  const [pps, setPps] = useState(8); // pixels per second
  const [selKey, setSelKey] = useState<string | null>(null);
  const width = Math.max(320, ed.duration * pps);
  const el = ed.elements.find((e) => e.id === ed.selected[0]) ?? null;
  const keys = useMemo(() => (el ? ed.keyframes.filter((k) => k.element_id === el.id).sort((a, b) => a.time_s - b.time_s) : []), [el, ed.keyframes]);
  const selected = keys.find((k) => k.id === selKey) ?? null;
  const env = useMemo(() => combinePeaks(ed.stems.map((s) => ({ peaks: s.waveform_peaks, duration: s.duration_s })), ed.duration, Math.min(4000, Math.ceil(width / 2))), [ed.stems, ed.duration, width]);
  const contentRef = useRef<HTMLDivElement>(null);
  const timeAt = (clientX: number) => {
    const r = contentRef.current!.getBoundingClientRect();
    return Math.min(ed.duration, Math.max(0, (clientX - r.left) / pps));
  };

  function addKey() {
    if (!el) return;
    const pose = ed.poseOf(el, ed.time);
    const existing = keys.find((k) => Math.abs(k.time_s - ed.time) < 0.05);
    if (existing) {
      setSelKey(existing.id);
      return;
    }
    const k: Keyframe = { id: crypto.randomUUID(), element_id: el.id, user_id: ed.userId, time_s: ed.time, interp: "linear", ...pose };
    ed.commit((s) => ({ ...s, keyframes: [...s.keyframes, k] }));
    setSelKey(k.id);
  }

  function delKey() {
    if (!selected) return;
    ed.commit((s) => ({ ...s, keyframes: s.keyframes.filter((k) => k.id !== selected.id) }));
    setSelKey(null);
  }

  // Drag helpers
  const dragKey = useRef<{ id: string; lane: "pos" | "size" | "gain"; top: number } | null>(null);
  function keyDown(e: React.PointerEvent, k: Keyframe, lane: "pos" | "size" | "gain") {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelKey(k.id);
    ed.setTime(k.time_s);
    const laneEl = (e.currentTarget as HTMLElement).closest("[data-lane]") as HTMLElement;
    dragKey.current = { id: k.id, lane, top: laneEl.getBoundingClientRect().top };
  }
  function keyMove(e: React.PointerEvent) {
    const d = dragKey.current;
    if (!d) return;
    const t = timeAt(e.clientX);
    const frac = 1 - Math.min(1, Math.max(0, (e.clientY - d.top) / LANE_H));
    ed.live((s) => ({
      ...s,
      keyframes: s.keyframes.map((k) => {
        if (k.id !== d.id) return k;
        const next = { ...k, time_s: t };
        if (d.lane === "size") next.size = frac;
        if (d.lane === "gain") next.gain_db = -60 + frac * 72;
        return clampPose(next);
      }),
    }));
    ed.setTime(t);
  }
  function keyUp() {
    if (dragKey.current) ed.endGesture();
    dragKey.current = null;
  }

  // Playhead + region drags
  const scrub = useRef<null | "playhead" | "region" | "regionEnd">(null);
  const regionGrab = useRef(0);
  function rulerDown(e: React.PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrub.current = "playhead";
    ed.setTime(timeAt(e.clientX));
  }
  function regionDown(e: React.PointerEvent, mode: "region" | "regionEnd") {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrub.current = mode;
    regionGrab.current = timeAt(e.clientX) - ed.region.start;
  }
  function scrubMove(e: React.PointerEvent) {
    const t = timeAt(e.clientX);
    if (scrub.current === "playhead") ed.setTime(t);
    else if (scrub.current === "region") ed.setRegion({ start: t - regionGrab.current, length: ed.region.length });
    else if (scrub.current === "regionEnd") ed.setRegion({ start: ed.region.start, length: t - ed.region.start });
  }

  const x = (t: number) => t * pps;
  const lanePath = (vals: { t: number; v: number }[]) => (vals.length ? vals.map((p, i) => `${i ? "L" : "M"}${x(p.t)} ${(1 - p.v) * LANE_H}`).join("") : "");
  const samples = useMemo(() => {
    if (!el || keys.length === 0) return null;
    const n = Math.min(600, Math.ceil(width / 3));
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = (i / n) * ed.duration;
      return { t, p: ed.poseOf(el, t) };
    });
  }, [el, keys, width, ed]);

  const lanes: { id: "pos" | "size" | "gain"; label: string }[] = [
    { id: "pos", label: "Position" },
    { id: "size", label: "Size" },
    { id: "gain", label: "Gain" },
  ];

  return (
    <main className="mx-auto grid w-full max-w-7xl gap-4 px-3 py-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={el?.id ?? ""} onValueChange={(v) => { ed.setSelected([v]); setSelKey(null); }}>
            <SelectTrigger className="h-11 w-56" aria-label="Element"><SelectValue placeholder="Choose an element" /></SelectTrigger>
            <SelectContent>
              {ed.elements.filter((e) => e.kind === "object").map((e: Element) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button className="h-11" onClick={addKey} disabled={!el}><Diamond className="size-4" /> Key at {fmtTime(ed.time)}</Button>
          <Button variant="outline" className="h-11" onClick={delKey} disabled={!selected}><Trash2 className="size-4" /> Delete key</Button>
          {selected ? (
            <ToggleGroup type="single" value={selected.interp} onValueChange={(v) => v && ed.commit((s) => ({ ...s, keyframes: s.keyframes.map((k) => (k.id === selected.id ? { ...k, interp: v as Keyframe["interp"] } : k)) }))}>
              <ToggleGroupItem value="linear" className="h-11 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Linear</ToggleGroupItem>
              <ToggleGroupItem value="jump" className="h-11 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Jump</ToggleGroupItem>
            </ToggleGroup>
          ) : null}
          <div className="ml-auto flex gap-1">
            <Button variant="ghost" size="icon" className="size-11" aria-label="Zoom out" onClick={() => setPps(Math.max(1, pps / 1.5))}><Minus className="size-4" /></Button>
            <Button variant="ghost" size="icon" className="size-11" aria-label="Zoom in" onClick={() => setPps(Math.min(200, pps * 1.5))}><Plus className="size-4" /></Button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-border bg-room">
          <div ref={contentRef} className="relative touch-pan-y select-none" style={{ width }} onPointerMove={(e) => { scrubMove(e); keyMove(e); }} onPointerUp={() => { scrub.current = null; keyUp(); }} onPointerCancel={() => { scrub.current = null; keyUp(); }}>
            {/* ruler + waveform */}
            <div className="relative h-24 cursor-text border-b border-border" onPointerDown={rulerDown} aria-label="Song waveform, tap to move the playhead">
              <svg width={width} height={96} className="absolute inset-0" aria-hidden="true">
                {env.map((v, i) => {
                  const w = width / env.length;
                  return <rect key={i} x={i * w} y={48 - v * 40} width={Math.max(1, w - 0.5)} height={Math.max(1, v * 80)} fill="var(--muted-foreground)" opacity={0.55} />;
                })}
                {Array.from({ length: Math.floor(ed.duration / 10) + 1 }, (_, i) => (
                  <g key={i}>
                    <line x1={x(i * 10)} x2={x(i * 10)} y1={0} y2={8} stroke="var(--muted-foreground)" />
                    {pps * 10 > 40 ? <text x={x(i * 10) + 3} y={10} fontSize={10} fill="var(--muted-foreground)" fontFamily="var(--font-mono)">{fmtTime(i * 10)}</text> : null}
                  </g>
                ))}
              </svg>
              <div
                className="absolute bottom-0 top-3 cursor-grab rounded-md border border-primary/70 bg-primary/15"
                style={{ left: x(ed.region.start), width: x(ed.region.length) }}
                onPointerDown={(e) => regionDown(e, "region")}
                aria-label="Preview region, drag to move"
              >
                <span className="absolute left-1 top-0.5 font-mono text-[10px] text-primary">preview {Math.round(ed.region.length)}s</span>
                <div className="absolute -right-2 top-0 h-full w-5 cursor-ew-resize" onPointerDown={(e) => regionDown(e, "regionEnd")} aria-label="Resize preview region">
                  <div className="mx-auto h-full w-1 rounded bg-primary" />
                </div>
              </div>
            </div>
            {/* lanes */}
            {lanes.map((lane) => (
              <div key={lane.id} data-lane={lane.id} className="relative border-b border-border/60" style={{ height: LANE_H }}>
                <span className="pointer-events-none sticky left-2 top-1 z-10 inline-block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{lane.label}</span>
                {samples ? (
                  <svg width={width} height={LANE_H} className="pointer-events-none absolute inset-0" aria-hidden="true">
                    {lane.id === "pos" ? (
                      <>
                        <path d={lanePath(samples.map((s) => ({ t: s.t, v: (s.p.x + 1) / 2 })))} stroke="var(--chart-2)" fill="none" strokeWidth={1.5} />
                        <path d={lanePath(samples.map((s) => ({ t: s.t, v: (s.p.y + 1) / 2 })))} stroke="var(--chart-3)" fill="none" strokeWidth={1.5} />
                        <path d={lanePath(samples.map((s) => ({ t: s.t, v: s.p.z })))} stroke="var(--chart-4)" fill="none" strokeWidth={1.5} />
                      </>
                    ) : lane.id === "size" ? (
                      <path d={lanePath(samples.map((s) => ({ t: s.t, v: s.p.size })))} stroke="var(--primary)" fill="none" strokeWidth={1.5} />
                    ) : (
                      <path d={lanePath(samples.map((s) => ({ t: s.t, v: (s.p.gain_db + 60) / 72 })))} stroke="var(--primary)" fill="none" strokeWidth={1.5} />
                    )}
                  </svg>
                ) : null}
                {keys.map((k) => {
                  const v = lane.id === "size" ? k.size : lane.id === "gain" ? (k.gain_db + 60) / 72 : 0.5;
                  return (
                    <button
                      key={k.id}
                      type="button"
                      aria-label={`Keyframe at ${fmtTime(k.time_s)}`}
                      className="absolute flex size-8 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center"
                      style={{ left: x(k.time_s), top: (1 - v) * LANE_H }}
                      onPointerDown={(e) => keyDown(e, k, lane.id)}
                    >
                      <span className={`block size-3.5 rotate-45 border ${k.id === selKey ? "border-foreground bg-primary" : "border-primary bg-room"} ${k.interp === "jump" ? "rounded-none" : "rounded-[2px]"}`} />
                    </button>
                  );
                })}
              </div>
            ))}
            {/* playhead */}
            <div className="pointer-events-none absolute inset-y-0 w-px bg-primary" style={{ left: x(ed.time) }} />
          </div>
        </div>
        {!el ? <p className="text-sm text-muted-foreground">Choose an object to see and edit its keyframe lanes. Position lane colours: x blue, y pink, z green.</p> : keys.length === 0 ? <p className="text-sm text-muted-foreground">No keyframes yet — move the playhead and press “Key”. Without keyframes the element stays at its room position.</p> : null}
        {selected ? (
          <p className="font-mono text-xs text-muted-foreground">
            Key {fmtTime(selected.time_s)} · x {selected.x.toFixed(2)} y {selected.y.toFixed(2)} z {selected.z.toFixed(2)} · size {selected.size.toFixed(2)} · {selected.gain_db.toFixed(1)} dB · {selected.interp}
          </p>
        ) : null}
      </div>
      <aside className="space-y-2">
        <RoomView plane="top" mirror />
        <p className="text-xs text-muted-foreground">The room at the playhead. Dragging an automated dot sets a keyframe at the playhead.</p>
      </aside>
    </main>
  );
}
