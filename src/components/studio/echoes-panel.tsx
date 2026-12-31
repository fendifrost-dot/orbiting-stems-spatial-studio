import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Play, Plus, Square, Trash2, X } from "lucide-react";
import {
  AFTER_PATH,
  ECHO_SPEAKERS,
  NOTE_VALUES,
  PATH_PRESETS,
  appendStep,
  echoWarnings,
  moveStep,
  newEcho,
  noteSeconds,
  readEchoes,
  removeStep,
  repeatSchedule,
  stepsOnSpeaker,
  toggleInLastStep,
  writeEchoes,
  type Echo,
  type EchoSpeaker,
} from "@/lib/atmos/echoes";
import { SPEAKER } from "@/lib/atmos/speakers";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { Knob, Lbl, Led } from "./controls";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const hz = (v: number) =>
  v <= 0 ? "off" : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
const ABOVE = 0.55; // heights are drawn on an inner ring, as on the main map
const AFTER_LABEL: Record<(typeof AFTER_PATH)[number], string> = {
  cycle: "Cycle",
  hold: "Hold last",
  bounce: "Bounce",
  stop: "Stop",
};

/** Where a speaker sits on the panel's map (front at the top). */
function spot(id: EchoSpeaker) {
  const s = SPEAKER[id];
  const k = s.z > 0 ? ABOVE : 1;
  return { X: s.x * k, Y: -s.y * k, above: s.z > 0 };
}
const centroid = (g: readonly EchoSpeaker[]) => {
  const ps = g.map(spot);
  return {
    X: ps.reduce((a, p) => a + p.X, 0) / ps.length,
    Y: ps.reduce((a, p) => a + p.Y, 0) / ps.length,
  };
};

/** Below this width the settings, path and sends share one column as tabs. */
const WIDE_PX = 880;
type EditorTab = "sound" | "path" | "sends";
const EDITOR_TABS: { id: EditorTab; label: string }[] = [
  { id: "sound", label: "Sound" },
  { id: "path", label: "Path" },
  { id: "sends", label: "Sends" },
];

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(e?.contentRect.width ?? 0));
    ro.observe(el);
    setW(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** The song's echoes, edited locally and saved to the song a moment after the last change. */
function useEchoes() {
  const ed = useEditor();
  const [echoes, setEchoes] = useState<Echo[]>(() => readEchoes(ed.song.master_fx));
  // the editor object changes on every song update: read it through a ref so saving stays stable
  const edRef = useRef(ed);
  edRef.current = ed;
  const pending = useRef<Echo[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    pending.current = null;
    if (next)
      edRef.current.updateSong({ master_fx: writeEchoes(edRef.current.song.master_fx, next) });
  }, []);
  // another song was opened: drop the old song's unsaved edit (under 0.4 s old; saving it now would land on the new song) and load the new one's echoes
  const songId = useRef(ed.song.id);
  useEffect(() => {
    if (songId.current === ed.song.id) return;
    songId.current = ed.song.id;
    pending.current = null;
    if (timer.current) clearTimeout(timer.current);
    setEchoes(readEchoes(ed.song.master_fx));
  }, [ed.song.id, ed.song.master_fx]);
  useEffect(() => flush, [flush]); // panel closed: save now
  const save = useCallback(
    (next: Echo[]) => {
      setEchoes(next);
      pending.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 400);
    },
    [flush],
  );
  return { echoes, save };
}

