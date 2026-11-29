import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Play, Repeat, Square } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { PreviewEngine } from "@/lib/atmos/preview-engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEditor } from "./editor";
import { fmtTime } from "./format";

interface PreviewCtx {
  playing: boolean;
  loading: string | null;
  loop: boolean;
  setLoop: (v: boolean) => void;
  level: number;
  play: () => void;
  stop: () => void;
}
const Ctx = createContext<PreviewCtx | null>(null);
export const usePreview = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePreview outside PreviewProvider");
  return c;
};

export function PreviewProvider({ children }: { children: ReactNode }) {
  const ed = useEditor();
  const engine = useRef<PreviewEngine | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState<string | null>(null);
  const [loop, setLoop] = useState(true);
  const [level, setLevel] = useState(-90);
  const edRef = useRef(ed);
  edRef.current = ed;

  const stop = useCallback(() => {
    engine.current?.stop();
    setPlaying(false);
    setLevel(-90);
  }, []);

  const play = useCallback(async () => {
    try {
      if (!engine.current) {
        const { PreviewEngine } = await import("@/lib/atmos/preview-engine");
        engine.current = new PreviewEngine();
      }
      const e = engine.current;
      void e.ctx.resume();
      const { stems, region } = edRef.current;
      if (!stems.some((s) => s.proxy_path)) toast.message("No preview audio yet", { description: "Stems have no proxy files. Scan the stems folder with your engine to hear them." });
      await e.load(
        stems,
        region.start,
        region.length,
        async (path) => {
          const { data, error } = await supabase.storage.from("previews").createSignedUrl(path, 3600);
          if (error || !data) throw new Error(error?.message ?? "no url");
          return data.signedUrl;
        },
        (done, total, name) => setLoading(name ? `Loading ${done + 1}/${total}: ${name}` : null),
      );
      setLoading(null);
      e.play(edRef.current.elements, loop);
      setPlaying(true);
    } catch (err) {
      setLoading(null);
      toast.error("Preview could not start", { description: err instanceof Error ? err.message : String(err) });
    }
  }, [loop]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const e = engine.current;
      if (!e) return;
      const cur = edRef.current;
      const t = e.songTime();
      cur.setTime(t);
      e.update(cur.elements, (el) => cur.poseOf(el, t));
      setLevel(e.level());
      if (e.ended()) {
        stop();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, stop]);

  useEffect(() => () => engine.current?.dispose(), []);

  return <Ctx.Provider value={{ playing, loading, loop, setLoop, level, play: () => void play(), stop }}>{children}</Ctx.Provider>;
}

export function TransportBar() {
  const ed = useEditor();
  const p = usePreview();
  const missing = ed.stems.filter((s) => !s.proxy_path).length;
  const meter = Math.max(0, Math.min(1, (p.level + 60) / 60));
  return (
    <div className="border-t border-border bg-card/95 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-2">
        <Button size="icon" className="size-12 shrink-0 rounded-full" onClick={p.playing ? p.stop : p.play} aria-label={p.playing ? "Stop preview" : "Play preview"} disabled={!!p.loading}>
          {p.playing ? <Square className="size-5" /> : <Play className="size-5" />}
        </Button>
        <Button variant={p.loop ? "secondary" : "ghost"} size="icon" className="size-11 shrink-0" onClick={() => p.setLoop(!p.loop)} aria-label="Loop" aria-pressed={p.loop}>
          <Repeat className={cn("size-5", p.loop && "text-primary")} />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
            <span className="text-base text-foreground">{fmtTime(ed.time)}</span>
            <span className="truncate text-muted-foreground">
              Region {fmtTime(ed.region.start)}–{fmtTime(ed.region.start + ed.region.length)}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-label="Master level">
            <div className={cn("h-full transition-[width] duration-75", p.level > -1 ? "bg-destructive" : "bg-primary")} style={{ width: `${meter * 100}%` }} />
          </div>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">
            {p.loading ?? (missing > 0 ? `${missing} stem${missing > 1 ? "s" : ""} silent (no preview file yet — scan stems). ` : "")}
            Approximate headphone preview. Judge the final file in the Dolby Atmos Renderer.
          </p>
        </div>
      </div>
    </div>
  );
}
