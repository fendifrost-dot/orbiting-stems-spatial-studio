import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { changedRows, sameRows } from "@/lib/atmos/diff";
import type { SongBundle } from "@/lib/atmos/queries";
import { levelsAt, poseAt } from "@/lib/atmos/interp";
import { SPACE_POSE, type Scene } from "@/lib/atmos/ops";
import type { Element, Keyframe, Move, Pose, Section, Send, Song, Space, SpaceKeyframe, Stem } from "@/lib/atmos/types";

export type Snapshot = Required<Scene>;

export interface Region {
  start: number;
  length: number;
}

interface EditorCtx extends Snapshot {
  song: Song;
  stems: Stem[];
  userId: string;
  /** Replace the scene and record one undo step. */
  commit: (fn: (s: Snapshot) => Scene) => void;
  /** Live change during a gesture (drag/knob); call endGesture to record and save. */
  live: (fn: (s: Snapshot) => Scene) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  /** Selected element or space ids. */
  selected: string[];
  setSelected: (ids: string[]) => void;
  time: number;
  /** `live` moves the playhead without re-rendering the studio. Scrub and stop settle into React. */
  setTime: (t: number, live?: boolean) => void;
  getTime: () => number;
  subscribeTime: (listener: () => void) => () => void;
  region: Region;
  setRegion: (r: Region) => void;
  duration: number;
  poseOf: (el: Element, t?: number) => Pose;
  levelsOf: (el: Element, t?: number) => Record<string, number>;
  spaceLevelsOf: (sp: Space, t?: number) => Record<string, number>;
  updateSong: (patch: Partial<Song>) => void;
}

const Ctx = createContext<EditorCtx | null>(null);

export function useEditor() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useEditor outside EditorProvider");
  return c;
}

/** Playhead subscribers (stage, LCD, timeline cursor). The rest of the studio stays put during playback. */
export function usePlayhead() {
  const ed = useEditor();
  return useSyncExternalStore(ed.subscribeTime, ed.getTime, ed.getTime);
}

// Upserts parents first, deletes children first.
const TABLES: { key: keyof Snapshot; table: string }[] = [
  { key: "sections", table: "sections" },
  { key: "spaces", table: "spaces" },
  { key: "elements", table: "elements" },
  { key: "moves", table: "moves" },
  { key: "sends", table: "element_sends" },
  { key: "keyframes", table: "keyframes" },
  { key: "spaceKeyframes", table: "space_keyframes" },
];

