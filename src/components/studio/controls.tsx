import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { meters } from "./meters";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function Lbl({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("label-xs select-none", className)}>{children}</span>;
}

/** Vertical drag helper: returns pointer handlers that call onDelta(fraction of travel). */
function useDrag(onDelta: (dy: number, fine: boolean) => void, onEnd: () => void, travel = 160) {
  const last = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  return {
    active,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = e.clientY;
        setActive(true);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (last.current === null) return;
        const dy = (last.current - e.clientY) / travel;
        last.current = e.clientY;
        if (dy !== 0) onDelta(dy, e.shiftKey);
      },
      onPointerUp: () => {
        if (last.current === null) return;
        last.current = null;
        setActive(false);
        onEnd();
      },
      onPointerCancel: () => {
        last.current = null;
        setActive(false);
        onEnd();
      },
    },
  };
}

export interface KnobProps {
  value: number;
  min?: number;
  max?: number;
  defaultValue?: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  label?: string;
  size?: number;
  colour?: string | undefined;
  format?: (v: number) => string;
  className?: string;
  bipolar?: boolean;
}

/** Rotary knob: drag up/down (Shift = fine), double-tap to reset, value shows while touched. */
export function Knob({ value, min = 0, max = 1, defaultValue, onChange, onCommit, label, size = 36, colour = "var(--primary)", format = (v) => v.toFixed(2), className, bipolar }: KnobProps) {
  const range = max - min;
  const cur = useRef(value);
  cur.current = value;
  const { active, handlers } = useDrag(
    (dy, fine) => onChange(clamp(cur.current + dy * range * (fine ? 0.2 : 1), min, max)),
    () => onCommit?.(),
  );
  const f = range > 0 ? (value - min) / range : 0;
  const a0 = -135;
  const ang = a0 + 270 * f;
  const r = size / 2 - 3;
  const c = size / 2;
  const pt = (deg: number, rr = r) => [c + rr * Math.sin((deg * Math.PI) / 180), c - rr * Math.cos((deg * Math.PI) / 180)] as const;
  const arc = (from: number, to: number) => {
    const [x0, y0] = pt(from);
    const [x1, y1] = pt(to);
    return `M${x0} ${y0} A${r} ${r} 0 ${Math.abs(to - from) > 180 ? 1 : 0} ${to > from ? 1 : 0} ${x1} ${y1}`;
  };
  const zero = bipolar ? 0 : a0;
  const [ix, iy] = pt(ang, r - 5);
  return (
    <div className={cn("relative flex flex-col items-center gap-0.5", className)}>
      <svg
        width={size}
        height={size}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        tabIndex={0}
        className="cursor-ns-resize touch-none outline-hidden focus-visible:drop-shadow-[0_0_3px_var(--primary)]"
        onDoubleClick={() => {
          if (defaultValue === undefined) return;
          onChange(defaultValue);
          onCommit?.();
        }}
        onKeyDown={(e) => {
          const step = range / 50;
          if (e.key === "ArrowUp" || e.key === "ArrowRight") onChange(clamp(value + step, min, max));
          else if (e.key === "ArrowDown" || e.key === "ArrowLeft") onChange(clamp(value - step, min, max));
          else return;
          e.preventDefault();
          e.stopPropagation();
          onCommit?.();
        }}
        {...handlers}
      >
        <circle cx={c} cy={c} r={r - 3} fill="var(--raised)" stroke="var(--border)" />
        <circle cx={c} cy={c} r={r - 4} fill="none" stroke="white" strokeOpacity={0.06} />
        <path d={arc(a0, 135)} stroke="var(--border)" strokeWidth={2.5} fill="none" strokeLinecap="round" />
        {Math.abs(ang - zero) > 0.5 ? <path d={ang > zero ? arc(zero, ang) : arc(ang, zero)} stroke={colour} strokeWidth={2.5} fill="none" strokeLinecap="round" /> : null}
        <line x1={c} y1={c} x2={ix} y2={iy} stroke="var(--foreground)" strokeWidth={2} strokeLinecap="round" />
      </svg>
      {label ? <Lbl className="text-[9px]">{label}</Lbl> : null}
      {active ? <span className="lcd pointer-events-none absolute -top-6 z-20 px-1.5 py-0.5 text-[10px] whitespace-nowrap">{format(value)}</span> : null}
    </div>
  );
}

