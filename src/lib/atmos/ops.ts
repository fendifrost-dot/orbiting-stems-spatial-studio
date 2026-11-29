import { poseAt } from "./interp";
import { clampPose, type Element, type Keyframe, type Pose } from "./types";

export interface Scene {
  elements: Element[];
  keyframes: Keyframe[];
}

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
    next = editPose(next, id, clampPose({ ...p0, ...patch }) as Pose, { ...opts, mirror });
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
