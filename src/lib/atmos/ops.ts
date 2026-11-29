import { poseAt } from "./interp";
import { generateMoveKeyframes, type MoveBase } from "./moves";
import { clampPose, type Element, type Keyframe, type Move, type Pose, type Section, type Send, type Space, type SpaceKeyframe } from "./types";

export interface Scene {
  elements: Element[];
  keyframes: Keyframe[];
  spaces?: Space[];
  spaceKeyframes?: SpaceKeyframe[];
  sends?: Send[];
  sections?: Section[];
  moves?: Move[];
}

/** The resting pose of a Space: centred above the listener; its footprint does the placing. */
export const SPACE_POSE: Pose = { x: 0, y: 0, z: 0.5, size: 0.6, gain_db: 0 };

/** A keyframe within this many seconds of the playhead is edited instead of adding a new one. */
export const KEY_SNAP_S = 0.05;

export interface PoseEditOpts {
  time: number;
  mirror: boolean;
  newId: () => string;
}

function applyToOne(s: Scene, el: Element, patch: Partial<Pose>, opts: PoseEditOpts): Scene {
  const pos = el.kind === "bed" ? { ...patch, x: undefined, y: undefined, z: undefined } : patch;
  const clean = Object.fromEntries(Object.entries(pos).filter(([, v]) => v !== undefined)) as Partial<Pose>;
  if (Object.keys(clean).length === 0) return s;
  const kfs = s.keyframes.filter((k) => k.element_id === el.id);
  if (kfs.length === 0) {
    return { ...s, elements: s.elements.map((e) => (e.id === el.id ? clampPose({ ...e, ...clean }) : e)) };
  }
  const near = kfs.find((k) => Math.abs(k.time_s - opts.time) <= KEY_SNAP_S);
  if (near) return { ...s, keyframes: s.keyframes.map((k) => (k.id === near.id ? clampPose({ ...k, ...clean }) : k)) };
  const cur = poseAt(el, kfs, opts.time);
  const k: Keyframe = clampPose({ id: opts.newId(), element_id: el.id, user_id: el.user_id, time_s: Math.max(0, opts.time), interp: "linear", ...cur, ...clean });
  return { ...s, keyframes: [...s.keyframes, k] };
}

/**
 * Change an element's pose at the playhead. Elements with keyframes get a keyframe edited/added;
 * others change their base pose. With mirror on, a linked partner follows mirrored across x=0.
 * Beds keep their speaker position (only size/gain change).
 */
export function editPose(s: Scene, id: string, patch: Partial<Pose>, opts: PoseEditOpts): Scene {
  const el = s.elements.find((e) => e.id === id);
  if (!el) return s;
  let next = applyToOne(s, el, patch, opts);
  if (opts.mirror && el.linked_element_id) {
    const partner = next.elements.find((e) => e.id === el.linked_element_id);
    if (partner) {
      const mp: Partial<Pose> = { ...patch };
      if (patch.x !== undefined) mp.x = -patch.x;
      next = applyToOne(next, partner, mp, opts);
    }
  }
  return next;
}

/** Move several elements by a delta (group move). Linked partners outside the group are mirrored. */
export function moveGroup(s: Scene, ids: string[], d: { dx?: number; dy?: number; dz?: number }, base: Scene, opts: PoseEditOpts): Scene {
  let next = s;
  const group = new Set(ids);
  for (const id of ids) {
    const el0 = base.elements.find((e) => e.id === id);
    if (!el0 || el0.kind === "bed") continue;
    const p0 = poseAt(el0, base.keyframes.filter((k) => k.element_id === id), opts.time);
    const patch: Partial<Pose> = {};
    if (d.dx !== undefined) patch.x = p0.x + d.dx;
    if (d.dy !== undefined) patch.y = p0.y + d.dy;
    if (d.dz !== undefined) patch.z = p0.z + d.dz;
    const mirror = opts.mirror && !!el0.linked_element_id && !group.has(el0.linked_element_id);
    // only the coordinates that changed; size and gain stay as they are
    const c = clampPose({ ...p0, ...patch });
    const changed: Partial<Pose> = {};
    if (patch.x !== undefined) changed.x = c.x;
    if (patch.y !== undefined) changed.y = c.y;
    if (patch.z !== undefined) changed.z = c.z;
    next = editPose(next, id, changed, { ...opts, mirror });
  }
  return next;
}

