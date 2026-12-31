"""The layout: what the interface hands the engine (schema "atmos-layout/1").

Room coordinates, the same everywhere:
  x  -1 left wall   .. +1 right wall
  y  -1 back wall   .. +1 front wall
  z   0 ear level   ..  1 ceiling
  size 0..1, gain_db -60..+12, times in seconds from the start of the song.

An element's own x/y/z/size/gain_db is its state at time 0. Keyframes change it later:
'linear' ramps from the previous state to the keyframe, 'jump' holds and snaps at the keyframe.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

SCHEMA = "atmos-layout/1"

# Track order of the 7.1.2 bed, as the Dolby Atmos Renderer numbers its inputs 1-10.
BED_ORDER = ["L", "R", "C", "LFE", "Lss", "Rss", "Lrs", "Rrs", "Lts", "Rts"]
MAX_OBJECTS = 118
BINAURAL_MODES = ("off", "near", "mid", "far")


def _clamp(v, lo, hi):
    return max(lo, min(hi, float(v)))


@dataclass
class Keyframe:
    time_s: float
    x: float
    y: float
    z: float
    size: float
    gain_db: float
    interp: str = "linear"


@dataclass
class Element:
    id: str
    name: str
    kind: str  # 'object' | 'bed'
    stem_file: str
    stem_channel: str = "mono"  # 'mono' | 'L' | 'R'
    bed_channel: str | None = None
    x: float = 0.0
    y: float = 1.0
    z: float = 0.0
    size: float = 0.0
    gain_db: float = 0.0
    mute: bool = False
    binaural_mode: str = "mid"
    keyframes: list[Keyframe] = field(default_factory=list)


@dataclass
class Layout:
    title: str
    artist: str
    sample_rate: int
    stems_folder: Path
    output_folder: Path
    elements: list[Element]

    @property
    def objects(self) -> list[Element]:
        return [e for e in self.elements if e.kind == "object" and not e.mute]

    @property
    def beds(self) -> list[Element]:
        return [e for e in self.elements if e.kind == "bed" and not e.mute]


def _state(d: dict) -> dict:
    return dict(
        x=_clamp(d.get("x", 0), -1, 1),
        y=_clamp(d.get("y", 1), -1, 1),
        z=_clamp(d.get("z", 0), 0, 1),
        size=_clamp(d.get("size", 0), 0, 1),
        gain_db=_clamp(d.get("gain_db", 0), -60, 12),
    )


def parse_layout(data: dict) -> Layout:
    if data.get("schema") != SCHEMA:
        raise ValueError(f"layout schema is {data.get('schema')!r}, this engine reads {SCHEMA!r}")
    song = data["song"]
    elements: list[Element] = []
    for raw in data.get("elements", []):
        kind = raw.get("kind")
        if kind not in ("object", "bed"):
            raise ValueError(f"element {raw.get('name')!r}: kind must be 'object' or 'bed', got {kind!r}")
        if kind == "bed" and raw.get("bed_channel") not in BED_ORDER:
            raise ValueError(f"element {raw.get('name')!r}: bed_channel {raw.get('bed_channel')!r} is not one of {BED_ORDER}")
        mode = raw.get("binaural_mode") or "mid"
        if mode not in BINAURAL_MODES:
            raise ValueError(f"element {raw.get('name')!r}: binaural_mode {mode!r}")
        kfs = []
        for k in raw.get("keyframes") or []:
            interp = k.get("interp", "linear")
            if interp not in ("linear", "jump"):
                raise ValueError(f"element {raw.get('name')!r}: keyframe interp {interp!r}")
            kfs.append(Keyframe(time_s=max(0.0, float(k["time_s"])), interp=interp, **_state(k)))
        kfs.sort(key=lambda k: k.time_s)
        elements.append(
            Element(
                id=str(raw.get("id") or raw.get("name")),
                name=str(raw.get("name") or raw.get("stem_file")),
                kind=kind,
                stem_file=str(raw["stem_file"]),
                stem_channel=raw.get("stem_channel") or "mono",
                bed_channel=raw.get("bed_channel"),
                mute=bool(raw.get("mute", False)),
                binaural_mode=mode,
                keyframes=kfs,
                **_state(raw),
            )
        )
    layout = Layout(
        title=str(song.get("title") or "Untitled"),
        artist=str(song.get("artist") or ""),
        sample_rate=int(song.get("sample_rate") or 48000),
        stems_folder=Path(song.get("stems_folder") or "."),
        output_folder=Path(song.get("output_folder") or "."),
        elements=elements,
    )
    if layout.sample_rate not in (48000, 96000):
        raise ValueError(f"sample rate {layout.sample_rate}: an Atmos master is 48000 or 96000")
    if len(layout.objects) > MAX_OBJECTS:
        raise ValueError(f"{len(layout.objects)} objects: the limit with a 7.1.2 bed is {MAX_OBJECTS}")
    return layout


def load_layout(path: str | Path) -> Layout:
    return parse_layout(json.loads(Path(path).read_text()))
