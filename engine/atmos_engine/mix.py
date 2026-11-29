"""Turns an "atmos-layout/2" (what the interface saves) into the tracks of an Atmos master.

The interface lets a sound sit in the room two ways, and the master has two kinds of track, so:

  a 'point' sound      -> its own object track; position, size and moves travel as metadata
  a 'speakers' sound   -> mixed into fixed speaker feeds: the 7.1.2 bed channels where the bed has that
                          speaker (L R C Lss Rss Lrs Rrs), and one pinned object per other speaker
                          (Lw Rw Ltf Rtf Ltm Rtm Ltr Rtr). Any number of footprint sounds share them.
  Sub knob             -> a low-passed copy into the LFE channel
  a Space (reverb)     -> the owner's plug-in run once per zone on a decorrelated copy of the sends,
                          returned to the same speaker feeds

Per sound, in this order: plug-in rack, Tone (EQ, compressor), level, then Sub / sends / placement.

The result is written as plain WAV files in a work folder plus an "atmos-layout/1" that points at them,
which the two master writers already understand.
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

from .layout import BED_ORDER
from .spaces import ZONES, decorrelator

# room position of every speaker of the interface's 9.1.6 map (SUB has none)
SPEAKERS = {
    "L": (-1, 1, 0), "R": (1, 1, 0), "C": (0, 1, 0),
    "Lw": (-1, 0.5, 0), "Rw": (1, 0.5, 0), "Lss": (-1, 0, 0), "Rss": (1, 0, 0), "Lrs": (-1, -1, 0), "Rrs": (1, -1, 0),
    "Ltf": (-1, 1, 1), "Rtf": (1, 1, 1), "Ltm": (-1, 0, 1), "Rtm": (1, 0, 1), "Ltr": (-1, -1, 1), "Rtr": (1, -1, 1),
}
BED_SPEAKERS = ("L", "R", "C", "Lss", "Rss", "Lrs", "Rrs")  # carried by the bed channel of the same name
SUB_HZ = 120.0
VST3_DIRS = [Path("/Library/Audio/Plug-Ins/VST3"), Path.home() / "Library/Audio/Plug-Ins/VST3"]


class MixError(ValueError):
    """A problem the owner can fix (missing stem, plug-in that will not load...). The message is shown to them."""


def _side(spk: str) -> str:
    return "both" if spk in ("C", "SUB") else ("L" if spk.startswith("L") else "R")


def _db(db: float) -> float:
    return 0.0 if db <= -60 else 10 ** (db / 20)


def _curve(points: list[tuple[int, float, str]], total: int):
    """points = (sample, value, interp), time-sorted. Hold before the first and after the last; the
    incoming point's interp decides its segment. Returns a float when it never changes."""
    if not points:
        return None
    if all(p[1] == points[0][1] for p in points):
        return float(points[0][1])
    xs, ys = [0], [points[0][1]]
    for (s0, v0, _), (s1, v1, interp) in zip(points, points[1:]):
        if s1 <= xs[-1]:
            ys[-1] = v1
            continue
        if interp == "jump" and s1 - 1 > xs[-1]:
            xs.append(s1 - 1)
            ys.append(v0)
        xs.append(s1)
        ys.append(v1)
    return np.interp(np.arange(total), xs, ys).astype(np.float32)


def _points(base: float, keys: list[dict], get, sr: int) -> list[tuple[int, float, str]]:
    keys = sorted(keys, key=lambda k: k["time_s"])
    if not keys:
        return [(0, float(base), "jump")]
    pts = [(0, float(get(keys[0])), "jump")]
    for k in keys:
        s = int(round(k["time_s"] * sr))
        if s <= 0:
            pts[0] = (0, float(get(k)), "jump")
        else:
            pts.append((s, float(get(k)), k.get("interp", "linear")))
    return pts