export function unlink(s: Scene, id: string): Scene {
  const el = s.elements.find((e) => e.id === id);
  if (!el?.linked_element_id) return s;
  const other = el.linked_element_id;
  return { ...s, elements: s.elements.map((e) => (e.id === id || e.id === other ? { ...e, linked_element_id: null } : e)) };
}

export function updateElement(s: Scene, id: string, patch: Partial<Element>): Scene {
  return { ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

export function updateSpace(s: Scene, id: string, patch: Partial<Space>): Scene {
  return { ...s, spaces: (s.spaces ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) };
}

/** Set a send amount (0 removes it). */
export function setSend(s: Scene, elementId: string, spaceId: string, amount: number, newId: () => string, userId: string): Scene {
  const sends = s.sends ?? [];
  const cur = sends.find((x) => x.element_id === elementId && x.space_id === spaceId);
  const a = Math.min(1, Math.max(0, amount));
  if (cur) return { ...s, sends: sends.map((x) => (x === cur ? { ...x, amount: a } : x)) };
  if (a <= 0) return s;
  return { ...s, sends: [...sends, { id: newId(), element_id: elementId, space_id: spaceId, user_id: userId, amount: a }] };
}

/** Delete an element (and its partner link, keyframes, sends and moves). */
export function deleteElement(s: Scene, id: string): Scene {
  return {
    ...s,
    elements: s.elements.filter((e) => e.id !== id).map((e) => (e.linked_element_id === id ? { ...e, linked_element_id: null } : e)),
    keyframes: s.keyframes.filter((k) => k.element_id !== id),
    sends: (s.sends ?? []).filter((x) => x.element_id !== id),
    moves: (s.moves ?? []).filter((m) => m.target_id !== id),
  };
}

export function deleteSpace(s: Scene, id: string): Scene {
  return {
    ...s,
    spaces: (s.spaces ?? []).filter((x) => x.id !== id),
    spaceKeyframes: (s.spaceKeyframes ?? []).filter((k) => k.space_id !== id),
    sends: (s.sends ?? []).filter((x) => x.space_id !== id),
    moves: (s.moves ?? []).filter((m) => m.target_id !== id),
  };
}

/**
 * Add or replace a move and regenerate its keyframes (all keys tagged with move_id are replaced).
 * A point-mode element's linked partner gets the same move mirrored across x=0.
 */
export function applyMove(s: Scene, move: Move, bpm: number, newId: () => string): Scene {
  const moves = [...(s.moves ?? []).filter((m) => m.id !== move.id), move];
  let next: Scene = { ...s, moves, keyframes: s.keyframes.filter((k) => k.move_id !== move.id), spaceKeyframes: (s.spaceKeyframes ?? []).filter((k) => k.move_id !== move.id) };
  if (move.target_type === "element") {
    const el = next.elements.find((e) => e.id === move.target_id);
    if (!el) return s;
    const targets: { e: Element; mirror: boolean }[] = [{ e: el, mirror: false }];
    const partner = el.linked_element_id ? next.elements.find((e) => e.id === el.linked_element_id) : undefined;
    if (partner && el.mode === "point") targets.push({ e: partner, mirror: true });
    for (const t of targets) {
      const base: MoveBase = { ...t.e, mode: t.e.mode, speaker_levels: t.e.speaker_levels as MoveBase["speaker_levels"] };
      const keys = generateMoveKeyframes(move, base, bpm, t.mirror).map((k): Keyframe => ({ ...k, id: newId(), element_id: t.e.id, user_id: t.e.user_id }));
      next = { ...next, keyframes: [...next.keyframes, ...keys] };
    }
    return next;
  }
  const sp = (next.spaces ?? []).find((x) => x.id === move.target_id);
  if (!sp) return s;
  const base: MoveBase = { ...SPACE_POSE, gain_db: sp.gain_db, mode: "speakers", speaker_levels: sp.speaker_levels as MoveBase["speaker_levels"] };
  const keys = generateMoveKeyframes(move, base, bpm).map((k): SpaceKeyframe => ({ ...k, id: newId(), space_id: sp.id, user_id: sp.user_id }));
  return { ...next, spaceKeyframes: [...(next.spaceKeyframes ?? []), ...keys] };
}

export function deleteMove(s: Scene, id: string): Scene {
  return { ...s, moves: (s.moves ?? []).filter((m) => m.id !== id), keyframes: s.keyframes.filter((k) => k.move_id !== id), spaceKeyframes: (s.spaceKeyframes ?? []).filter((k) => k.move_id !== id) };
}