const meterFraction = (v: number) => (v <= 0 ? 0 : clamp((20 * Math.log10(v) + 48) / 48, 0, 1));

/** Meter painted from the audio frame loop. It does not re-render the strip around it. */
export function LiveMeter({ elementId, master, horizontal, className, hold = false }: { elementId?: string; master?: 0 | 1; horizontal?: boolean; className?: string; hold?: boolean }) {
  const fillRef = useRef<HTMLDivElement>(null);
  const peakRef = useRef<HTMLDivElement>(null);
  const holdRef = useRef({ v: 0, t: 0 });
  useEffect(() => {
    const paint = (level: number) => {
      const fill = fillRef.current;
      if (!fill) return;
      const f = meterFraction(level);
      fill.style.clipPath = horizontal ? `inset(0 ${100 - f * 100}% 0 0)` : `inset(${100 - f * 100}% 0 0 0)`;
      const mark = peakRef.current;
      if (!mark || !hold) return;
      const now = performance.now();
      const h = holdRef.current;
      const next = level >= h.v || now - h.t > 1500 ? level : h.v;
      if (next !== h.v) {
        if (level >= h.v) h.t = now;
        h.v = next;
      }
      const pf = meterFraction(h.v);
      if (horizontal) mark.style.left = `${pf * 100}%`;
      else mark.style.bottom = `${pf * 100}%`;
    };
    if (master !== undefined) return meters.subscribeMaster((l, r) => paint(master === 0 ? l : r));
    if (elementId) return meters.subscribeLevel(elementId, paint);
    return undefined;
  }, [elementId, master, horizontal, hold]);
  const grad = horizontal ? "linear-gradient(to right, var(--meter-low) 0%, var(--meter-low) 70%, var(--meter-mid) 85%, var(--meter-high) 100%)" : "linear-gradient(to top, var(--meter-low) 0%, var(--meter-low) 70%, var(--meter-mid) 85%, var(--meter-high) 100%)";
  return (
    <div className={cn("relative overflow-hidden rounded-[2px] bg-background", horizontal ? "h-1.5" : "w-1.5", className)} aria-hidden="true">
      <div ref={fillRef} className="absolute inset-0" style={{ background: grad, clipPath: horizontal ? "inset(0 100% 0 0)" : "inset(100% 0 0 0)" }} />
      {hold ? <div ref={peakRef} className={cn("absolute bg-foreground", horizontal ? "top-0 h-full w-px" : "left-0 h-px w-full")} /> : null}
    </div>
  );
}

/** Vertical meter (linear 0..1+, drawn on a dB scale) with green→amber→red. */
export function Meter({ level, peak, className, horizontal }: { level: number; peak?: number; className?: string; horizontal?: boolean }) {
  const toF = meterFraction;
  const f = toF(level);
  const pf = peak !== undefined ? toF(peak) : null;
  const grad = horizontal ? "linear-gradient(to right, var(--meter-low) 0%, var(--meter-low) 70%, var(--meter-mid) 85%, var(--meter-high) 100%)" : "linear-gradient(to top, var(--meter-low) 0%, var(--meter-low) 70%, var(--meter-mid) 85%, var(--meter-high) 100%)";
  return (
    <div className={cn("relative overflow-hidden rounded-[2px] bg-background", horizontal ? "h-1.5" : "w-1.5", className)}>
      <div className="absolute inset-0" style={{ background: grad, clipPath: horizontal ? `inset(0 ${100 - f * 100}% 0 0)` : `inset(${100 - f * 100}% 0 0 0)` }} />
      {pf !== null && pf > 0 ? <div className={cn("absolute bg-foreground", horizontal ? "top-0 h-full w-px" : "left-0 h-px w-full")} style={horizontal ? { left: `${pf * 100}%` } : { bottom: `${pf * 100}%` }} /> : null}
    </div>
  );
}

