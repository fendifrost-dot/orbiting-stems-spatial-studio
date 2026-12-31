import { useMemo, useRef, useState } from "react";
import { Box, Info, Layers } from "lucide-react";
import { editPose, moveGroup, updateElement, updateSpace } from "@/lib/atmos/ops";
import { CHIPS, chipPatch } from "@/lib/atmos/placement";
import { setSpeaker, toggleSpeaker, type Levels } from "@/lib/atmos/footprint";
import { ROOM_SPEAKERS, SPEAKER, type Speaker, type SpeakerId } from "@/lib/atmos/speakers";
import type { Element, Space } from "@/lib/atmos/types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useEditor, usePlayhead } from "@/components/atmos/editor";
import { usePlayback } from "./playback";
import { computeFeeds } from "./feeds";
import { useUi } from "./ui-state";

const ABOVE = 0.6; // the above ring is drawn smaller
export const ringScale = (z: number) => 1 - (1 - ABOVE) * Math.min(1, Math.max(0, z));
/** Room -> drawing coords for the top view (front is up). */
export const topXY = (x: number, y: number, z: number) => ({ X: x * ringScale(z), Y: -y * ringScale(z) });
const SUB_POS = { X: 0.42, Y: -1.22 };
const spXY = (s: Speaker) => (s.layer === "sub" ? SUB_POS : topXY(s.x, s.y, s.z));
const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function svgPoint(svg: SVGSVGElement, e: { clientX: number; clientY: number }) {
  const p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  const m = svg.getScreenCTM();
  return m ? p.matrixTransform(m.inverse()) : { x: 0, y: 0 };
}

