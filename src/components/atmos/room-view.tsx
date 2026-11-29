import { useRef } from "react";
import { BED_POSITIONS, SPEAKERS_714 } from "@/lib/atmos/speakers";
import { moveGroup, type Scene } from "@/lib/atmos/ops";
import type { Element } from "@/lib/atmos/types";
import { useEditor } from "./editor";

type Plane = "top" | "rear";

// SVG coordinates: top view (x right, y up = front); rear elevation (x right, z up).
const toSvg = (plane: Plane, x: number, a: number) => (plane === "top" ? { cx: x, cy: -a } : { cx: x, cy: 0.5 - a });

export function RoomView({ plane, mirror }: { plane: Plane; mirror: boolean }) {
  const ed = useEditor();
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; ids: string[]; start: { x: number; y: number }; base: Scene; moved: boolean } | null>(null);

  const vb = plane === "top" ? "-1.25 -1.25 2.5 2.5" : "-1.25 -0.75 2.5 1.5";

  function svgPoint(e: React.PointerEvent) {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return plane === "top" ? { x: p.x, y: -p.y } : { x: p.x, y: 0.5 - p.y };
  }

  function onDown(e: React.PointerEvent, el: Element) {
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    let ids = ed.selected;
    if (additive) ids = ids.includes(el.id) ? ids.filter((i) => i !== el.id) : [...ids, el.id];
    else if (!ids.includes(el.id)) ids = [el.id];
    ed.setSelected(ids);
    if (el.kind === "bed") return;
    (e.currentTarget as Element & SVGElement).setPointerCapture?.(e.pointerId);
    drag.current = { id: el.id, ids: ids.includes(el.id) ? ids : [el.id], start: svgPoint(e), base: { elements: ed.elements, keyframes: ed.keyframes }, moved: false };
  }

  function onMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = svgPoint(e);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 0.01) return;
    d.moved = true;
    const delta = plane === "top" ? { dx, dy } : { dz: dy };
    ed.live(() => moveGroup(d.base, d.ids, delta, d.base, { time: ed.time, mirror, newId: () => crypto.randomUUID() }));
  }

  function onUp() {
    if (drag.current?.moved) ed.endGesture();
    drag.current = null;
  }

  // Speakers (dedupe overlapping positions in the rear view).
  const spk = new Map<string, { x: number; a: number; labels: string[] }>();
  for (const s of SPEAKERS_714) {
    const a = plane === "top" ? s.y : s.z;
    const key = `${s.x}:${a}`;
    const cur = spk.get(key);
    if (cur) cur.labels.push(s.id);
    else spk.set(key, { x: s.x, a, labels: [s.id] });
  }

  const sorted = [...ed.elements].sort((a, b) => Number(ed.selected.includes(a.id)) - Number(ed.selected.includes(b.id)));

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-room">
      <div className="pointer-events-none absolute left-3 top-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {plane === "top" ? "Top · front ↑" : "Rear elevation · ceiling ↑"}
      </div>
      <svg
        ref={svgRef}
        viewBox={vb}
        className="block w-full touch-none select-none"
        style={{ aspectRatio: plane === "top" ? "1 / 1" : "5 / 3" }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerDown={() => ed.setSelected([])}
        role="application"
        aria-label={plane === "top" ? "Top view of the room" : "Rear elevation view of the room"}
      >
        {plane === "top" ? (
          <>
            <rect x={-1} y={-1} width={2} height={2} fill="none" stroke="var(--room-grid)" strokeWidth={0.012} rx={0.04} />
            <line x1={-1} y1={0} x2={1} y2={0} stroke="var(--room-grid)" strokeWidth={0.006} strokeDasharray="0.03 0.03" />
            <line x1={0} y1={-1} x2={0} y2={1} stroke="var(--room-grid)" strokeWidth={0.006} strokeDasharray="0.03 0.03" />
            <circle cx={0} cy={0} r={0.5} fill="none" stroke="var(--room-grid)" strokeWidth={0.005} />
          </>
        ) : (
          <>
            <rect x={-1} y={-0.5} width={2} height={1} fill="none" stroke="var(--room-grid)" strokeWidth={0.012} rx={0.03} />
            <line x1={-1} y1={0} x2={1} y2={0} stroke="var(--room-grid)" strokeWidth={0.006} strokeDasharray="0.03 0.03" />
            <line x1={0} y1={-0.5} x2={0} y2={0.5} stroke="var(--room-grid)" strokeWidth={0.006} strokeDasharray="0.03 0.03" />
          </>
        )}
        {[...spk.values()].map((s) => {
          const { cx, cy } = toSvg(plane, s.x, s.a);
          return (
            <g key={s.labels.join()} pointerEvents="none">
              <rect x={cx - 0.035} y={cy - 0.035} width={0.07} height={0.07} fill="var(--muted)" stroke="var(--muted-foreground)" strokeWidth={0.006} rx={0.01} />
              <text x={cx} y={cy + (cy > 0 ? 0.11 : -0.06)} textAnchor="middle" fontSize={0.055} fill="var(--muted-foreground)" fontFamily="var(--font-mono)">
                {s.labels.join("/")}
              </text>
            </g>
          );
        })}
        {/* listener */}
        {(() => {
          const { cx, cy } = toSvg(plane, 0, 0);
          return (
            <g pointerEvents="none">
              <circle cx={cx} cy={cy} r={0.06} fill="var(--secondary)" stroke="var(--foreground)" strokeWidth={0.008} />
              {plane === "top" ? <path d={`M${cx - 0.03} ${cy - 0.045} L${cx} ${cy - 0.095} L${cx + 0.03} ${cy - 0.045}`} fill="var(--foreground)" /> : null}
            </g>
          );
        })()}
        {sorted.map((el) => {
          const pose = ed.poseOf(el);
          const p = el.kind === "bed" && el.bed_channel ? BED_POSITIONS[el.bed_channel] : pose;
          const { cx, cy } = toSvg(plane, p.x, plane === "top" ? p.y : p.z);
          const sel = ed.selected.includes(el.id);
          const anySolo = ed.elements.some((e) => e.solo);
          const dim = el.mute || (anySolo && !el.solo);
          const r = 0.045 + pose.size * 0.08;
          return (
            <g key={el.id} opacity={dim ? 0.35 : 1} onPointerDown={(e) => onDown(e, el)} className={el.kind === "bed" ? "cursor-pointer" : "cursor-grab"}>
              <circle cx={cx} cy={cy} r={0.11} fill="transparent" />
              {pose.size > 0 && el.kind === "object" ? <circle cx={cx} cy={cy} r={0.05 + pose.size * 0.35} fill={el.colour} opacity={0.12} /> : null}
              {el.kind === "bed" ? (
                <circle cx={cx} cy={cy} r={0.05} fill="none" stroke={el.colour} strokeWidth={0.016} />
              ) : (
                <circle cx={cx} cy={cy} r={r} fill={el.colour} stroke={sel ? "var(--foreground)" : "var(--room)"} strokeWidth={sel ? 0.016 : 0.01} />
              )}
              {sel ? <circle cx={cx} cy={cy} r={r + 0.03} fill="none" stroke="var(--primary)" strokeWidth={0.008} /> : null}
              <text x={cx + r + 0.02} y={cy + 0.018} fontSize={0.055} fill="var(--foreground)" pointerEvents="none" style={{ paintOrder: "stroke" }} stroke="var(--room)" strokeWidth={0.02}>
                {el.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