export function EchoesPanel() {
  const ed = useEditor();
  const { echoes, save } = useEchoes();
  const [selId, setSelId] = useState<string | null>(null);
  const echo = echoes.find((e) => e.id === selId) ?? echoes[0] ?? null;
  const replace = (next: Echo) => save(echoes.map((e) => (e.id === next.id ? next : e)));
  const update = (patch: Partial<Echo>) => echo && replace({ ...echo, ...patch });
  const add = () => {
    const e = newEcho(echoes.length);
    save([...echoes, e]);
    setSelId(e.id);
  };
  const remove = () => {
    if (!echo) return;
    const rest = echoes.filter((e) => e.id !== echo.id);
    save(rest);
    setSelId(rest[0]?.id ?? null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-border px-1.5">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {echoes.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-pressed={echo?.id === e.id}
              onClick={() => setSelId(e.id)}
              className={cn(
                "flex h-6 shrink-0 items-center gap-1.5 rounded-[3px] px-2 text-xs",
                echo?.id === e.id
                  ? "bg-raised text-foreground"
                  : "text-muted-foreground hover:bg-raised/50",
                e.mute && "opacity-50",
              )}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: e.colour }} />
              <span className="max-w-32 truncate">{e.name}</span>
              <span className="font-mono text-[9px] text-muted-foreground">
                {typeof e.time === "string" ? e.time : `${Math.round(e.time.ms)}ms`}
              </span>
            </button>
          ))}
          {echoes.length === 0 ? (
            <span className="label-xs self-center px-1">
              Each repeat goes to the speakers you pick, in order.
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={add}
          className="flex h-6 shrink-0 items-center gap-1 rounded-[3px] bg-raised px-2 text-xs"
        >
          <Plus className="size-3.5" /> Echo
        </button>
        {echo ? (
          <button
            type="button"
            aria-label={`Delete ${echo.name}`}
            onClick={remove}
            className="flex size-6 shrink-0 items-center justify-center rounded-[3px] text-muted-foreground hover:text-foreground"
          >
            <Trash2 className="size-3.5" />
          </button>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1">
        {echo ? (
          <EchoEditor
            key={echo.id}
            echo={echo}
            bpm={ed.song.bpm}
            songSeconds={ed.song.duration_s}
            update={update}
            replace={replace}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <button
              type="button"
              onClick={add}
              className="rounded-[3px] bg-raised px-3 py-2 text-sm"
            >
              Add an echo
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function EchoEditor({
  echo,
  bpm,
  songSeconds,
  update,
  replace,
}: {
  echo: Echo;
  bpm: number;
  songSeconds: number | null;
  update: (p: Partial<Echo>) => void;
  replace: (e: Echo) => void;
}) {
  const schedule = useMemo(() => repeatSchedule(echo, bpm, songSeconds), [echo, bpm, songSeconds]);
  const warnings = echoWarnings(echo, bpm);
  const step = noteSeconds(echo.time, bpm);
  const [active, setActive] = useState<number>(-1);
  const raf = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
    setActive(-1);
  }, []);
  const preview = () => {
    if (raf.current) return stop();
    if (!schedule.length || !step) return;
    const t0 = performance.now();
    const end = schedule[schedule.length - 1]!.time_s + step;
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      if (t > end) return stop();
      let i = -1;
      for (let k = 0; k < schedule.length; k++) if (schedule[k]!.time_s <= t) i = k;
      setActive(i);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(() => stop, [stop]);
  const box = useRef<HTMLDivElement>(null);
  const wide = useWidth(box) >= WIDE_PX;
  const [tab, setTab] = useState<EditorTab>("path");
  const ms = typeof echo.time === "object";
  const last = schedule[schedule.length - 1];

  const colCls = wide ? "w-[290px] shrink-0 border-r border-border" : "min-w-0 flex-1";
  const settings = (
    <div className={cn("flex flex-col gap-2 overflow-y-auto p-2", colCls)}>
      <div className="flex items-center gap-1.5">
        <input
          aria-label="Echo name"
          value={echo.name}
          onChange={(e) => update({ name: e.target.value })}
          className="h-7 min-w-0 flex-1 rounded-[3px] border border-border bg-background px-2 text-xs"
        />
        <Led
          on={echo.mute}
          label={`Mute ${echo.name}`}
          onClick={() => update({ mute: !echo.mute })}
        >
          M
        </Led>
      </div>
      <div className="flex items-end gap-2">
        <label className="flex flex-col gap-0.5">
          <Lbl>Time</Lbl>
          <select
            aria-label="Echo time"
            value={ms ? "ms" : (echo.time as string)}
            onChange={(e) =>
              update({
                time:
                  e.target.value === "ms"
                    ? { ms: Math.round((step ?? 0.35) * 1000) }
                    : e.target.value,
              })
            }
            className="h-7 rounded-[3px] border border-border bg-background px-1 font-mono text-xs"
          >
            {NOTE_VALUES.map((v) => (
              <option key={v} value={v}>
                {v.replace("d", " dotted").replace("t", " triplet")}
              </option>
            ))}
            <option value="ms">milliseconds</option>
          </select>
        </label>
        {ms ? (
          <label className="flex flex-col gap-0.5">
            <Lbl>ms</Lbl>
            <input
              aria-label="Echo time in milliseconds"
              type="number"
              min={1}
              max={4000}
              value={Math.round((echo.time as { ms: number }).ms)}
              onChange={(e) =>
                update({ time: { ms: Math.min(4000, Math.max(1, Number(e.target.value) || 1)) } })
              }
              className="h-7 w-16 rounded-[3px] border border-border bg-background px-1 font-mono text-xs"
            />
          </label>
        ) : null}
        <span className="label-xs pb-1.5">
          {step ? `${(step * 1000).toFixed(1)} ms at ${bpm} BPM` : "set the BPM"}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Knob
          size={32}
          label="Feedback"
          colour={echo.colour}
          value={echo.feedback}
          max={0.95}
          defaultValue={0.45}
          onChange={(v) => {
            const { repeat_db: _drop, ...rest } = echo;
            void _drop;
            replace({ ...rest, feedback: Math.round(v * 100) / 100 });
          }}
          format={pct}
        />
        <Knob
          size={32}
          label="Level"
          colour={echo.colour}
          value={echo.level_db}
          min={-24}
          max={6}
          defaultValue={0}
          onChange={(v) => update({ level_db: Math.round(v * 10) / 10 })}
          format={(v) => `${v.toFixed(1)} dB`}
          bipolar
        />
        <Knob
          size={32}
          label="Darken"
          colour={echo.colour}
          value={echo.tone.darken}
          defaultValue={0.25}
          onChange={(v) => update({ tone: { ...echo.tone, darken: v } })}
          format={pct}
        />
        <Knob
          size={32}
          label="Low cut"
          colour={echo.colour}
          value={echo.tone.low_cut_hz}
          max={1000}
          defaultValue={150}
          onChange={(v) => update({ tone: { ...echo.tone, low_cut_hz: Math.round(v) } })}
          format={hz}
        />
        <Knob
          size={32}
          label="High cut"
          colour={echo.colour}
          value={echo.tone.high_cut_hz || 20000}
          min={2000}
          max={20000}
          defaultValue={9000}
          onChange={(v) =>
            update({
              tone: { ...echo.tone, high_cut_hz: v >= 19900 ? 0 : Math.round(v / 100) * 100 },
            })
          }
          format={(v) => (v >= 19900 ? "off" : hz(v))}
        />
        <Knob
          size={32}
          label="Drive"
          colour={echo.colour}
          value={echo.drive}
          defaultValue={0}
          onChange={(v) => update({ drive: v })}
          format={pct}
        />
      </div>
      {echo.repeat_db ? (
        <p className="label-xs">
          Measured repeat levels from an imported delay:{" "}
          {echo.repeat_db.map((v) => `${v}`).join(" / ")} dB. Moving Feedback replaces them.
        </p>
      ) : null}

      <div className="flex items-center gap-1.5">
        <Lbl>After the path</Lbl>
        <select
          aria-label="After the path"
          value={echo.after_path}
          onChange={(e) => update({ after_path: e.target.value as Echo["after_path"] })}
          className="h-7 rounded-[3px] border border-border bg-background px-1 text-xs"
        >
          {AFTER_PATH.map((a) => (
            <option key={a} value={a}>
              {AFTER_LABEL[a]}
            </option>
          ))}
        </select>
        <select
          aria-label="Path preset"
          value=""
          onChange={(e) => {
            const p = PATH_PRESETS.find((x) => x.name === e.target.value);
            if (p) update({ path: p.path.map((s) => [...s]), after_path: p.after });
          }}
          className="ml-auto h-7 rounded-[3px] border border-border bg-background px-1 text-xs"
        >
          <option value="">Presets…</option>
          {PATH_PRESETS.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
  const pathCol = (
    <div className={cn("flex flex-col gap-2 overflow-y-auto p-2", colCls)}>
      <div>
        <div className="mb-1 flex items-center">
          <Lbl>Path · click speakers in order, shift-click to group</Lbl>
          <button
            type="button"
            onClick={() => update({ path: [] })}
            className="label-xs ml-auto hover:text-foreground"
          >
            Clear
          </button>
        </div>
        <ol className="flex flex-wrap gap-1">
          {echo.path.map((g, i) => (
            <li
              key={i}
              className="flex items-center gap-0.5 rounded-[3px] bg-raised py-0.5 pr-0.5 pl-1.5 font-mono text-[11px]"
            >
              <span className="text-muted-foreground">{i + 1}</span>
              <span>{g.join("+")}</span>
              <button
                type="button"
                aria-label={`Move repeat ${i + 1} earlier`}
                onClick={() => update({ path: moveStep(echo.path, i, -1) })}
                className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                disabled={i === 0}
              >
                <ArrowLeft className="size-3" />
              </button>
              <button
                type="button"
                aria-label={`Move repeat ${i + 1} later`}
                onClick={() => update({ path: moveStep(echo.path, i, 1) })}
                className="text-muted-foreground hover:text-foreground disabled:opacity-30"
                disabled={i === echo.path.length - 1}
              >
                <ArrowRight className="size-3" />
              </button>
              <button
                type="button"
                aria-label={`Remove repeat ${i + 1}`}
                onClick={() => update({ path: removeStep(echo.path, i) })}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
          {echo.path.length === 0 ? (
            <li className="label-xs">Empty: click a speaker on the map</li>
          ) : null}
        </ol>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={preview}
          disabled={!schedule.length}
          className="flex h-7 items-center gap-1 rounded-[3px] bg-raised px-2 text-xs disabled:opacity-40"
        >
          {active >= 0 ? <Square className="size-3" /> : <Play className="size-3" />}{" "}
          {active >= 0 ? "Stop" : "Show path"}
        </button>
        <span className="label-xs">
          {schedule.length
            ? `${schedule.length} repeats over ${last!.time_s.toFixed(1)} s · last ${Number.isFinite(last!.level_db) ? last!.level_db.toFixed(1) : "-∞"} dB`
            : "no repeats"}
        </span>
      </div>
      {warnings.map((w) => (
        <p key={w} className="text-[11px] leading-snug text-[var(--meter-mid)]">
          {w}
        </p>
      ))}
    </div>
  );
  const sends = (
    <SendList echo={echo} update={update} className={wide ? "w-56 shrink-0" : "min-w-0 flex-1"} />
  );

  return (
    <div ref={box} className="flex min-w-0 flex-1">
      <RoomPicker
        echo={echo}
        active={active >= 0 ? schedule[active] : undefined}
        onPick={(spk, group) =>
          update({ path: group ? toggleInLastStep(echo.path, spk) : appendStep(echo.path, spk) })
        }
      />
      {wide ? (
        <>
          {settings}
          {pathCol}
          {sends}
        </>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col border-l border-border">
          <div
            role="tablist"
            aria-label="Echo settings"
            className="flex h-7 shrink-0 border-b border-border"
          >
            {EDITOR_TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex-1 font-mono text-[10px] tracking-widest uppercase",
                  tab === t.id
                    ? "text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
                    : "text-muted-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex min-h-0 flex-1">
            {tab === "sound" ? settings : tab === "path" ? pathCol : sends}
          </div>
        </div>
      )}
    </div>
  );
}

function RoomPicker({
  echo,
  active,
  onPick,
}: {
  echo: Echo;
  active: { index: number; level_db: number; speakers: EchoSpeaker[] } | undefined;
  onPick: (spk: EchoSpeaker, group: boolean) => void;
}) {
  const lit = new Set(active?.speakers ?? []);
  const glow = active ? Math.max(0.15, 1 + Math.max(-60, active.level_db) / 60) : 0;
  const pts = echo.path.map(centroid);
  return (
    <div className="flex aspect-square h-full max-w-[55%] min-w-[150px] shrink-0 items-center justify-center p-1.5">
      <svg
        viewBox="-1.32 -1.32 2.64 2.64"
        className="h-full max-h-full w-auto max-w-full select-none"
        role="group"
        aria-label="Pick the speakers each repeat lands on"
      >
        <defs>
          <marker
            id={`arrow-${echo.id}`}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="4"
            markerHeight="4"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" fill={echo.colour} />
          </marker>
        </defs>
        <rect
          x={-1.16}
          y={-1.16}
          width={2.32}
          height={2.32}
          rx={0.05}
          fill="none"
          stroke="var(--border)"
          strokeWidth={0.008}
        />
        <rect
          x={-ABOVE - 0.08}
          y={-ABOVE - 0.08}
          width={(ABOVE + 0.08) * 2}
          height={(ABOVE + 0.08) * 2}
          rx={0.03}
          fill="none"
          stroke="var(--above)"
          strokeOpacity={0.3}
          strokeWidth={0.006}
          strokeDasharray="0.03 0.02"
        />
        <text
          x={0}
          y={-1.22}
          textAnchor="middle"
          fontSize={0.06}
          fill="var(--muted-foreground)"
          fontFamily="var(--font-mono)"
        >
          FRONT
        </text>
        <circle
          cx={0}
          cy={0}
          r={0.06}
          fill="var(--raised)"
          stroke="var(--muted-foreground)"
          strokeWidth={0.006}
        />
        {/* the path: dry sound (listener) to repeat 1, then repeat to repeat */}
        {pts.map((p, i) => {
          const a = i === 0 ? { X: 0, Y: 0 } : pts[i - 1]!;
          if (Math.hypot(p.X - a.X, p.Y - a.Y) < 0.01) return null;
          const k = 0.12 / Math.hypot(p.X - a.X, p.Y - a.Y);
          return (
            <line
              key={i}
              x1={a.X + (p.X - a.X) * k}
              y1={a.Y + (p.Y - a.Y) * k}
              x2={p.X - (p.X - a.X) * k}
              y2={p.Y - (p.Y - a.Y) * k}
              stroke={echo.colour}
              strokeOpacity={i === 0 ? 0.35 : 0.7}
              strokeWidth={0.012}
              strokeDasharray={i === 0 ? "0.03 0.02" : undefined}
              markerEnd={`url(#arrow-${echo.id})`}
            />
          );
        })}
        {ECHO_SPEAKERS.map((id) => {
          const p = spot(id);
          const steps = stepsOnSpeaker(echo.path, id);
          const on = lit.has(id);
          return (
            <g
              key={id}
              role="button"
              aria-label={`${id}${steps.length ? `, repeat ${steps.join(", ")}` : ""}`}
              className="cursor-pointer"
              onClick={(e) => onPick(id, e.shiftKey)}
            >
              {on ? (
                <circle cx={p.X} cy={p.Y} r={0.2} fill={echo.colour} opacity={0.55 * glow} />
              ) : null}
              <rect
                x={p.X - (p.above ? 0.075 : 0.09)}
                y={p.Y - (p.above ? 0.055 : 0.065)}
                width={p.above ? 0.15 : 0.18}
                height={p.above ? 0.11 : 0.13}
                rx={0.015}
                fill={on ? echo.colour : p.above ? "oklch(0.24 0.03 225)" : "var(--raised)"}
                stroke={steps.length ? echo.colour : p.above ? "var(--above)" : "var(--border)"}
                strokeOpacity={steps.length ? 1 : 0.6}
                strokeWidth={steps.length ? 0.014 : 0.006}
              />
              <text
                x={p.X}
                y={p.Y + 0.02}
                textAnchor="middle"
                fontSize={p.above ? 0.05 : 0.058}
                fill={on ? "var(--background)" : "var(--foreground)"}
                fontFamily="var(--font-mono)"
              >
                {id}
              </text>
              {steps.length ? (
                <g>
                  <rect
                    x={p.X + 0.04}
                    y={p.Y - 0.125}
                    width={0.05 + 0.04 * Math.min(3, steps.length)}
                    height={0.07}
                    rx={0.035}
                    fill={echo.colour}
                  />
                  <text
                    x={p.X + 0.065 + 0.02 * Math.min(3, steps.length)}
                    y={p.Y - 0.074}
                    textAnchor="middle"
                    fontSize={0.05}
                    fontWeight={600}
                    fill="var(--background)"
                    fontFamily="var(--font-mono)"
                  >
                    {steps.slice(0, 3).join("·")}
                    {steps.length > 3 ? "…" : ""}
                  </text>
                </g>
              ) : null}
              <rect x={p.X - 0.12} y={p.Y - 0.1} width={0.24} height={0.2} fill="transparent" />
            </g>
          );
        })}
        {active ? (
          <text
            x={0}
            y={1.27}
            textAnchor="middle"
            fontSize={0.06}
            fill={echo.colour}
            fontFamily="var(--font-mono)"
          >
            repeat {active.index} · {active.level_db.toFixed(1)} dB
          </text>
        ) : null}
      </svg>
    </div>
  );
}

function SendList({
  echo,
  update,
  className,
}: {
  echo: Echo;
  update: (p: Partial<Echo>) => void;
  className?: string;
}) {
  const ed = useEditor();
  const amount = (id: string) => echo.sends.find((s) => s.element_id === id)?.amount ?? 0;
  const setAmount = (id: string, v: number) => {
    const rest = echo.sends.filter((s) => s.element_id !== id);
    update({
      sends: v > 0.001 ? [...rest, { element_id: id, amount: Math.round(v * 1000) / 1000 }] : rest,
    });
  };
  const els = [...ed.elements].sort((a, b) => a.sort_order - b.sort_order);
  return (
    <div className={cn("flex flex-col", className)}>
      <div className="flex h-7 shrink-0 items-center border-b border-border px-2">
        <Lbl>Sends to {echo.name}</Lbl>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {els.map((el) => {
          const v = amount(el.id);
          return (
            <div
              key={el.id}
              className={cn(
                "flex items-center gap-2 border-b border-border/50 px-2 py-0.5",
                el.mute && "opacity-50",
              )}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: el.colour }} />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-xs",
                  v > 0 ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {el.name}
              </span>
              <Knob
                size={22}
                label={`Send ${el.name}`}
                colour={echo.colour}
                value={v}
                defaultValue={0}
                onChange={(x) => setAmount(el.id, x)}
                format={pct}
                className="[&>span.label-xs]:hidden"
              />
            </div>
          );
        })}
        {els.length === 0 ? <p className="label-xs p-2">Add sounds first.</p> : null}
      </div>
    </div>
  );
}