async function persistDiff(prev: Snapshot, next: Snapshot) {
  const check = (r: { error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
  };
  const diffs = TABLES.map(({ key, table }) => {
    const diff = changedRows(prev[key] as { id: string }[], next[key] as { id: string }[]);
    return { table, upserts: diff.upserts, deletes: diff.deletes };
  });
  for (const d of [...diffs].reverse()) if (d.deletes.length) check(await supabase.from(d.table as "elements").delete().in("id", d.deletes));
  for (const d of diffs) if (d.upserts.length) check(await supabase.from(d.table as "elements").upsert(d.upserts as never));
}

const fill = (s: Scene): Snapshot => ({ elements: s.elements, keyframes: s.keyframes, spaces: s.spaces ?? [], spaceKeyframes: s.spaceKeyframes ?? [], sends: s.sends ?? [], sections: s.sections ?? [], moves: s.moves ?? [] });
const fromBundle = (b: SongBundle): Snapshot => fill(b);
const SNAP_KEYS = TABLES.map((t) => t.key);
const sameSnap = (a: Snapshot, b: Snapshot) => SNAP_KEYS.every((k) => sameRows(a[k] as { id: string }[], b[k] as { id: string }[]));

function groupByTime<K extends { time_s: number }>(list: K[], key: (k: K) => string | null | undefined) {
  const m = new Map<string, K[]>();
  for (const k of list) {
    const id = key(k);
    if (!id) continue;
    const l = m.get(id);
    if (l) l.push(k);
    else m.set(id, [k]);
  }
  for (const l of m.values()) l.sort((a, b) => a.time_s - b.time_s);
  return m;
}

export function EditorProvider({ bundle, userId, children }: { bundle: SongBundle; userId: string; children: ReactNode }) {
  const qc = useQueryClient();
  const [present, setPresent] = useState<Snapshot>(() => fromBundle(bundle));
  const [song, setSong] = useState<Song>(bundle.song);
  const pastRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const [hist, bump] = useState(0);
  const pushPast = (snap: Snapshot) => {
    const past = pastRef.current;
    past.push(snap);
    if (past.length > 100) past.shift();
    futureRef.current = [];
    bump((n) => n + 1);
  };
  const [saving, setSaving] = useState(false);
  const pending = useRef(0);
  const [selected, setSelected] = useState<string[]>([]);
  const timeRef = useRef(0);
  const timeListeners = useRef(new Set<() => void>());
  const [timeRev, setTimeRev] = useState(0);
  const duration = Math.max(song.duration_s ?? 0, ...bundle.stems.map((s) => s.duration_s ?? 0), 1);
  const [region, setRegionRaw] = useState<Region>({ start: 0, length: Math.min(30, duration) });
  const presentRef = useRef(present);
  presentRef.current = present;
  const savedRef = useRef<Snapshot>(present);
  const gestureStart = useRef<Snapshot | null>(null);
  const queue = useRef(Promise.resolve());

  // Re-seed from a refetched bundle (after a scan or import) — but never while local edits are queued or saving.
  useEffect(() => {
    const snap = fromBundle(bundle);
    if (gestureStart.current || pending.current > 0 || saving) return;
    if (!sameSnap(snap, savedRef.current)) {
      savedRef.current = snap;
      setPresent(snap);
    }
    setSong(bundle.song);
  }, [bundle, saving]);

  const save = useCallback(
    (next: Snapshot) => {
      pending.current++;
      setSaving(true);
      queue.current = queue.current
        .then(async () => {
          await persistDiff(savedRef.current, next);
          savedRef.current = next;
          qc.setQueryData(["song", bundle.song.id], (old: SongBundle | null | undefined) => (old ? { ...old, ...next } : old));
        })
        .catch((err: unknown) => {
          toast.error("Could not save your change", { description: err instanceof Error ? err.message : String(err) });
        })
        .finally(() => {
          pending.current--;
          if (pending.current === 0) setSaving(false);
        });
    },
    [qc, bundle.song.id],
  );

  const commit = useCallback(
    (fn: (s: Snapshot) => Scene) => {
      const prev = presentRef.current;
      const next = fill(fn(prev));
      if (sameSnap(prev, next)) return;
      pushPast(prev);
      setPresent(next);
      presentRef.current = next;
      save(next);
    },
    [save],
  );

  const live = useCallback((fn: (s: Snapshot) => Scene) => {
    if (!gestureStart.current) gestureStart.current = presentRef.current;
    const next = fill(fn(presentRef.current));
    presentRef.current = next;
    setPresent(next);
  }, []);

  const endGesture = useCallback(() => {
    const start = gestureStart.current;
    gestureStart.current = null;
    if (!start) return;
    const next = presentRef.current;
    if (sameSnap(start, next)) return;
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

  const updateSong = useCallback(
    (patch: Partial<Song>) => {
      setSong((s) => ({ ...s, ...patch }));
      void supabase
        .from("songs")
        .update(patch as never)
        .eq("id", bundle.song.id)
        .then(({ error }) => {
          if (error) toast.error("Could not save the song", { description: error.message });
          else void qc.invalidateQueries({ queryKey: ["songs"] });
        });
    },
    [bundle.song.id, qc],
  );

  const kfByEl = useMemo(() => groupByTime<Keyframe>(present.keyframes, (k) => k.element_id), [present.keyframes]);
  const kfBySpace = useMemo(() => groupByTime<SpaceKeyframe>(present.spaceKeyframes, (k) => k.space_id), [present.spaceKeyframes]);

  const getTime = useCallback(() => timeRef.current, []);
  const subscribeTime = useCallback((listener: () => void) => {
    timeListeners.current.add(listener);
    return () => timeListeners.current.delete(listener);
  }, []);
  const setTime = useCallback((t: number, live = false) => {
    const changed = t !== timeRef.current;
    timeRef.current = t;
    if (changed) for (const listener of timeListeners.current) listener();
    if (!live) setTimeRev((n) => n + 1);
  }, []);

  const poseOf = useCallback((el: Element, t?: number) => poseAt(el, kfByEl.get(el.id) ?? [], t ?? timeRef.current), [kfByEl]);
  const levelsOf = useCallback((el: Element, t?: number) => levelsAt(el.speaker_levels ?? {}, kfByEl.get(el.id) ?? [], t ?? timeRef.current), [kfByEl]);
  const spaceLevelsOf = useCallback((sp: Space, t?: number) => levelsAt(sp.speaker_levels ?? {}, kfBySpace.get(sp.id) ?? [], t ?? timeRef.current), [kfBySpace]);

  const setRegion = useCallback(
    (r: Region) => {
      const length = Math.min(60, Math.max(1, r.length), duration);
      const start = Math.min(Math.max(0, r.start), Math.max(0, duration - length));
      setRegionRaw({ start, length });
    },
    [duration],
  );

  const value = useMemo(() => {
    void timeRev;
    const ctx: EditorCtx = {
      ...present,
      song,
      stems: bundle.stems,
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
      time: timeRef.current,
      setTime,
      getTime,
      subscribeTime,
      region,
      setRegion,
      duration,
      poseOf,
      levelsOf,
      spaceLevelsOf,
      updateSong,
    };
    Object.defineProperty(ctx, "time", { get: () => timeRef.current, enumerable: true });
    return ctx;
  }, [present, song, bundle.stems, userId, commit, live, endGesture, undo, redo, hist, timeRev, saving, selected, setTime, getTime, subscribeTime, region, setRegion, duration, poseOf, levelsOf, spaceLevelsOf, updateSong]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const spacePose = (sp: Space): Pose => ({ ...SPACE_POSE, gain_db: sp.gain_db });
export type { Move, Section, Send };
