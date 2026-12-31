"""Writes a Dolby Atmos master file set: NAME.atmos, NAME.atmos.metadata, NAME.atmos.audio.

This is the set the Dolby Atmos Renderer records and opens. The two text files are YAML, the audio
is one interleaved 24-bit CAF: tracks 0-9 are the 7.1.2 bed, every object follows with its own ID.
"""
from __future__ import annotations

from pathlib import Path

import soundfile as sf

from . import __version__
from .audio import Stems
from .layout import BED_ORDER, Layout
from .motion import position_events


def _f(v: float) -> str:
    return f"{v:.6f}".rstrip("0").rstrip(".") if "." in f"{v:.6f}" else f"{v}"


def write_damf(layout: Layout, out_dir: Path, name: str, progress=None) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    stems = Stems(layout)
    sr, total = layout.sample_rate, stems.total
    objects = layout.objects
    n_bed = len(BED_ORDER)
    root = out_dir / f"{name}.atmos"
    meta = out_dir / f"{name}.atmos.metadata"
    audio = out_dir / f"{name}.atmos.audio"

    lines = [
        "version: 0.5.1",
        "presentations:",
        "  - type: home",
        "    simplified: false",
        f"    metadata: {meta.name}",
        f"    audio: {audio.name}",
        "    offset: 0.0",
        "    ffoa: 0.0",
        "    fps: 24",
        "    scBedConfiguration: [3]",
        "    creationTool: Stem to Atmos Engine",
        f"    creationToolVersion: {__version__}",
        "    bedInstances:",
        "      - channels:",
    ]
    for i, ch in enumerate(BED_ORDER):
        lines += [f"          - channel: {ch}", f"            ID: {i}"]
    lines.append("    objects:")
    for i in range(len(objects)):
        lines.append(f"      - ID: {n_bed + i}")
    root.write_text("\n".join(lines) + "\n")

    m = [f"sampleRate: {sr}", "events:"]
    timeline = []
    for i, el in enumerate(objects):
        for n, ev in enumerate(position_events(el, sr, total)):
            timeline.append((ev.sample, n_bed + i, n, ev, el))
    timeline.sort(key=lambda t: (t[0], t[1]))
    for sample, oid, n, ev, el in timeline:
        m += [
            f"  - ID: {oid}",
            f"    samplePos: {sample}",
        ]
        if n == 0:
            m.append("    active: true")
        m.append(f"    pos: [{_f(ev.x)}, {_f(ev.y)}, {_f(ev.z)}]")
        if n == 0:
            m += ["    snap: false", "    elevation: true", "    zones: all"]
        m.append(f"    size: {_f(ev.size)}")
        if n == 0:
            m += ["    decorr: 0", "    importance: 1", "    gain: 1"]
        m.append(f"    rampLength: {ev.ramp}")
        if n == 0:
            m += [
                "    trimBypass: false",
                "    headTrackMode: undefined",
                f"    binauralRenderMode: {el.binaural_mode}",
            ]
    meta.write_text("\n".join(m) + "\n")

    with sf.SoundFile(str(audio), "w", samplerate=sr, channels=n_bed + len(objects), format="CAF", subtype="PCM_24") as f:
        for start, block in stems.blocks():
            f.write(block)
            if progress:
                progress((start + len(block)) / total)
    stems.close()
    return {
        "files": [str(root), str(meta), str(audio)],
        "tracks": n_bed + len(objects),
        "objects": len(objects),
        "samples": total,
        "seconds": total / sr,
        "events": len(timeline),
    }
