import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Headphones, Pause, Play, Redo2, Repeat, SkipBack, Speaker, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { monitorQuery, workersQuery } from "@/lib/atmos/queries";
import { barsBeats, tapTempo } from "@/lib/atmos/timecode";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { fmtTime } from "@/components/atmos/format";
import { Meter } from "./controls";
import { useLayoutFiles } from "./layout-io";
import { usePlayback } from "./playback";
import { useUi } from "./ui-state";

export const ENGINE_FRESH_S = 30;

export function EngineLight({ compact }: { compact?: boolean }) {
  const { data: workers = [] } = useQuery(workersQuery());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const online = workers.some((w) => now - new Date(w.last_seen_at).getTime() < ENGINE_FRESH_S * 1000);
  return (
    <div className="flex items-center gap-1.5" title={online ? "Engine online" : "Engine offline"} aria-label={online ? "Engine online" : "Engine offline"}>
      <span className={cn("size-2.5 rounded-full", online ? "bg-meter-low shadow-[0_0_8px_var(--meter-low)]" : "bg-muted-foreground/40")} />
      {!compact ? <span className="label-xs">{online ? "Engine" : "Engine offline"}</span> : null}
    </div>
  );
}

function MasterMeter() {
  const pb = usePlayback();
  const hold = useRef<{ v: [number, number]; t: number }>({ v: [0, 0], t: 0 });
  const now = performance.now();
  const h = hold.current;
  const next: [number, number] = [0, 1].map((i) => (pb.master[i]! >= h.v[i]! || now - h.t > 1500 ? pb.master[i]! : h.v[i]!)) as [number, number];
  if (next[0] !== h.v[0] || next[1] !== h.v[1]) hold.current = { v: next, t: pb.master.some((m, i) => m >= h.v[i]!) ? now : h.t };
  return (
    <div className="flex w-24 flex-col gap-1" aria-label="Master meter">
      <Meter horizontal level={pb.master[0]} peak={hold.current.v[0]} />
      <Meter horizontal level={pb.master[1]} peak={hold.current.v[1]} />
    </div>
  );
}

function MonitorSwitch() {
  const qc = useQueryClient();
  const { data: profiles = [] } = useQuery(monitorQuery());
  const active = profiles.find((p) => p.active);
  const choose = async (kind: "headphones" | "speakers") => {
    const target = profiles.find((p) => p.kind === kind);
    if (!target || target.active) return;
    // one active at a time: clear first, then set
    const a = await supabase.from("monitor_profiles").update({ active: false }).eq("active", true);
    const b = a.error ? a : await supabase.from("monitor_profiles").update({ active: true }).eq("id", target.id);
    if (b.error) toast.error("Could not switch monitoring", { description: b.error.message });
    void qc.invalidateQueries({ queryKey: ["monitor_profiles"] });
  };
  return (
    <div className="flex overflow-hidden rounded-[4px] border border-border" role="group" aria-label="Monitoring">
      {(["headphones", "speakers"] as const).map((k) => (
        <button key={k} type="button" aria-pressed={active?.kind === k} onClick={() => void choose(k)} className={cn("flex h-9 items-center gap-1 px-2 font-mono text-[10px] uppercase", active?.kind === k ? "bg-primary text-primary-foreground" : "bg-raised text-muted-foreground")}>
          {k === "headphones" ? <Headphones className="size-3.5" /> : <Speaker className="size-3.5" />}
          <span className="hidden xl:inline">{k}</span>
        </button>
      ))}
    </div>
  );
}

export function TimeLcd({ small }: { small?: boolean }) {
  const ed = useEditor();
  const bb = barsBeats(ed.time, ed.song.bpm);
  return (
    <div className={cn("lcd flex items-center gap-3 px-3", small ? "h-10" : "h-10")} aria-label="Time">
      <div className="flex flex-col leading-none"><span className="text-[8px] text-muted-foreground">BAR|BEAT</span><span className={small ? "text-sm" : "text-lg"}>{bb.text}</span></div>
      <div className="flex flex-col leading-none"><span className="text-[8px] text-muted-foreground">MIN:SEC</span><span className={small ? "text-sm" : "text-lg"}>{fmtTime(ed.time)}</span></div>
    </div>
  );
}

