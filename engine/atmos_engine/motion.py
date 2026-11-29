"""Turns an element's keyframes into what the two master formats need.

Position and size travel as metadata: a list of events (sample, target state, ramp length).
Gain is applied to the audio itself, so the level you set is the level in the file whichever
renderer plays it.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .layout import Element

# A long move is cut into ramps no longer than this, so every renderer follows the same line.
MAX_RAMP_S = 0.1


@dataclass
class Event:
    sample: int
    x: float
    y: float
    z: float
    size: float
    ramp: int  # samples taken to reach this state, starting at `sample`


def _points(el: Element, sr: int):
    """(sample, state, gain_db, interp) from time 0. Same rule as the interface (interp.ts poseAt):
    no keyframes -> the base pose; with keyframes the base pose is not used, the first keyframe is
    held from 0 until its own time, and the last is held to the end."""
    keys = sorted(el.keyframes, key=lambda k: k.time_s)
    if not keys:
        return [(0, (el.x, el.y, el.z, el.size), el.gain_db, "jump")]
    first = keys[0]
    pts = [(0, (first.x, first.y, first.z, first.size), first.gain_db, "jump")]
    for k in keys:
        s = int(round(k.time_s * sr))
        p = (s, (k.x, k.y, k.z, k.size), k.gain_db, k.interp)
        if s <= 0:
            pts[0] = (0, p[1], p[2], "jump")
        elif s == pts[-1][0]:
            pts[-1] = p
        else:
            pts.append(p)
    return pts


def position_events(el: Element, sr: int, total: int) -> list[Event]:
    pts = _points(el, sr)
    events = [Event(0, *pts[0][1], ramp=0)]

    def add(sample, state, ramp):
        if sample >= total:
            return
        if sample <= events[-1].sample:  # two events cannot share a sample
            shift = events[-1].sample + 1 - sample
            sample += shift
            ramp = max(0, ramp - shift)
        events.append(Event(sample, *state, ramp=min(ramp, total - sample)))

    max_ramp = max(1, int(MAX_RAMP_S * sr))
    for (s0, a, _, _), (s1, b, _, interp) in zip(pts, pts[1:]):
        if a == b:
            continue
        if interp == "jump" or s1 - s0 <= 1:
            add(s1, b, 0)
            continue
        steps = -(-(s1 - s0) // max_ramp)
        for i in range(steps):
            start = s0 + (s1 - s0) * i // steps
            end = s0 + (s1 - s0) * (i + 1) // steps
            t = (i + 1) / steps
            target = tuple(av + (bv - av) * t for av, bv in zip(a, b))
            add(start, target, end - start)
    return events


def gain_curve(el: Element, sr: int, start: int, frames: int) -> np.ndarray | float:
    """Linear gain for samples start..start+frames. A plain float when it does not change."""
    pts = _points(el, sr)
    if len(pts) == 1 or all(p[2] == pts[0][2] for p in pts):
        return float(10 ** (pts[0][2] / 20))
    xs, ys = [0], [pts[0][2]]
    for (s0, _, g0, _), (s1, _, g1, interp) in zip(pts, pts[1:]):
        if interp == "jump" and s1 - 1 > xs[-1]:
            xs.append(s1 - 1)
            ys.append(g0)
        xs.append(s1)
        ys.append(g1)
    idx = np.arange(start, start + frames)
    return (10 ** (np.interp(idx, xs, ys) / 20)).astype(np.float32)