def _level_curves(base: dict, keys: list[dict], sr: int, total: int) -> dict:
    """speaker -> float or array, from the footprint and any keyframes that carry speaker_levels."""
    keys = [k for k in keys if k.get("speaker_levels")]
    ids = set(base) | {s for k in keys for s in k["speaker_levels"]}
    out = {}
    for spk in ids:
        c = _curve(_points(base.get(spk, 0.0), keys, lambda k, spk=spk: k["speaker_levels"].get(spk, 0.0), sr), total)
        if isinstance(c, np.ndarray) or (c or 0) > 0:
            out[spk] = c
    return out


def find_plugin(plugin_id: str) -> Path:
    """A plug-in id is the name of its .vst3 bundle, or a full path."""
    p = Path(plugin_id)
    if p.is_absolute() and p.exists():
        return p
    for d in VST3_DIRS:
        for cand in (d / f"{plugin_id}.vst3", d / plugin_id):
            if cand.exists():
                return cand
    raise MixError(f"plug-in {plugin_id!r} is not installed on this Mac (looked in {', '.join(map(str, VST3_DIRS))})")


def _load(insert: dict, force_wet: bool = False):
    from pedalboard import load_plugin

    pid = insert["plugin_id"]
    try:
        plug = load_plugin(str(find_plugin(pid)))
    except MixError:
        raise
    except Exception as e:  # a plug-in that will not start must stop the render, not vanish from the mix
        raise MixError(f"plug-in {insert.get('name') or pid!r} could not be loaded: {e}") from e
    params = dict(insert.get("params") or {})
    for name, value in params.items():
        if name in plug.parameters:
            plug.parameters[name].raw_value = float(min(1.0, max(0.0, value)))
    if force_wet:  # a reverb on a send must return only the reverb
        for name in ("mix", "dry_wet", "wet_dry", "wet"):
            if name in plug.parameters and name not in params:
                plug.parameters[name].raw_value = 1.0
    return plug


def _chain(inserts: list[dict]):
    from pedalboard import Pedalboard

    return Pedalboard([_load(i) for i in inserts or [] if not i.get("bypass")])


def _tone(fx: dict):
    from pedalboard import Compressor, Gain, HighpassFilter, HighShelfFilter, LowShelfFilter, PeakFilter, Pedalboard

    eq, comp, units = (fx or {}).get("eq") or {}, (fx or {}).get("comp") or {}, []
    if eq.get("low_cut_hz", 20) > 20:
        units += [HighpassFilter(float(eq["low_cut_hz"])), HighpassFilter(float(eq["low_cut_hz"]))]
    for key, cls in (("low_shelf", LowShelfFilter), ("bell1", PeakFilter), ("bell2", PeakFilter), ("high_shelf", HighShelfFilter)):
        band = eq.get(key) or {}
        if abs(band.get("db", 0)) > 0.01:
            units.append(cls(float(band["hz"]), float(band["db"]), float(band.get("q") or 0.7071)))
    if comp.get("on"):
        units.append(Compressor(float(comp.get("threshold_db", -18)), float(comp.get("ratio", 2)), float(comp.get("attack_ms", 10)), float(comp.get("release_ms", 120))))
        if abs(comp.get("makeup_db", 0)) > 0.01:
            units.append(Gain(float(comp["makeup_db"])))
    return Pedalboard(units)


def _run(board, x: np.ndarray, sr: int, stereo: bool = False) -> np.ndarray:
    """x mono [n] (or stereo [2, n] with stereo=True) through a Pedalboard; same shape back."""
    if len(board) == 0:
        return x
    if stereo:
        return board(x.astype(np.float32), sr, reset=True)[:, : x.shape[1]].astype(np.float32)
    y = board(np.stack([x, x]).astype(np.float32), sr, reset=True)
    return y[:, : len(x)].mean(axis=0).astype(np.float32)


