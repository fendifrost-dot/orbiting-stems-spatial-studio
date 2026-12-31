import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PreviewEngine, dbToGain } from "@/lib/atmos/preview-engine";
import type { Element } from "@/lib/atmos/types";
import { useEditor } from "@/components/atmos/editor";
import { meters } from "./meters";

interface PlaybackCtx {
  playing: boolean;
  loop: boolean;
  setLoop: (v: boolean) => void;
  toggle: () => void;
  stop: () => void;
  toStart: () => void;
  loading: string | null;
  hasAudio: boolean;
  /** Linear 0..1 level of one sound right now, from waveform peaks. */
  levelOf: (el: Element) => number;
}
const Ctx = createContext<PlaybackCtx | null>(null);
export const usePlayback = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePlayback outside PlaybackProvider");
  return c;
};

function peakAt(el: Element, stems: { id: string; duration_s: number | null; waveform_peaks: number[] | null }[], duration: number, time: number, gainDb: number) {
  const stem = stems.find((s) => s.id === el.stem_id);
  const p = stem?.waveform_peaks;
  if (!p || !p.length) return 0;
  const dur = stem.duration_s || duration;
  if (time > dur) return 0;
  const v = p[Math.min(p.length - 1, Math.floor((time / dur) * p.length))] ?? 0;
  return v * dbToGain(gainDb);
}

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const ed = useEditor();
  const engine = useRef<PreviewEngine | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [loading, setLoading] = useState<string | null>(null);
  const clock = useRef<{ wall: number; from: number } | null>(null);
  const edRef = useRef(ed);
  edRef.current = ed;
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const hasAudio = !!engine.current?.hasAudio;

  const levelOf = useCallback((el: Element) => {
    const e = edRef.current;
    const anySolo = e.elements.some((x) => x.solo);
    if (el.mute || (anySolo && !el.solo)) return 0;
    const base = peakAt(el, e.stems, e.duration, e.time, e.poseOf(el).gain_db);
    return playingRef.current ? base : base * 0.6;
  }, []);

  const publishPeaks = useCallback((mode: "engine" | "clock" | "idle") => {
    const e = edRef.current;
    const eng = engine.current;
    if (mode === "engine" && eng?.playing) meters.setMaster(...eng.levels());
    else if (mode === "clock") {
      let l = 0;
      let r = 0;
      for (const el of e.elements) {
        const v = levelOf(el);
        const side = el.mode === "point" ? e.poseOf(el).x : 0;
        l += v * v * (1 - side) * 0.5;
        r += v * v * (1 + side) * 0.5;
      }
      meters.setMaster(Math.min(1.2, Math.sqrt(l)), Math.min(1.2, Math.sqrt(r)));
    } else meters.setMaster(0, 0);
    for (const el of e.elements) meters.setLevel(el.id, levelOf(el));
  }, [levelOf]);

  const mix = () => {
    const e = edRef.current;
    return { elements: e.elements, spaces: e.spaces, sends: e.sends, poseOf: (x: Element) => e.poseOf(x), levelsOf: (x: Element) => e.levelsOf(x), spaceLevelsOf: (x: (typeof e.spaces)[number]) => e.spaceLevelsOf(x) };
  };

  const stop = useCallback(() => {
    engine.current?.stop();
    clock.current = null;
    playingRef.current = false;
    setPlaying(false);
    meters.setMaster(0, 0);
    const e = edRef.current;
    e.setTime(e.time);
  }, []);

  const start = useCallback(async () => {
    const e = edRef.current;
    const withProxy = e.stems.filter((s) => s.proxy_path);
    if (withProxy.length) {
      try {
        engine.current ??= new PreviewEngine();
        await engine.current.load(e.stems, e.region.start, e.region.length, async (path) => {
          const { data, error } = await supabase.storage.from("previews").createSignedUrl(path, 600);
          if (error || !data) throw new Error(error?.message ?? "no url");
          return data.signedUrl;
        }, (done, total, name) => setLoading(name ? `Loading ${done + 1}/${total}: ${name}` : null));
      } catch (err) {
        toast.error("Preview audio could not load", { description: err instanceof Error ? err.message : String(err) });
      }
      setLoading(null);
    }
    if (engine.current?.hasAudio) {
      engine.current.play(mix(), loopRef.current);
    } else {
      clock.current = { wall: performance.now(), from: e.time >= e.duration ? 0 : e.time };
    }
    playingRef.current = true;
    setPlaying(true);
  }, []);

  const toggle = useCallback(() => {
    if (playing) stop();
    else void start();
  }, [playing, start, stop]);

  const toStart = useCallback(() => {
    const wasPlaying = playing;
    stop();
    edRef.current.setTime(edRef.current.region.start > 0 && loopRef.current ? edRef.current.region.start : 0);
    if (wasPlaying) setTimeout(() => void start(), 0);
  }, [playing, stop, start]);

  // Frame loop: advance the playhead without re-rendering the studio, push the mix, paint meters.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const e = edRef.current;
      const eng = engine.current;
      if (eng?.playing) {
        e.setTime(eng.songTime(), true);
        eng.update(mix());
        if (eng.ended()) return stop();
      } else if (clock.current) {
        let t = clock.current.from + (performance.now() - clock.current.wall) / 1000;
        const rEnd = e.region.start + e.region.length;
        if (loopRef.current && clock.current.from < rEnd && t >= rEnd) {
          clock.current = { wall: performance.now(), from: e.region.start };
          t = e.region.start;
        }
        if (t >= e.duration) {
          e.setTime(e.duration, true);
          return stop();
        }
        e.setTime(t, true);
      }
      publishPeaks(eng?.playing ? "engine" : clock.current ? "clock" : "idle");
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, stop, publishPeaks]);

  useEffect(() => {
    if (!playing) publishPeaks("idle");
  }, [playing, publishPeaks, ed.elements, ed.stems, ed.keyframes, ed.spaces]);

  useEffect(() => () => engine.current?.dispose(), []);

  const value = useMemo(() => ({ playing, loop, setLoop, toggle, stop, toStart, loading, hasAudio, levelOf }), [playing, loop, toggle, stop, toStart, loading, hasAudio, levelOf]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