/** Vertical fader with an optional meter beside it. */
export function VFader({ value, min, max, defaultValue, onChange, onCommit, label, height = 120, meter, meterNode, colour, format = (v) => v.toFixed(1) }: { value: number; min: number; max: number; defaultValue?: number; onChange: (v: number) => void; onCommit?: () => void; label?: string; height?: number; meter?: number; meterNode?: ReactNode; colour?: string | undefined; format?: (v: number) => string }) {
  const range = max - min;
  const cur = useRef(value);
  cur.current = value;
  const { active, handlers } = useDrag((dy, fine) => onChange(clamp(cur.current + dy * range * (fine ? 0.2 : 1) * (160 / height), min, max)), () => onCommit?.());
  const f = range > 0 ? (value - min) / range : 0;
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex gap-1" style={{ height }}>
        <div
          role="slider"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={Number(value.toFixed(3))}
          tabIndex={0}
          className="relative w-7 cursor-ns-resize touch-none outline-hidden"
          onDoubleClick={() => {
            if (defaultValue === undefined) return;
            onChange(defaultValue);
            onCommit?.();
          }}
          onKeyDown={(e) => {
            const step = range / 40;
            if (e.key === "ArrowUp") onChange(clamp(value + step, min, max));
            else if (e.key === "ArrowDown") onChange(clamp(value - step, min, max));
            else return;
            e.preventDefault();
            e.stopPropagation();
            onCommit?.();
          }}
          {...handlers}
        >
          <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-background shadow-[inset_0_1px_2px_black]" />
          <div className="absolute left-1/2 w-1 -translate-x-1/2 rounded-full" style={{ bottom: 0, height: `${f * 100}%`, background: colour ?? "var(--primary)", opacity: 0.5 }} />
          <div className="raised absolute left-0 h-4 w-7 -translate-y-1/2 rounded-[3px]" style={{ bottom: `calc(${f * 100}% - 8px)`, transform: "none" }}>
            <div className="mx-auto mt-[7px] h-px w-4 bg-foreground/70" />
          </div>
        </div>
        {meterNode ?? (meter !== undefined ? <Meter level={meter} className="h-full" /> : null)}
        {active ? <span className="lcd pointer-events-none absolute -top-6 left-0 z-20 px-1.5 py-0.5 text-[10px] whitespace-nowrap">{format(value)}</span> : null}
      </div>
      {label ? <Lbl className="max-w-16 truncate text-center text-[9px]">{label}</Lbl> : null}
    </div>
  );
}

/** Small LED-style toggle button (M, S, etc.). */
export function Led({ on, onClick, children, tone = "amber", label, className, size = "sm" }: { on: boolean; onClick: () => void; children: ReactNode; tone?: "amber" | "green" | "red" | "blue"; label?: string; className?: string; size?: "sm" | "lg" }) {
  const col = { amber: "var(--primary)", green: "var(--meter-low)", red: "var(--meter-high)", blue: "var(--above)" }[tone];
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn("raised font-mono font-semibold transition-colors", size === "sm" ? "h-6 min-w-6 px-1 text-[10px]" : "h-11 min-w-11 px-3 text-xs", className)}
      style={on ? { background: col, color: "var(--background)", boxShadow: `0 0 8px color-mix(in oklab, ${col} 55%, transparent)` } : undefined}
    >
      {children}
    </button>
  );
}

/** Horizontal mini fader for track headers. */
export function HFader({ value, min, max, defaultValue, onChange, onCommit, label, colour }: { value: number; min: number; max: number; defaultValue?: number; onChange: (v: number) => void; onCommit?: () => void; label: string; colour?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [active, setActive] = useState(false);
  const f = (value - min) / (max - min);
  const fromX = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return clamp(min + ((clientX - r.left) / r.width) * (max - min), min, max);
  };
  return (
    <div
      ref={ref}
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(value.toFixed(2))}
      tabIndex={0}
      className="relative h-4 flex-1 cursor-ew-resize touch-none"
      onDoubleClick={() => {
        if (defaultValue === undefined) return;
        onChange(defaultValue);
        onCommit?.();
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = true;
        setActive(true);
        onChange(fromX(e.clientX));
      }}
      onPointerMove={(e) => dragging.current && onChange(fromX(e.clientX))}
      onPointerUp={() => {
        dragging.current = false;
        setActive(false);
        onCommit?.();
      }}
    >
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-background" />
      <div className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full" style={{ width: `${f * 100}%`, background: colour ?? "var(--primary)", opacity: 0.6 }} />
      <div className="raised absolute top-0 h-4 w-2.5 -translate-x-1/2 rounded-[2px]" style={{ left: `${f * 100}%` }} />
      {active ? <span className="lcd pointer-events-none absolute -top-6 left-0 z-20 px-1.5 py-0.5 text-[10px]">{value.toFixed(1)} dB</span> : null}
    </div>
  );
}
