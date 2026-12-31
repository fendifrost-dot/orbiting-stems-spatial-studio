"""Command line.

  python -m atmos_engine.cli test-song DIR        make a 20 s song with known sounds in known places
  python -m atmos_engine.cli render LAYOUT.json   write NAME.atmos (the set) and NAME_adm.wav
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

from .adm import write_adm_bwf
from .damf import write_damf
from .layout import load_layout, parse_layout
from .mix import SPEAKERS, compile_layout, find_plugin


def _name(title: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", title).strip("_") or "master"


def render_layout(data: dict, out: Path | None = None, adm: bool = True, sample_notation: bool = True, log=print, progress=None) -> dict:
    """Renders a layout dict (schema 1 or 2) to NAME.atmos (+ .metadata, .audio) and NAME_adm.wav."""
    out = Path(out) if out else Path(data["song"].get("output_folder") or ".")
    name = _name(data["song"].get("title") or "master")
    result = {}
    if data.get("schema") == "atmos-layout/2":
        data, result["mix"] = compile_layout(data, out / f".work_{name}", log=log)
    layout = parse_layout(data)
    half = (lambda f: progress(f / 2)) if progress else None
    result["damf"] = write_damf(layout, out, name, progress=half)
    if adm:
        result["adm"] = write_adm_bwf(layout, out / f"{name}_adm.wav", sample_notation=sample_notation, progress=(lambda f: progress(0.5 + f / 2)) if progress else None)
    return result


def render(args) -> int:
    data = json.loads(Path(args.layout).read_text())
    print(json.dumps(render_layout(data, args.out, adm=not args.no_adm, sample_notation=not args.decimal_times), indent=2))
    return 0


def test_song(args) -> int:
    """Sounds you can name by ear, so a wrong channel or a wrong position is obvious on playback."""
    d = Path(args.dir)
    stems = d / "stems"
    stems.mkdir(parents=True, exist_ok=True)
    sr, secs = 48000, 20
    t = np.arange(sr * secs) / sr
    rng = np.random.default_rng(7)

    def beeps(freq, every, length=0.12, offset=0.0):
        gate = ((t - offset) % every) < length
        return 0.25 * np.sin(2 * np.pi * freq * t) * gate

    noise = rng.standard_normal(len(t))
    noise = np.convolve(noise, np.ones(8) / 8, mode="same") * 0.2
    files = {
        "BED_STEREO.wav": np.stack([beeps(220, 1.0), beeps(330, 1.0, offset=0.5)], axis=1),
        "SUB.wav": 0.25 * np.sin(2 * np.pi * 50 * t) * (((t % 4.0) < 0.5)),
        "CENTER_VOX.wav": beeps(440, 0.5, 0.2),
        "TOP_LEFT_FRONT.wav": beeps(880, 0.75, 0.08),
        "CIRCLE_NOISE.wav": noise,
        "REAR_RIGHT.wav": beeps(660, 1.5, 0.3, offset=0.25),
    }
    for name, data in files.items():
        sf.write(str(stems / name), data.astype(np.float32), sr, subtype="PCM_24")

    circle = [
        {"time_s": s, "x": round(float(np.sin(a)), 4), "y": round(float(np.cos(a)), 4), "z": 0.0 if s < 10 else 1.0, "size": 0.0, "gain_db": 0.0, "interp": "linear"}
        for s, a in ((s, 2 * np.pi * s / 10) for s in np.arange(0.0, 20.01, 1.25))
    ]

    def el(name, kind, file, ch="mono", bed=None, x=0.0, y=1.0, z=0.0, size=0.0, gain=0.0, kf=None):
        return {"id": name, "name": name, "kind": kind, "bed_channel": bed, "stem_file": file, "stem_channel": ch, "x": x, "y": y, "z": z, "size": size, "gain_db": gain, "mute": False, "binaural_mode": "mid", "linked_element_id": None, "keyframes": kf or []}

    layout = {
        "schema": "atmos-layout/1",
        "song": {"id": "test", "title": "Engine Test Song", "artist": "test", "sample_rate": sr, "bed_format": "7.1.2", "stems_folder": str(stems), "output_folder": str(d / "out"), "stereo_reference_path": None},
        "elements": [
            el("Bed L", "bed", "BED_STEREO.wav", "L", "L"),
            el("Bed R", "bed", "BED_STEREO.wav", "R", "R"),
            el("Sub", "bed", "SUB.wav", bed="LFE"),
            el("Center vox", "object", "CENTER_VOX.wav", x=0.0, y=1.0, z=0.0),
            el("Top left front", "object", "TOP_LEFT_FRONT.wav", x=-1.0, y=1.0, z=1.0),
            el("Circle noise", "object", "CIRCLE_NOISE.wav", x=0.0, y=1.0, z=0.0, kf=circle),
            el("Rear right", "object", "REAR_RIGHT.wav", x=1.0, y=-1.0, z=0.0, size=0.2),
        ],
    }
    path = d / "layout.json"
    path.write_text(json.dumps(layout, indent=2))
    print(path)
    return 0


def test_song2(args) -> int:
    """The same sounds as test-song, placed the way the interface's version 2 layout places them."""
    test_song(args)
    d = Path(args.dir)
    v1 = json.loads((d / "layout.json").read_text())
    by = {e["name"]: e for e in v1["elements"]}
    extra = {"mode": "point", "speaker_levels": {}, "diffuse": 0, "sub_send": 0, "keep_in_mains": True, "fx": {}, "sends": [], "inserts": []}
    els = [{**extra, **e} for e in v1["elements"]]
    by = {e["name"]: e for e in els}
    by["Sub"].update(kind="object", bed_channel=None, x=0.0, y=1.0, sub_send=0.8, keep_in_mains=False)
    by["Center vox"].update(sends=[{"space_id": "plate", "amount": 0.5}], fx={"eq": {"low_cut_hz": 80, "bell2": {"hz": 3000, "db": 3, "q": 1}}, "comp": {"on": True, "threshold_db": -20, "ratio": 3, "attack_ms": 10, "release_ms": 120, "makeup_db": 2}})
    by["Top left front"].update(mode="speakers", speaker_levels={"Ltf": 1})
    by["Rear right"].update(mode="speakers", speaker_levels={"Lrs": 0.5, "Rrs": 1, "Ltr": 0.5, "Rtr": 1}, diffuse=0.5)
    try:
        find_plugin("ValhallaVintageVerb")
        plugin, params = "ValhallaVintageVerb", {"decay": 0.45}
    except ValueError:
        plugin, params = "builtin.room", {"size": 0.7}
    levels = {s: 0.8 for s in SPEAKERS if s not in ("L", "R", "C")}
    space = {"id": "plate", "name": "Vocal plate", "plugin_id": plugin, "params": params, "inserts": [], "speaker_levels": levels, "tail_travel": 0.5, "gain_db": 0, "mute": False, "keyframes": []}
    v2 = {"schema": "atmos-layout/2", "speaker_layout": "9.1.6", "song": {**v1["song"], "title": "Engine Test Song 2", "bpm": 120, "sections": [], "master_fx": {"limiter_on": True, "ceiling_dbtp": -1}, "master_inserts": []}, "elements": els, "spaces": [space], "monitor": None}
    path = d / "layout2.json"
    path.write_text(json.dumps(v2, indent=2))
    print(path)
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="atmos_engine")
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("render")
    r.add_argument("layout")
    r.add_argument("--out")
    r.add_argument("--no-adm", action="store_true")
    r.add_argument("--decimal-times", action="store_true", help="write ADM times as hh:mm:ss.fffff instead of sample counts")
    r.set_defaults(fn=render)
    s = sub.add_parser("test-song")
    s.add_argument("dir")
    s.set_defaults(fn=test_song)
    s2 = sub.add_parser("test-song2")
    s2.add_argument("dir")
    s2.set_defaults(fn=test_song2)
    args = p.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