export function Stage({ compact = false }: { compact?: boolean }) {
  const ed = useEditor();
  const time = usePlayhead();
  const pb = usePlayback();
  const glow = pb.playing ? undefined : "url(#soft)";
  const beam = pb.playing ? undefined : "url(#glow)";
  const ui = useUi();
  const svgRef = useRef<SVGSVGElement>(null);
  const sel = ed.selected.length === 1 ? ed.selected[0]! : null;
  const selEl = sel ? ed.elements.find((e) => e.id === sel) : undefined;
  const selSpace = sel ? ed.spaces.find((s) => s.id === sel) : undefined;
  const footprintTarget: { levels: Levels; set: (l: Levels, liveMode: boolean) => void } | null = selEl && selEl.kind === "object" && selEl.mode === "speakers"
    ? { levels: ed.levelsOf(selEl) as Levels, set: (l, lv) => (lv ? ed.live : ed.commit)((s) => updateElement(s, selEl.id, { speaker_levels: l as Record<string, number> })) }
    : selSpace
      ? { levels: ed.spaceLevelsOf(selSpace) as Levels, set: (l, lv) => (lv ? ed.live : ed.commit)((s) => updateSpace(s, selSpace.id, { speaker_levels: l as Record<string, number> })) }
      : null;

  const feeds = computeFeeds({ elements: ed.elements, spaces: ed.spaces, sends: ed.sends, poseOf: (e) => ed.poseOf(e), levelsOf: (e) => ed.levelsOf(e), spaceLevelsOf: (s) => ed.spaceLevelsOf(s), levelOf: pb.levelOf, only: sel });

  // --- dragging dots, stretch handles and footprint amounts
  const drag = useRef<{ kind: "move" | "size" | "level"; id: string; start: { x: number; y: number }; startScene: typeof ed; ids: string[]; speaker?: SpeakerId | undefined; startLevel?: number | undefined; moved: boolean } | null>(null);
  const onDotDown = (e: React.PointerEvent, el: Element, kind: "move" | "size") => {
    e.stopPropagation();
    if (!svgRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ids = ed.selected.includes(el.id) && ed.selected.length > 1 ? ed.selected : [el.id];
    if (!ed.selected.includes(el.id) || ed.selected.length === 1) ed.setSelected([el.id]);
    const p = svgPoint(svgRef.current, e);
    drag.current = { kind, id: el.id, start: { x: p.x, y: p.y }, startScene: ed, ids, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !svgRef.current || ui.tilt) return;
    const p = svgPoint(svgRef.current, e);
    d.moved = true;
    const opts = { time: ed.time, mirror: true, newId: () => crypto.randomUUID() };
    if (d.kind === "level" && d.speaker && footprintTarget) {
      const v = c((d.startLevel ?? 0) + (d.start.y - p.y) * 1.2, 0, 1);
      footprintTarget.set(setSpeaker(footprintTarget.levels, d.speaker, Math.max(0.02, v)), true);
      return;
    }
    const el = ed.elements.find((x) => x.id === d.id);
    if (!el) return;
    const pose = ed.poseOf(el);
    if (d.kind === "size") {
      const o = topXY(pose.x, pose.y, pose.z);
      const r = Math.hypot(p.x - o.X, p.y - o.Y);
      ed.live((s) => editPose(s, el.id, { size: c((r - 0.07) / 0.55, 0, 1) }, opts));
      return;
    }
    const sc = ringScale(pose.z);
    if (d.ids.length > 1) {
      ed.live((s) => moveGroup(s, d.ids, { dx: (p.x - d.start.x) / sc, dy: -(p.y - d.start.y) / sc }, d.startScene, opts));
    } else {
      ed.live((s) => editPose(s, el.id, { x: c(p.x / sc, -1, 1), y: c(-p.y / sc, -1, 1) }, opts));
    }
  };
  const onUp = () => {
    if (drag.current) ed.endGesture();
    drag.current = null;
  };

  const onSpeakerDown = (e: React.PointerEvent, s: Speaker) => {
    e.stopPropagation();
    if (!svgRef.current) return;
    if (footprintTarget && (footprintTarget.levels[s.id] ?? 0) > 0 && !ui.tilt) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = svgPoint(svgRef.current, e);
      drag.current = { kind: "level", id: s.id, start: { x: p.x, y: p.y }, startScene: ed, ids: [], speaker: s.id, startLevel: footprintTarget.levels[s.id], moved: false };
    }
  };
  const onSpeakerClick = (s: Speaker) => {
    const d = drag.current;
    if (d?.kind === "level" && d.moved) return;
    if (footprintTarget) footprintTarget.set(toggleSpeaker(footprintTarget.levels, s.id), false);
    else ui.setSheetSpeaker(s.id);
  };

  const dimmed = (id: string) => !!sel && sel !== id;
  const objects = ed.elements.filter((e) => e.kind === "object" && e.mode === "point");
  const beams = ed.elements.filter((e) => e.kind === "object" && e.mode === "speakers");

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-room">
      <div className="relative min-h-0 flex-1 [perspective:1400px]">
        <svg
          ref={svgRef}
          viewBox="-1.5 -1.45 3 2.9"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Speaker map"
          className="absolute inset-0 h-full w-full touch-none select-none transition-transform duration-500"
          style={{ transform: ui.tilt ? "rotateX(48deg) scale(0.92) translateY(6%)" : undefined, transformOrigin: "50% 60%" }}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onClick={() => ed.setSelected([])}
        >
          <defs>
            <radialGradient id="halo">
              <stop offset="0%" stopColor="white" stopOpacity="1" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="floor" cx="50%" cy="55%" r="65%">
              <stop offset="0%" stopColor="oklch(0.19 0.01 265)" />
              <stop offset="100%" stopColor="oklch(0.11 0.006 265)" />
            </radialGradient>
            <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="0.09" />
            </filter>
            <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation="0.03" />
            </filter>
          </defs>
          {/* floor with a faint perspective grid */}
          <rect x={-1.12} y={-1.12} width={2.24} height={2.24} rx={0.04} fill="url(#floor)" stroke="var(--border)" strokeWidth={0.006} />
          {Array.from({ length: 11 }, (_, i) => -1 + i * 0.2).map((v) => (
            <g key={v} stroke="var(--room-grid)" strokeWidth={0.003} opacity={0.6}>
              <line x1={v} y1={-1.1} x2={v * 0.85} y2={1.1} />
              <line x1={-1.1} y1={v} x2={1.1} y2={v} opacity={0.3 + 0.35 * ((v + 1) / 2)} />
            </g>
          ))}
          {/* above ring */}
          <rect x={-ABOVE} y={-ABOVE} width={ABOVE * 2} height={ABOVE * 2} rx={0.03} fill="none" stroke="var(--above)" strokeOpacity={0.35} strokeWidth={0.006} strokeDasharray="0.03 0.02" />
          <text x={-ABOVE + 0.02} y={-ABOVE + 0.06} fontSize={0.045} fill="var(--above)" opacity={0.6} className="font-mono">ABOVE</text>
          <text x={-1.08} y={1.1} fontSize={0.045} fill="var(--muted-foreground)" className="font-mono">EAR LEVEL</text>
          <text x={0} y={-1.32} fontSize={0.05} fill="var(--muted-foreground)" textAnchor="middle" className="font-mono">FRONT</text>

          {/* spaces as soft clouds */}
          {ed.spaces.map((sp) => <SpaceCloud key={sp.id} sp={sp} levels={ed.spaceLevelsOf(sp)} dim={dimmed(sp.id)} selected={sel === sp.id} glow={glow} onSelect={() => ed.setSelected([sp.id])} />)}

          {/* footprint beams */}
          {beams.map((el) => {
            const lv = ed.levelsOf(el);
            const live = pb.levelOf(el);
            return (
              <g key={el.id} opacity={dimmed(el.id) ? 0.12 : 1}>
                {Object.entries(lv).map(([id, v]) => {
                  const s = SPEAKER[id as SpeakerId];
                  if (!s || s.layer === "sub") return null;
                  const p = spXY(s);
                  return <line key={id} x1={0} y1={0} x2={p.X} y2={p.Y} stroke={el.colour} strokeWidth={0.02 + 0.05 * v} strokeOpacity={0.1 + 0.5 * v * (0.4 + live)} strokeLinecap="round" filter={beam} />;
                })}
              </g>
            );
          })}

          {/* speakers */}
          {[...ROOM_SPEAKERS, SPEAKER.SUB].map((s) => {
            const f = feeds[s.id];
            const p = spXY(s);
            const fp = footprintTarget?.levels[s.id] ?? 0;
            const count = f.sources.length;
            const above = s.layer === "above";
            const angle = (Math.atan2(p.X, -p.Y) * 180) / Math.PI;
            return (
              <g key={s.id} data-testid={`speaker-${s.id}`} role="button" aria-label={`Speaker ${s.id}`} className="cursor-pointer" onPointerDown={(e) => onSpeakerDown(e, s)} onClick={(e) => { e.stopPropagation(); onSpeakerClick(s); }}>
                <circle cx={p.X} cy={p.Y} r={0.1 + 0.16 * Math.min(1, f.energy)} fill="url(#halo)" style={{ fill: f.colour }} opacity={Math.min(0.85, f.energy * 0.9)} filter={glow} />
                <circle cx={p.X} cy={p.Y} r={0.11} fill="transparent" />
                {s.layer === "sub" ? (
                  <rect x={p.X - 0.08} y={p.Y - 0.05} width={0.16} height={0.1} rx={0.012} fill="var(--raised)" stroke={fp > 0 ? "var(--primary)" : "var(--border)"} strokeWidth={0.008} />
                ) : (
                  <g transform={`rotate(${angle} ${p.X} ${p.Y})`}>
                    <rect x={p.X - (above ? 0.04 : 0.05)} y={p.Y - (above ? 0.035 : 0.045)} width={above ? 0.08 : 0.1} height={above ? 0.07 : 0.09} rx={0.01} fill={above ? "oklch(0.24 0.03 225)" : "var(--raised)"} stroke={fp > 0 ? "var(--primary)" : above ? "var(--above)" : "var(--border)"} strokeOpacity={fp > 0 ? 1 : above ? 0.5 : 1} strokeWidth={fp > 0 ? 0.012 : 0.006} />
                    <circle cx={p.X} cy={p.Y + 0.008} r={above ? 0.018 : 0.024} fill="var(--background)" stroke="white" strokeOpacity={0.1} strokeWidth={0.004} />
                  </g>
                )}
                {fp > 0 ? <rect x={p.X - 0.055} y={p.Y + 0.065} width={0.11 * fp} height={0.012} fill="var(--primary)" /> : null}
                <text x={p.X} y={p.Y + (s.layer === "sub" ? 0.012 : -0.065)} fontSize={0.038} textAnchor="middle" fill={above ? "var(--above)" : "var(--muted-foreground)"} className="pointer-events-none font-mono">{s.id}</text>
                {count > 0 ? (
                  <g className="pointer-events-none">
                    <circle cx={p.X + 0.06} cy={p.Y - 0.05} r={0.026} fill="var(--background)" stroke={f.colour} strokeWidth={0.005} />
                    <text x={p.X + 0.06} y={p.Y - 0.039} fontSize={0.03} textAnchor="middle" fill="var(--foreground)" className="font-mono">{count}</text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {/* listener head, nose points to the front */}
          <g className="pointer-events-none">
            <circle cx={0} cy={0} r={0.07} fill="var(--raised)" stroke="var(--muted-foreground)" strokeWidth={0.006} />
            <path d="M -0.022 -0.065 L 0 -0.1 L 0.022 -0.065 Z" fill="var(--muted-foreground)" />
            <ellipse cx={-0.075} cy={0} rx={0.012} ry={0.025} fill="var(--muted-foreground)" />
            <ellipse cx={0.075} cy={0} rx={0.012} ry={0.025} fill="var(--muted-foreground)" />
          </g>

          {/* point sounds: orbs with trail and stretch handle */}
          {objects.map((el) => <Orb key={el.id} el={el} time={time} dim={dimmed(el.id)} selected={ed.selected.includes(el.id)} glow={glow} onDown={onDotDown} />)}
          {/* beds pinned at their speakers */}
          {ed.elements.filter((e) => e.kind === "bed").map((el) => {
            const p = el.bed_channel === "LFE" ? SUB_POS : topXY(el.x, el.y, el.z);
            return (
              <g key={el.id} opacity={dimmed(el.id) ? 0.2 : 1} onClick={(e) => { e.stopPropagation(); ed.setSelected([el.id]); }} className="cursor-pointer">
                <rect x={p.X - 0.035} y={p.Y + 0.08} width={0.07} height={0.03} rx={0.008} fill={el.colour} />
              </g>
            );
          })}
        </svg>

        {/* corner controls */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="raised flex h-8 w-8 items-center justify-center text-muted-foreground" tabIndex={0} aria-label="About the layers"><Info className="size-3.5" /></span>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-56 text-xs">Two layers only: Ear level (outer ring) and Above (inner ring). A 9.1.6 room has no floor speakers.</TooltipContent>
          </Tooltip>
          <button type="button" className={cn("raised flex h-8 items-center gap-1 px-2 font-mono text-[10px] uppercase", !ui.tilt && "text-primary")} onClick={() => ui.setTilt(false)}><Layers className="size-3.5" /> Top</button>
          <button type="button" className={cn("raised flex h-8 items-center gap-1 px-2 font-mono text-[10px] uppercase", ui.tilt && "text-primary")} onClick={() => ui.setTilt(true)}><Box className="size-3.5" /> 3D</button>
        </div>
        {!compact ? <Elevation /> : null}
        {ui.tilt ? <div className="label-xs absolute top-12 right-2">3D view is for looking; switch to Top to drag</div> : null}
        {footprintTarget ? <div className="label-xs absolute top-2 left-2 text-primary">Tap speakers to add or remove · drag a lit one up/down</div> : null}
      </div>
      {selEl && selEl.kind === "object" ? <Chips el={selEl} /> : null}
    </div>
  );
}

function Orb({ el, time, dim, selected, glow, onDown }: { el: Element; time: number; dim: boolean; selected: boolean; glow?: string | undefined; onDown: (e: React.PointerEvent, el: Element, kind: "move" | "size") => void }) {
  const ed = useEditor();
  const pb = usePlayback();
  const pose = ed.poseOf(el);
  const p = topXY(pose.x, pose.y, pose.z);
  const r = 0.07 + pose.size * 0.55;
  const lv = pb.levelOf(el);
  const hasKeys = ed.keyframes.some((k) => k.element_id === el.id);
  const trail = useMemo(() => (hasKeys ? Array.from({ length: 6 }, (_, i) => { const q = ed.poseOf(el, Math.max(0, time - (i + 1) * 0.12)); return topXY(q.x, q.y, q.z); }) : []), [hasKeys, time, el, ed]);
  return (
    <g opacity={dim ? 0.18 : 1} data-testid={`orb-${el.name}`}>
      {trail.map((t, i) => <circle key={i} cx={t.X} cy={t.Y} r={0.03 * (1 - i / 7)} fill={el.colour} opacity={0.35 * (1 - i / 6)} className="pointer-events-none" />)}
      {pose.size > 0.02 ? <circle cx={p.X} cy={p.Y} r={r} fill={el.colour} fillOpacity={0.1} stroke={el.colour} strokeOpacity={0.35} strokeWidth={0.005} className="pointer-events-none" /> : null}
      <circle cx={p.X} cy={p.Y} r={0.06 + 0.05 * lv} fill={el.colour} opacity={0.35 + 0.4 * lv} filter={glow} className="pointer-events-none" />
      <circle
        role="button"
        aria-label={`Sound ${el.name}`}
        cx={p.X}
        cy={p.Y}
        r={0.05}
        fill={el.colour}
        stroke={selected ? "var(--foreground)" : "black"}
        strokeOpacity={selected ? 1 : 0.4}
        strokeWidth={selected ? 0.012 : 0.006}
        className="cursor-grab"
        onPointerDown={(e) => onDown(e, el, "move")}
        onClick={(e) => e.stopPropagation()}
      />
      <circle cx={p.X} cy={p.Y} r={0.11} fill="transparent" className="cursor-grab" onPointerDown={(e) => onDown(e, el, "move")} onClick={(e) => e.stopPropagation()} />
      {selected ? <circle role="button" aria-label="Stretch size" cx={p.X + r * 0.707} cy={p.Y + r * 0.707} r={0.03} fill="var(--background)" stroke={el.colour} strokeWidth={0.01} className="cursor-nwse-resize" onPointerDown={(e) => onDown(e, el, "size")} onClick={(e) => e.stopPropagation()} /> : null}
      <text x={p.X} y={p.Y - 0.075} fontSize={0.042} textAnchor="middle" fill="var(--foreground)" className="pointer-events-none font-medium">{el.name}</text>
    </g>
  );
}

function SpaceCloud({ sp, levels, dim, selected, glow, onSelect }: { sp: Space; levels: Record<string, number>; dim: boolean; selected: boolean; glow?: string | undefined; onSelect: () => void }) {
  const pts = Object.entries(levels).map(([id, v]) => ({ s: SPEAKER[id as SpeakerId], v })).filter((q) => q.s && q.s.layer !== "sub");
  if (!pts.length) return null;
  return (
    <g opacity={dim ? 0.15 : sp.mute ? 0.25 : 1} className="cursor-pointer" onClick={(e) => { e.stopPropagation(); onSelect(); }} data-testid={`space-${sp.name}`}>
      {pts.map(({ s, v }) => {
        const p = spXY(s);
        return <ellipse key={s.id} cx={p.X * 0.72} cy={p.Y * 0.72} rx={0.28 * (0.5 + v)} ry={0.22 * (0.5 + v)} fill={sp.colour} opacity={0.1 + 0.12 * v} filter={glow} />;
      })}
      <text x={0} y={0.2} fontSize={0.04} textAnchor="middle" fill={sp.colour} opacity={selected ? 1 : 0.6} className="pointer-events-none font-mono uppercase">{sp.name}</text>
    </g>
  );
}

/** Small rear elevation picture-in-picture: x across, height up. Drag a dot to change its height. */
function Elevation() {
  const ed = useEditor();
  const ref = useRef<SVGSVGElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const objs = ed.elements.filter((e) => e.kind === "object" && e.mode === "point");
  return (
    <div className="absolute bottom-14 left-2 w-44 overflow-hidden rounded-[4px] border border-border bg-panel/90 backdrop-blur-sm">
      <div className="label-xs px-2 pt-1">Rear view · height</div>
      <svg
        ref={ref}
        viewBox="-1.2 -1.2 2.4 1.45"
        className="block h-24 w-full touch-none"
        role="img"
        aria-label="Height view"
        onPointerMove={(e) => {
          if (!dragId || !ref.current) return;
          const p = svgPoint(ref.current, e);
          ed.live((s) => editPose(s, dragId, { z: c(-p.y, 0, 1) }, { time: ed.time, mirror: true, newId: () => crypto.randomUUID() }));
        }}
        onPointerUp={() => {
          if (dragId) ed.endGesture();
          setDragId(null);
        }}
      >
        <line x1={-1.1} x2={1.1} y1={0} y2={0} stroke="var(--border)" strokeWidth={0.01} />
        <line x1={-1.1} x2={1.1} y1={-1} y2={-1} stroke="var(--above)" strokeOpacity={0.4} strokeWidth={0.01} strokeDasharray="0.04 0.03" />
        {ROOM_SPEAKERS.filter((s) => s.y === -1 || s.y === 0).map((s) => <rect key={s.id} x={s.x - 0.04} y={-s.z - 0.03} width={0.08} height={0.06} fill={s.layer === "above" ? "oklch(0.24 0.03 225)" : "var(--raised)"} stroke="var(--border)" strokeWidth={0.006} />)}
        <circle cx={0} cy={0} r={0.06} fill="var(--raised)" stroke="var(--muted-foreground)" strokeWidth={0.008} />
        {objs.map((el) => {
          const p = ed.poseOf(el);
          return <circle key={el.id} aria-label={`Height of ${el.name}`} cx={p.x} cy={-p.z} r={0.06} fill={el.colour} opacity={ed.selected.length && !ed.selected.includes(el.id) ? 0.25 : 1} className="cursor-ns-resize" onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); ed.setSelected([el.id]); setDragId(el.id); }} />;
        })}
      </svg>
    </div>
  );
}

function Chips({ el }: { el: Element }) {
  const ed = useEditor();
  return (
    <div className="flex shrink-0 gap-1 overflow-x-auto border-t border-border bg-panel/80 px-2 py-1.5 backdrop-blur-sm">
      <span className="label-xs shrink-0 self-center pr-1" style={{ color: el.colour }}>Place</span>
      {CHIPS.map((ch) => (
        <button
          key={ch.id}
          type="button"
          className="raised h-9 shrink-0 px-3 text-xs whitespace-nowrap hover:text-primary"
          onClick={() => {
            const p = chipPatch(ch.id);
            ed.commit((s) => {
              const patch: Partial<Element> = { mode: p.mode, speaker_levels: p.speaker_levels as Record<string, number> };
              let next = updateElement(s, el.id, patch);
              if (el.linked_element_id) next = updateElement(next, el.linked_element_id, patch);
              if (p.x !== undefined) next = editPose(next, el.id, { x: p.x, y: p.y ?? 0, z: p.z ?? 0, size: p.size ?? 0 }, { time: ed.time, mirror: false, newId: () => crypto.randomUUID() });
              return next;
            });
          }}
        >
          {ch.label}
        </button>
      ))}
    </div>
  );
}