function Bpm() {
  const ed = useEditor();
  const taps = useRef<number[]>([]);
  const [text, setText] = useState(String(ed.song.bpm));
  useEffect(() => setText(String(ed.song.bpm)), [ed.song.bpm]);
  return (
    <div className="flex items-center gap-1">
      <div className="lcd flex h-10 flex-col justify-center px-2 leading-none">
        <span className="text-[8px] text-muted-foreground">BPM</span>
        <input aria-label="Tempo" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { const v = Number(text); if (v > 20 && v < 400) ed.updateSong({ bpm: v }); else setText(String(ed.song.bpm)); }} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} className="w-12 bg-transparent text-lg outline-hidden" />
      </div>
      <button type="button" className="raised h-10 px-2 font-mono text-[10px] uppercase" onClick={() => { taps.current = [...taps.current, performance.now()].slice(-16); const b = tapTempo(taps.current); if (b) ed.updateSong({ bpm: b }); }}>Tap</button>
    </div>
  );
}

export function TransportButtons({ size = "lg" }: { size?: "lg" | "md" }) {
  const pb = usePlayback();
  const s = size === "lg" ? "h-10 w-11" : "h-11 w-11";
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Return to start" className={cn("raised flex items-center justify-center", s)} onClick={pb.toStart}><SkipBack className="size-4" /></button>
      <button type="button" aria-label={pb.playing ? "Stop" : "Play"} className={cn("raised flex items-center justify-center", s, pb.playing && "text-primary")} style={pb.playing ? { boxShadow: "0 0 10px color-mix(in oklab, var(--primary) 40%, transparent)" } : undefined} onClick={pb.toggle}>
        {pb.playing ? <Pause className="size-5" /> : <Play className="size-5" />}
      </button>
      <button type="button" aria-label="Loop" aria-pressed={pb.loop} className={cn("raised flex items-center justify-center", s, pb.loop && "text-primary")} onClick={() => pb.setLoop(!pb.loop)}><Repeat className="size-4" /></button>
    </div>
  );
}

export function ProjectMenu() {
  const ed = useEditor();
  const ui = useUi();
  const files = useLayoutFiles();
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex h-10 min-w-0 items-center gap-1.5 rounded-[4px] px-2 hover:bg-raised" aria-label="Project menu">
            <span className="size-2 shrink-0 rounded-full bg-primary" />
            <span className="max-w-44 truncate text-sm font-semibold">{ed.song.title}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem className="min-h-10" onSelect={() => ui.setPanel("songs")}>Songs…</DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => ui.setPanel("stems")}>Stems…</DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => ui.setPanel("routing")}>Routing grid…</DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => ui.setPanel("templates")}>Templates…</DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => ui.setPanel("settings")}>Settings…</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-h-10" onSelect={files.exportLayout}>Export layout</DropdownMenuItem>
          <DropdownMenuItem className="min-h-10" onSelect={() => fileRef.current?.click()}>Import layout…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void files.importLayout(f); e.target.value = ""; }} />
    </>
  );
}

export function RenderButton({ className }: { className?: string }) {
  const ui = useUi();
  return <button type="button" className={cn("h-10 rounded-[4px] bg-destructive px-4 font-mono text-xs font-bold tracking-widest text-destructive-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.2)]", className)} onClick={() => ui.setPanel("render")}>RENDER</button>;
}

export function TransportBar() {
  const ed = useEditor();
  const pb = usePlayback();
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border bg-panel px-2">
      <ProjectMenu />
      <div className="h-7 w-px bg-border" />
      <TransportButtons />
      <TimeLcd />
      <Bpm />
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Undo" disabled={!ed.canUndo} className="raised flex h-9 w-9 items-center justify-center disabled:opacity-30" onClick={ed.undo}><Undo2 className="size-4" /></button>
        <button type="button" aria-label="Redo" disabled={!ed.canRedo} className="raised flex h-9 w-9 items-center justify-center disabled:opacity-30" onClick={ed.redo}><Redo2 className="size-4" /></button>
      </div>
      {pb.loading ? <span className="label-xs truncate text-primary">{pb.loading}</span> : !pb.hasAudio && pb.playing ? <span className="label-xs hidden truncate 2xl:inline">No preview audio · meters follow the waveforms</span> : null}
      <div className="ml-auto flex items-center gap-3">
        <span className="label-xs hidden max-w-48 text-[9px] leading-tight lg:block">Approximate headphone preview. Judge the final file in the Dolby Atmos Renderer.</span>
        <MonitorSwitch />
        <EngineLight />
        <MasterMeter />
        <RenderButton />
      </div>
    </header>
  );
}
