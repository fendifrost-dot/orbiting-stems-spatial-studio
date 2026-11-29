import { poseAt } from "./interp";
import { generateMoveKeyframes, type GeneratedKey, type MoveBase } from "./moves";
import { secondsPerBar } from "./timecode";
import {
  clampPose,
  type Element,
  type Keyframe,
  type Move,
  type Pose,
  type Section,
  type Send,
  type Space,
  type SpaceKeyframe,
} from "./types";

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
  const clean = Object.fromEntries(
    Object.entries(pos).filter(([, v]) => v !== undefined),
  ) as Partial<Pose>;
  if (Object.keys(clean).length === 0) return s;
  const kfs = s.keyframes.filter((k) => k.element_id === el.id);
  if (kfs.length === 0) {
    return {
      ...s,
      elements: s.elements.map((e) => (e.id === el.id ? clampPose({ ...e, ...clean }) : e)),
    };
  }
  const near = kfs.find((k) => Math.abs(k.time_s - opts.time) <= KEY_SNAP_S);
  if (near)
    return {
      ...s,
      keyframes: s.keyframes.map((k) => (k.id === near.id ? clampPose({ ...k, ...clean }) : k)),
    };
  const cur = poseAt(el, kfs, opts.time);
  const k: Keyframe = clampPose({
    id: opts.newId(),
    element_id: el.id,
    user_id: el.user_id,
    time_s: Math.max(0, opts.time),
    interp: "linear",
    ...cur,
    ...clean,
  });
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
export function moveGroup(
  s: Scene,
  ids: string[],
  d: { dx?: number; dy?: number; dz?: number },
  base: Scene,
  opts: PoseEditOpts,
): Scene {
  let next = s;
  const group = new Set(ids);
  for (const id of ids) {
    const el0 = base.elements.find((e) => e.id === id);
    if (!el0 || el0.kind === "bed") continue;
    const p0 = poseAt(
      el0,
      base.keyframes.filter((k) => k.element_id === id),
      opts.time,
    );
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
  return {
    ...s,
    elements: s.elements.map((e) =>
      e.id === id || e.id === other ? { ...e, linked_element_id: null } : e,
    ),
  };
}

export function updateElement(s: Scene, id: string, patch: Partial<Element>): Scene {
  return { ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

export function updateSpace(s: Scene, id: string, patch: Partial<Space>): Scene {
  return { ...s, spaces: (s.spaces ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) };
}

/** Set a send amount (0 removes it). */
export function setSend(
  s: Scene,
  elementId: string,
  spaceId: string,
  amount: number,
  newId: () => string,
  userId: string,
): Scene {
  const sends = s.sends ?? [];
  const cur = sends.find((x) => x.element_id === elementId && x.space_id === spaceId);
  const a = Math.min(1, Math.max(0, amount));
  if (cur) return { ...s, sends: sends.map((x) => (x === cur ? { ...x, amount: a } : x)) };
  if (a <= 0) return s;
  return {
    ...s,
    sends: [
      ...sends,
      { id: newId(), element_id: elementId, space_id: spaceId, user_id: userId, amount: a },
    ],
  };
}

/** Delete an element (and its partner link, keyframes, sends and moves). */
export function deleteElement(s: Scene, id: string): Scene {
  return {
    ...s,
    elements: s.elements
      .filter((e) => e.id !== id)
      .map((e) => (e.linked_element_id === id ? { ...e, linked_element_id: null } : e)),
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

/** A rest key sits this far outside a move, so the snap to and from the move is not heard as a glide. */
export const REST_EPS_S = 0.001;

/**
 * Rest keys for one move. Without them the keyframe rule (hold the first key before it, the last key after it)
 * would park a moved sound on the move's own start and end points for the rest of the song.
 * One key just before the move holds the sound at its own place; one just after glides it back there
 * (over a quarter bar, or less when another move follows). No rest key lands inside another move.
 */
function restKeys(
  move: Move,
  base: MoveBase,
  others: readonly Move[],
  bpm: number,
): GeneratedKey[] {
  const covered = (t: number) =>
    others.some((o) => t >= o.start_s - REST_EPS_S && t <= o.end_s + REST_EPS_S);
  const rest = (time_s: number, interp: "linear" | "jump"): GeneratedKey => ({
    time_s: Math.round(time_s * 1000) / 1000,
    x: base.x,
    y: base.y,
    z: base.z,
    size: base.size,
    gain_db: base.gain_db,
    interp,
    move_id: move.id,
    speaker_levels: base.mode === "speakers" ? { ...base.speaker_levels } : null,
  });
  const out: GeneratedKey[] = [];
  const before = move.start_s - REST_EPS_S;
  if (before > 0 && !covered(before)) out.push(rest(before, "jump"));
  if (!covered(move.end_s + 2 * REST_EPS_S)) {
    const next = Math.min(
      Infinity,
      ...others.filter((o) => o.start_s > move.end_s).map((o) => o.start_s),
    );
    const glide = Math.min(secondsPerBar(bpm) / 4, next - move.end_s - 2 * REST_EPS_S);
    if (glide >= REST_EPS_S) out.push(rest(move.end_s + glide, "linear"));
  }
  return out;
}

/** Every move that drives an element: its own, and (for a point-mode linked pair) its partner's, mirrored. */
function movesOnElement(s: Scene, el: Element): { move: Move; mirror: boolean }[] {
  const partner = el.linked_element_id
    ? s.elements.find((e) => e.id === el.linked_element_id)
    : undefined;
  const out: { move: Move; mirror: boolean }[] = [];
  for (const m of s.moves ?? []) {
    if (m.target_type !== "element") continue;
    if (m.target_id === el.id) out.push({ move: m, mirror: false });
    else if (partner && m.target_id === partner.id && partner.mode === "point")
      out.push({ move: m, mirror: true });
  }
  return out;
}

/** Drop and regenerate every move keyframe of one element (path keys and rest keys). Hand-made keyframes are kept. */
function rebuildElementMoves(s: Scene, elId: string, bpm: number, newId: () => string): Scene {
  const el = s.elements.find((e) => e.id === elId);
  if (!el) return s;
  const kept = s.keyframes.filter((k) => k.element_id !== elId || !k.move_id);
  const handMade = kept.some((k) => k.element_id === elId);
  const on = movesOnElement(s, el);
  const base: MoveBase = {
    ...el,
    mode: el.mode,
    speaker_levels: el.speaker_levels as MoveBase["speaker_levels"],
  };
  const keys: Keyframe[] = [];
  for (const { move, mirror } of on) {
    const others = on.filter((o) => o.move.id !== move.id).map((o) => o.move);
    // with hand-made keyframes the sound's place between moves is theirs to decide, not the base pose's
    const gen = [
      ...generateMoveKeyframes(move, base, bpm, mirror),
      ...(handMade ? [] : restKeys(move, base, others, bpm)),
    ];
    for (const k of gen) keys.push({ ...k, id: newId(), element_id: el.id, user_id: el.user_id });
  }
  return { ...s, keyframes: [...kept, ...keys] };
}

function rebuildSpaceMoves(s: Scene, spaceId: string, bpm: number, newId: () => string): Scene {
  const sp = (s.spaces ?? []).find((x) => x.id === spaceId);
  if (!sp) return s;
  const all = s.spaceKeyframes ?? [];
  const kept = all.filter((k) => k.space_id !== spaceId || !k.move_id);
  const handMade = kept.some((k) => k.space_id === spaceId);
  const on = (s.moves ?? []).filter((m) => m.target_type === "space" && m.target_id === spaceId);
  const base: MoveBase = {
    ...SPACE_POSE,
    gain_db: sp.gain_db,
    mode: "speakers",
    speaker_levels: sp.speaker_levels as MoveBase["speaker_levels"],
  };
  const keys: SpaceKeyframe[] = [];
  for (const move of on) {
    const others = on.filter((o) => o.id !== move.id);
    const gen = [
      ...generateMoveKeyframes(move, base, bpm),
      ...(handMade ? [] : restKeys(move, base, others, bpm)),
    ];
    for (const k of gen) keys.push({ ...k, id: newId(), space_id: sp.id, user_id: sp.user_id });
  }
  return { ...s, spaceKeyframes: [...kept, ...keys] };
}

/** Regenerate the move keyframes of whatever a move drives: its target and, for an element, the linked partner. */
function rebuildMoveTargets(
  s: Scene,
  move: Pick<Move, "target_type" | "target_id">,
  bpm: number,
  newId: () => string,
): Scene {
  if (move.target_type === "space") return rebuildSpaceMoves(s, move.target_id, bpm, newId);
  const el = s.elements.find((e) => e.id === move.target_id);
  if (!el) return s;
  let next = rebuildElementMoves(s, el.id, bpm, newId);
  if (el.linked_element_id) next = rebuildElementMoves(next, el.linked_element_id, bpm, newId);
  return next;
}

/**
 * Add or replace a move and regenerate the keyframes of its target (every move on that target, so the rest
 * keys between moves stay right). A point-mode element's linked partner gets the same move mirrored across x=0.
 */
export function applyMove(s: Scene, move: Move, bpm: number, newId: () => string): Scene {
  const exists =
    move.target_type === "element"
      ? s.elements.some((e) => e.id === move.target_id)
      : (s.spaces ?? []).some((x) => x.id === move.target_id);
  if (!exists) return s;
  const moves = [...(s.moves ?? []).filter((m) => m.id !== move.id), move];
  return rebuildMoveTargets({ ...s, moves }, move, bpm, newId);
}

/** Delete a move and its keyframes; the other moves on the same target get their rest keys back. */
export function deleteMove(s: Scene, id: string, bpm: number, newId: () => string): Scene {
  const move = (s.moves ?? []).find((m) => m.id === id);
  const next: Scene = {
    ...s,
    moves: (s.moves ?? []).filter((m) => m.id !== id),
    keyframes: s.keyframes.filter((k) => k.move_id !== id),
    spaceKeyframes: (s.spaceKeyframes ?? []).filter((k) => k.move_id !== id),
  };
  return move ? rebuildMoveTargets(next, move, bpm, newId) : next;
}