class _Stems:
    """Reads one mono channel of a stem at a time; keeps only the last file open in memory."""

    def __init__(self, folder: Path, sr: int):
        self.folder, self.sr, self._name, self._data = folder, sr, None, None

    def path(self, name: str) -> Path:
        p = Path(name)
        return p if p.is_absolute() else self.folder / p

    def frames(self, name: str) -> int:
        p = self.path(name)
        if not p.exists():
            raise MixError(f"stem not found: {p}")
        info = sf.info(str(p))
        if info.samplerate != self.sr:
            raise MixError(f"{p.name} is {info.samplerate} Hz, the song is {self.sr} Hz. Export every stem at the song's sample rate.")
        return info.frames

    def mono(self, name: str, channel: str, total: int) -> np.ndarray:
        if name != self._name:
            self._data, _ = sf.read(str(self.path(name)), dtype="float32", always_2d=True)
            self._name = name
        d = self._data
        x = d[:, 0] if d.shape[1] == 1 or channel == "L" else d[:, 1] if channel == "R" else d[:, :2].sum(axis=1) * 0.7071
        return np.pad(x, (0, total - len(x))) if len(x) < total else x[:total].copy()


def compile_layout(data: dict, work: Path, log=print) -> tuple[dict, dict]:
    """Returns (an atmos-layout/1 dict whose stems are files in `work`, a report)."""
    if data.get("schema") not in ("atmos-layout/1", "atmos-layout/2"):
        raise MixError(f"layout schema is {data.get('schema')!r}; this engine reads atmos-layout/1 and /2")
    song = data["song"]
    sr = int(song.get("sample_rate") or 48000)
    work = work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    stems = _Stems(Path(song.get("stems_folder") or "."), sr)
    elements = [e for e in data.get("elements", []) if not e.get("mute") and e.get("stem_file")]
    skipped = [e.get("name") for e in data.get("elements", []) if not e.get("mute") and not e.get("stem_file")]
    if not elements:
        raise MixError("nothing to render: no unmuted sound has a stem")
    total = max(stems.frames(e["stem_file"]) for e in elements)
    spaces = {s["id"]: s for s in data.get("spaces", []) if not s.get("mute")}

    lp = signal.butter(4, SUB_HZ, "low", fs=sr, output="sos")
    hp = signal.butter(4, SUB_HZ, "high", fs=sr, output="sos")
    feeds: dict[str, np.ndarray] = {}  # bed channel or speaker id -> audio
    space_in = {sid: np.zeros((2, total), np.float32) for sid in spaces}
    out_elements, report = [], {"objects": 0, "footprint_sounds": 0, "sub_sends": 0, "spaces": [], "skipped_no_stem": skipped, "warnings": []}

    def feed(key: str, x):
        if key not in feeds:
            feeds[key] = np.zeros(total, np.float32)
        feeds[key] += x

    def to_speaker(spk: str, x):
        if spk == "SUB":
            feed("LFE", signal.sosfilt(lp, x).astype(np.float32))
        elif spk in BED_SPEAKERS:
            feed(spk, x)
        elif spk in SPEAKERS:
            feed("spk:" + spk, x)

    for n, e in enumerate(elements):
        name = e.get("name") or e["stem_file"]
        log(f"sound {n + 1}/{len(elements)}: {name}")
        ch = e.get("stem_channel") or "mono"
        keys = e.get("keyframes") or []
        x = stems.mono(e["stem_file"], ch, total)
        x = _run(_chain(e.get("inserts")), x, sr)
        x = _run(_tone(e.get("fx")), x, sr)
        gain = _curve([(s, _db(v), i) for s, v, i in _points(e.get("gain_db", 0.0), keys, lambda k: k["gain_db"], sr)], total)
        post = (x * gain).astype(np.float32)  # after the fader: what Sub, sends and footprints hear

        sub = float(e.get("sub_send") or 0)
        if sub > 0:
            feed("LFE", (signal.sosfilt(lp, post) * sub).astype(np.float32))
            report["sub_sends"] += 1
        if not e.get("keep_in_mains", True):
            x = signal.sosfilt(hp, x).astype(np.float32)
            post = (x * gain).astype(np.float32)
        for send in e.get("sends") or []:
            if send["space_id"] in space_in and send.get("amount", 0) > 0:
                a = float(send["amount"])
                if ch == "L":
                    space_in[send["space_id"]][0] += post * a
                elif ch == "R":
                    space_in[send["space_id"]][1] += post * a
                else:
                    space_in[send["space_id"]] += post * (a * 0.7071)

        if e.get("kind") == "bed":
            if e.get("bed_channel") not in BED_ORDER:
                raise MixError(f"{name}: bed channel {e.get('bed_channel')!r}")
            feed(e["bed_channel"], post)
        elif (e.get("mode") or "point") == "speakers":
            levels = _level_curves(e.get("speaker_levels") or {}, keys, sr, total)
            if ch in ("L", "R"):  # one side of a stereo stem feeds its own side; C and SUB get both
                levels = {s: (v * 0.7071 if _side(s) == "both" else v) for s, v in levels.items() if _side(s) in ("both", ch)}
            room = {s: v for s, v in levels.items() if s in SPEAKERS}
            if not room and "SUB" not in levels:
                report["warnings"].append(f"{name}: no speaker is switched on, so it is silent")
                continue
            # the footprint sets the balance between speakers; the level of the whole stays the sound's own
            norm = np.sqrt(sum(np.square(v) for v in room.values())) if room else 1.0
            norm = np.where(norm > 1e-6, norm, 1.0) if isinstance(norm, np.ndarray) else (norm or 1.0)
            d = float(e.get("diffuse") or 0)
            for i, (spk, v) in enumerate(sorted(room.items())):
                sig = post
                if d > 0:
                    wet = signal.oaconvolve(post, decorrelator(sr, seed=500 + i))[:total].astype(np.float32)
                    sig = post * math.cos(d * math.pi / 2) + wet * math.sin(d * math.pi / 2)
                to_speaker(spk, (sig * (v / norm)).astype(np.float32))
            if "SUB" in levels:
                to_speaker("SUB", (post * levels["SUB"]).astype(np.float32))
            report["footprint_sounds"] += 1
        else:
            path = work / f"obj_{n:03d}.wav"
            sf.write(str(path), x, sr, subtype="FLOAT")
            out_elements.append({
                "id": e.get("id") or name, "name": name, "kind": "object", "bed_channel": None, "stem_file": str(path), "stem_channel": "mono",
                "x": e.get("x", 0), "y": e.get("y", 1), "z": e.get("z", 0), "size": e.get("size", 0), "gain_db": e.get("gain_db", 0),
                "mute": False, "binaural_mode": e.get("binaural_mode") or "mid",
                "keyframes": [{k2: k[k2] for k2 in ("time_s", "x", "y", "z", "size", "gain_db", "interp")} for k in keys],
            })
            report["objects"] += 1

    for sid, sp in spaces.items():
        send = space_in[sid]
        if not np.any(send):
            continue
        log(f"space: {sp.get('name')}")
        levels = _level_curves(sp.get("speaker_levels") or {}, sp.get("keyframes") or [], sr, total)
        g = _db(float(sp.get("gain_db", 0)))
        travel = float(sp.get("tail_travel", 0.3))
        used = []
        for z, (zone, (left, right, delay_ms)) in enumerate(ZONES.items()):
            wanted = [s for s in (left, right) if s in levels] + (["C", "SUB"] if zone == "front" else [])
            if not any(s in levels for s in wanted):
                continue
            fed = send if zone == "front" else np.stack([signal.oaconvolve(c, decorrelator(sr, seed=101 + z))[:total] for c in send]).astype(np.float32)
            if sp.get("plugin_id", "builtin.room") == "builtin.room":
                from pedalboard import Pedalboard, Reverb

                p = sp.get("params") or {}
                units = [Reverb(room_size=float(p.get("size", 0.6)), damping=float(p.get("damping", 0.5)), wet_level=1.0, dry_level=0.0, width=1.0)]
            else:
                units = [_load({"plugin_id": sp["plugin_id"], "name": sp.get("name"), "params": sp.get("params")}, force_wet=True)]
            from pedalboard import Pedalboard

            board = Pedalboard(units + [_load(i) for i in sp.get("inserts") or [] if not i.get("bypass")])
            y = _run(board, fed, sr, stereo=True)
            delay = int(delay_ms * travel * sr / 1000)
            if delay:
                y = np.pad(y, ((0, 0), (delay, 0)))[:, :total]
            for spk, sig in ((left, y[0]), (right, y[1])):
                if spk in levels:
                    to_speaker(spk, (sig * (levels[spk] * g)).astype(np.float32))
            if zone == "front":
                for spk in ("C", "SUB"):
                    if spk in levels:
                        to_speaker(spk, ((y[0] + y[1]) * 0.7071 * (levels[spk] * g)).astype(np.float32))
            used.append(zone)
        report["spaces"].append({"name": sp.get("name"), "plugin": sp.get("plugin_id"), "zones": used})

    peaks = {}
    for key, x in sorted(feeds.items()):
        peak = float(np.abs(x).max())
        if peak <= 1e-7:
            continue
        peaks[key] = round(20 * math.log10(peak), 2)
        path = work / f"feed_{key.replace(':', '_')}.wav"
        sf.write(str(path), x, sr, subtype="FLOAT")
        base = {"stem_file": str(path), "stem_channel": "mono", "size": 0, "gain_db": 0, "mute": False, "binaural_mode": "mid", "keyframes": []}
        if key.startswith("spk:"):
            px, py, pz = SPEAKERS[key[4:]]
            out_elements.append({**base, "id": key, "name": f"Speaker {key[4:]}", "kind": "object", "bed_channel": None, "x": px, "y": py, "z": pz})
        else:
            out_elements.append({**base, "id": "bed:" + key, "name": f"Bed {key}", "kind": "bed", "bed_channel": key, "x": 0, "y": 1, "z": 0})
    report["feed_peaks_dbfs"] = peaks
    report["lfe_used"] = "LFE" in peaks

    fx = song.get("master_fx") or {}
    if fx.get("limiter_on"):
        # one fixed trim for every track, so the balance is untouched. It looks at each track on its own:
        # it is not a true-peak guarantee for a speaker playback, which only a re-render can measure.
        worst = max([p for p in peaks.values()] + [20 * math.log10(max(1e-9, float(np.abs(sf.read(e["stem_file"], dtype="float32")[0]).max()))) + max([e["gain_db"]] + [k["gain_db"] for k in e["keyframes"]]) for e in out_elements if e["kind"] == "object" and not e["id"].startswith("spk:")] or [-120])
        trim = min(0.0, float(fx.get("ceiling_dbtp", -1)) - worst)
        report["safety_trim_db"] = round(trim, 2)
        if trim < 0:
            for e in out_elements:
                e["gain_db"] = max(-60.0, e["gain_db"] + trim)
                for k in e["keyframes"]:
                    k["gain_db"] = max(-60.0, k["gain_db"] + trim)
    if song.get("master_inserts"):
        report["warnings"].append("master plug-ins were NOT applied: an Atmos master has no single mix bus for a stereo plug-in to sit on")

    order = {"bed": 0, "object": 1}
    out_elements.sort(key=lambda e: (order[e["kind"]], not e["id"].startswith("spk:")))
    layout = {"schema": "atmos-layout/1", "song": {**{k: song.get(k) for k in ("id", "title", "artist", "output_folder", "stereo_reference_path")}, "sample_rate": sr, "bed_format": "7.1.2", "stems_folder": str(work)}, "elements": out_elements}
    report["master_objects"] = sum(1 for e in out_elements if e["kind"] == "object")
    report["seconds"] = round(total / sr, 3)
    return layout, report
