import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Undo2 } from "lucide-react";
import { editPose, updateElement } from "@/lib/atmos/ops";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { Inspector } from "./inspector";
import { EchoesPanel } from "./echoes-panel";
import { Mixer } from "./mixer";
import { usePlayback } from "./playback";
import { RenderPanel } from "./render-panel";
import { RoutingGrid, SpeakerSheet } from "./routing";
import { SettingsPanel } from "./settings-panel";
import { SongsPanel } from "./songs-panel";
import { Stage } from "./stage";
import { StemsPanel } from "./stems-panel";
import { TemplatesPanel } from "./templates-panel";
import { Timeline } from "./timeline";
import { TrackList } from "./track-list";
import { EngineLight, ProjectMenu, RenderButton, TimeLcd, TransportBar, TransportButtons } from "./transport";
import { useUi, type PanelId } from "./ui-state";

const PANEL_TITLES: Record<Exclude<PanelId, null>, string> = { songs: "Songs", stems: "Stems", templates: "Templates", settings: "Settings", render: "Render", routing: "Routing grid" };

function PanelHost() {
  const ui = useUi();
  const ed = useEditor();
  const mobile = useIsMobile();
  const p = ui.panel;
  return (
    <Sheet open={!!p} onOpenChange={(o) => !o && ui.setPanel(null)}>
      <SheetContent side={mobile ? "bottom" : "right"} className={cn("gap-0 border-border bg-panel p-0", mobile ? "h-[92dvh]" : p === "routing" || p === "render" ? "w-full sm:max-w-4xl" : "w-full sm:max-w-xl")}>
        <SheetHeader className="h-12 shrink-0 flex-row items-center border-b border-border px-4 py-0">
          <SheetTitle className="font-mono text-xs tracking-widest uppercase">{p ? PANEL_TITLES[p] : ""}</SheetTitle>
          <SheetDescription className="sr-only">{p ? PANEL_TITLES[p] : ""} panel</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {p === "songs" ? <SongsPanel currentId={ed.song.id} onPicked={() => ui.setPanel(null)} /> : null}
          {p === "stems" ? <StemsPanel /> : null}
          {p === "templates" ? <TemplatesPanel /> : null}
          {p === "settings" ? <SettingsPanel /> : null}
          {p === "render" ? <RenderPanel /> : null}
          {p === "routing" ? <RoutingGrid /> : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function useShortcuts() {
  const ed = useEditor();
  const pb = usePlayback();
  const ui = useUi();
  const ref = useRef({ ed, pb, ui });
  ref.current = { ed, pb, ui };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const { ed, pb, ui } = ref.current;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return e.shiftKey ? ed.redo() : ed.undo();
      }
      if (mod) return;
      const sel = ed.selected.length === 1 ? ed.elements.find((x) => x.id === ed.selected[0]) : undefined;
      if (e.key === " ") {
        e.preventDefault();
        pb.toggle();
      } else if (e.key === "Enter") {
        e.preventDefault();
        pb.toStart();
      } else if (e.key === "1") {
        ui.setBottom("timeline");
        ui.setBottomOpen(true);
      } else if (e.key === "2") {
        ui.setBottom("mixer");
        ui.setBottomOpen(true);
      } else if (e.key === "3") {
        ui.setBottom("echoes");
        ui.setBottomOpen(true);
      } else if (sel && (e.key === "m" || e.key === "M")) ed.commit((s) => updateElement(s, sel.id, { mute: !sel.mute }));
      else if (sel && (e.key === "s" || e.key === "S")) ed.commit((s) => updateElement(s, sel.id, { solo: !sel.solo }));
      else if (sel && sel.kind === "object" && sel.mode === "point" && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.01 : 0.05;
        const p = ed.poseOf(sel);
        const patch = e.key === "ArrowLeft" ? { x: Math.max(-1, p.x - step) } : e.key === "ArrowRight" ? { x: Math.min(1, p.x + step) } : e.key === "ArrowUp" ? { y: Math.min(1, p.y + step) } : { y: Math.max(-1, p.y - step) };
        ed.commit((s) => editPose(s, sel.id, patch, { time: ed.time, mirror: true, newId: () => crypto.randomUUID() }));
      } else if (e.key === "Escape") ed.setSelected([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function BottomPanel() {
  const ui = useUi();
  return (
    <div className="flex h-full min-h-0 flex-col border-t border-border">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-border bg-panel px-2">
        {(["timeline", "mixer", "echoes"] as const).map((b, i) => (
          <button key={b} type="button" aria-pressed={ui.bottom === b} onClick={() => { ui.setBottom(b); ui.setBottomOpen(true); }} className={cn("h-6 rounded-[3px] px-2 font-mono text-[10px] tracking-widest uppercase", ui.bottom === b && ui.bottomOpen ? "bg-raised text-foreground" : "text-muted-foreground")}>
            {b} <span className="text-muted-foreground/60">{i + 1}</span>
          </button>
        ))}
        <button type="button" aria-label={ui.bottomOpen ? "Collapse bottom panel" : "Expand bottom panel"} className="ml-auto flex size-6 items-center justify-center text-muted-foreground" onClick={() => ui.setBottomOpen(!ui.bottomOpen)}>
          {ui.bottomOpen ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </button>
      </div>
      {ui.bottomOpen ? <div className="min-h-0 flex-1">{ui.bottom === "timeline" ? <Timeline /> : ui.bottom === "mixer" ? <Mixer /> : <EchoesPanel />}</div> : null}
    </div>
  );
}

function Desktop() {
  const ui = useUi();
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <TransportBar />
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel defaultSize={260} minSize={200} maxSize={420} className="border-r border-border">
          <TrackList />
        </ResizablePanel>
        <ResizableHandle className="w-px bg-border" />
        <ResizablePanel minSize={360}>
          {ui.bottomOpen ? (
            <ResizablePanelGroup orientation="vertical">
              <ResizablePanel minSize={240}><Stage /></ResizablePanel>
              <ResizableHandle className="h-px w-full bg-border" />
              <ResizablePanel defaultSize={260} minSize={140} maxSize={560}><BottomPanel /></ResizablePanel>
            </ResizablePanelGroup>
          ) : (
            <div className="flex h-full flex-col"><div className="min-h-0 flex-1"><Stage /></div><div className="h-8 shrink-0"><BottomPanel /></div></div>
          )}
        </ResizablePanel>
        <ResizableHandle className="w-px bg-border" />
        <ResizablePanel defaultSize={320} minSize={260} maxSize={480} className="border-l border-border bg-panel">
          <Inspector />
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

type SheetTab = "sounds" | "inspector" | "timeline" | "mixer" | "echoes";
function Phone() {
  const ed = useEditor();
  const [tab, setTab] = useState<SheetTab>("sounds");
  const [h, setH] = useState(0.42); // sheet height as a share of the screen
  const drag = useRef<{ y: number; h: number } | null>(null);
  useEffect(() => {
    if (ed.selected.length === 1) setTab("inspector");
  }, [ed.selected]);
  const snaps = [0.12, 0.42, 0.78];
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-panel px-1">
        <ProjectMenu />
        <div className="ml-auto flex items-center gap-2 pr-1">
          <EngineLight compact />
          <RenderButton className="h-9 px-3" />
        </div>
      </div>
      <div className="relative min-h-0 flex-1"><Stage compact /></div>
      <div className="flex shrink-0 flex-col border-t border-border bg-panel" style={{ height: `${h * 100}dvh` }}>
        <div
          className="flex h-6 shrink-0 cursor-row-resize touch-none items-center justify-center"
          role="slider"
          aria-label="Resize sheet"
          aria-valuenow={Math.round(h * 100)}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, h }; }}
          onPointerMove={(e) => { if (drag.current) setH(Math.min(0.85, Math.max(0.1, drag.current.h + (drag.current.y - e.clientY) / window.innerHeight))); }}
          onPointerUp={() => { drag.current = null; setH((v) => snaps.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))); }}
        >
          <span className="h-1 w-10 rounded-full bg-muted-foreground/40" />
        </div>
        <div role="tablist" className="grid shrink-0 grid-cols-5 border-b border-border">
          {(["sounds", "inspector", "timeline", "mixer", "echoes"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => { setTab(t); if (h < 0.3) setH(0.42); }} className={cn("h-11 font-mono text-[10px] tracking-widest uppercase", tab === t ? "text-foreground shadow-[inset_0_-2px_0_var(--primary)]" : "text-muted-foreground")}>{t}</button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          {tab === "sounds" ? <TrackList /> : tab === "inspector" ? <Inspector /> : tab === "timeline" ? <Timeline /> : tab === "mixer" ? <Mixer /> : <EchoesPanel />}
        </div>
      </div>
      <div className="flex h-14 shrink-0 items-center gap-2 border-t border-border bg-panel px-2 pb-[env(safe-area-inset-bottom)]">
        <TransportButtons size="md" />
        <TimeLcd small />
        <div className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Undo" disabled={!ed.canUndo} className="raised flex size-11 items-center justify-center disabled:opacity-30" onClick={ed.undo}><Undo2 className="size-4" /></button>
        </div>
      </div>
    </div>
  );
}

export function Studio() {
  const mobile = useIsMobile();
  useShortcuts();
  return (
    <>
      {mobile ? <Phone /> : <Desktop />}
      <PanelHost />
      <SpeakerSheet />
    </>
  );
}

