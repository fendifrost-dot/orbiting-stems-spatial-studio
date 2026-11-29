import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { SongBundle } from "@/lib/atmos/queries";
import { poseAt } from "@/lib/atmos/interp";
import type { Element, Keyframe, Pose, Song, Stem } from "@/lib/atmos/types";

interface Snapshot {
  elements: Element[];
  keyframes: Keyframe[];
}

export interface Region {
  start: number;
  length: number;
}

interface EditorCtx {
  song: Song;
  stems: Stem[];
  elements: Element[];
  keyframes: Keyframe[];
  userId: string;
  /** Replace the scene and record one undo step. */
  commit: (fn: (s: Snapshot) => Snapshot) => void;
  /** Live change during a gesture (drag/slider); call endGesture to record and save. */
  live: (fn: (s: Snapshot) => Snapshot) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  selected: string[];
  setSelected: (ids: string[]) => void;
  time: number;
  setTime: (t: number) => void;
  region: Region;
  setRegion: (r: Region) => void;
  duration: number;
  poseOf: (el: Element, t?: number) => Pose;
}

const Ctx = createContext<EditorCtx | null>(null);

export function useEditor() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useEditor outside EditorProvider");
  return c;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function persistDiff(prev: Snapshot, next: Snapshot) {
  const diff = <T extends { id: string }>(a: T[], b: T[]) => {
    const am = new Map(a.map((x) => [x.id, x]));
    const bm = new Map(b.map((x) => [x.id, x]));
    return {
      upserts: b.filter((x) => !same(am.get(x.id), x)),
      deletes: a.filter((x) => !bm.has(x.id)).map((x) => x.id),
    };
  };
  const e = diff(prev.elements, next.elements);
  const k = diff(prev.keyframes, next.keyframes);
  const check = (r: { error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
  };
  if (e.upserts.length) check(await supabase.from("elements").upsert(e.upserts as never));
  if (k.upserts.length) check(await supabase.from("keyframes").upsert(k.upserts as never));
  if (k.deletes.length) check(await supabase.from("keyframes").delete().in("id", k.deletes));
  if (e.deletes.length) check(await supabase.from("elements").delete().in("id", e.deletes));
}

export function EditorProvider({ bundle, userId, children }: { bundle: SongBundle; userId: string; children: ReactNode }) {
  const qc = useQueryClient();
  const [present, setPresent] = useState<Snapshot>({ elements: bundle.elements, keyframes: bundle.keyframes });
  const pastRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const [, bump] = useState(0);
  const pushPast = (snap: Snapshot) => {
    pastRef.current = [...pastRef.current.slice(-99), snap];
    futureRef.current = [];
    bump((n) => n + 1);
  };
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [time, setTime] = useState(0);
  const duration = Math.max(bundle.song.duration_s ?? 0, ...bundle.stems.map((s) => s.duration_s ?? 0), 1);
  const [region, setRegionRaw] = useState<Region>({ start: 0, length: Math.min(30, duration) });
  const presentRef = useRef(present);
  presentRef.current = present;
  const savedRef = useRef<Snapshot>(present);
  const gestureStart = useRef<Snapshot | null>(null);
  const queue = useRef(Promise.resolve());

  // Re-seed when the song bundle is refetched with different rows (e.g. after a scan or import).
  const bundleKey = bundle.song.id;
  useEffect(() => {
    const snap = { elements: bundle.elements, keyframes: bundle.keyframes };
    if (!gestureStart.current && !same(snap, savedRef.current)) {
      savedRef.current = snap;
      setPresent(snap);
    }
  }, [bundleKey, bundle.elements, bundle.keyframes]);

  const save = useCallback(
    (next: Snapshot) => {
      setSaving(true);
      queue.current = queue.current
        .then(async () => {
          const prev = savedRef.current;
          await persistDiff(prev, next);
          savedRef.current = next;
          qc.setQueryData(["song", bundle.song.id], (old: SongBundle | null | undefined) => (old ? { ...old, elements: next.elements, keyframes: next.keyframes } : old));
        })
        .catch((err: unknown) => {
          toast.error("Could not save your change", { description: err instanceof Error ? err.message : String(err) });
        })
        .finally(() => setSaving(false));
    },
    [qc, bundle.song.id],
  );

  const commit = useCallback(
    (fn: (s: Snapshot) => Snapshot) => {
      const prev = presentRef.current;
      const next = fn(prev);
      if (same(prev, next)) return;
      pushPast(prev);
      setPresent(next);
      presentRef.current = next;
      save(next);
    },
    [save],
  );

  const live = useCallback((fn: (s: Snapshot) => Snapshot) => {
    if (!gestureStart.current) gestureStart.current = presentRef.current;
    const next = fn(presentRef.current);
    presentRef.current = next;
    setPresent(next);
  }, []);

  const endGesture = useCallback(() => {
    const start = gestureStart.current;
    gestureStart.current = null;
    if (!start) return;
    const next = presentRef.current;
    if (same(start, next)) return;
    pushPast(start);
    save(next);
  }, [save]);

  const undo = useCallback(() => {
    const prev = pastRef.current[pastRef.current.length - 1];
    if (!prev) return;
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [presentRef.current, ...futureRef.current];
    presentRef.current = prev;
    setPresent(prev);
    bump((n) => n + 1);
    save(prev);
  }, [save]);

  const redo = useCallback(() => {
    const next = futureRef.current[0];
    if (!next) return;
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current, presentRef.current];
    presentRef.current = next;
    setPresent(next);
    bump((n) => n + 1);
    save(next);
  }, [save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const kfByEl = useMemo(() => {
    const m = new Map<string, Keyframe[]>();
    for (const k of present.keyframes) {
      const l = m.get(k.element_id) ?? [];
      l.push(k);
      m.set(k.element_id, l);
    }
    return m;
  }, [present.keyframes]);

  const poseOf = useCallback((el: Element, t?: number) => poseAt(el, kfByEl.get(el.id) ?? [], t ?? time), [kfByEl, time]);

  const setRegion = useCallback(
    (r: Region) => {
      const length = Math.min(60, Math.max(1, r.length), duration);
      const start = Math.min(Math.max(0, r.start), Math.max(0, duration - length));
      setRegionRaw({ start, length });
    },
    [duration],
  );

  const value: EditorCtx = {
    song: bundle.song,
    stems: bundle.stems,
    elements: present.elements,
    keyframes: present.keyframes,
    userId,
    commit,
    live,
    endGesture,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    saving,
    selected,
    setSelected,
    time,
    setTime,
    region,
    setRegion,
    duration,
    poseOf,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
