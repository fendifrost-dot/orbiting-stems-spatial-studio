"""Reads the stems and lays them out as master tracks: 10 bed channels, then one track per object.

Works a block at a time, so a full song with 100 objects never has to fit in memory.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from .layout import BED_ORDER, Element, Layout
from .motion import gain_curve

BLOCK = 48000


class Stems:
    def __init__(self, layout: Layout):
        self.layout = layout
        self.files: dict[str, sf.SoundFile] = {}
        for el in layout.beds + layout.objects:
            if el.stem_file in self.files:
                continue
            path = Path(el.stem_file)
            if not path.is_absolute():
                path = layout.stems_folder / path
            if not path.exists():
                raise FileNotFoundError(f"stem for {el.name!r} not found: {path}")
            f = sf.SoundFile(str(path))
            if f.samplerate != layout.sample_rate:
                raise ValueError(
                    f"{path.name} is {f.samplerate} Hz, the song is {layout.sample_rate} Hz. "
                    "Export every stem at the song's sample rate."
                )
            self.files[el.stem_file] = f
        if not self.files:
            raise ValueError("no unmuted elements in the layout")
        self.total = max(f.frames for f in self.files.values())

    def _channel(self, block: dict[str, np.ndarray], el: Element, frames: int) -> np.ndarray:
        data = block[el.stem_file]
        if data.shape[1] == 1:
            mono = data[:, 0]
        elif el.stem_channel == "L":
            mono = data[:, 0]
        elif el.stem_channel == "R":
            mono = data[:, 1]
        else:  # a stereo file used as one mono source: equal-power sum
            mono = data[:, :2].sum(axis=1) * 0.7071
        if len(mono) < frames:
            mono = np.pad(mono, (0, frames - len(mono)))
        return mono

    def blocks(self):
        """Yields (start_sample, tracks) with tracks shaped [frames, 10 + objects], float32."""
        layout, sr = self.layout, self.layout.sample_rate
        n_tracks = len(BED_ORDER) + len(layout.objects)
        for f in self.files.values():
            f.seek(0)
        for start in range(0, self.total, BLOCK):
            frames = min(BLOCK, self.total - start)
            block = {name: f.read(frames, dtype="float32", always_2d=True) for name, f in self.files.items()}
            out = np.zeros((frames, n_tracks), dtype=np.float32)
            for el in layout.beds:
                out[:, BED_ORDER.index(el.bed_channel)] += self._channel(block, el, frames) * gain_curve(el, sr, start, frames)
            for i, el in enumerate(layout.objects):
                out[:, len(BED_ORDER) + i] = self._channel(block, el, frames) * gain_curve(el, sr, start, frames)
            yield start, out

    def close(self):
        for f in self.files.values():
            f.close()


def to_pcm24(x: np.ndarray) -> bytes:
    """Interleaved float [-1, 1) to little-endian 24-bit bytes."""
    i = np.clip(np.round(x.astype(np.float64) * 8388608.0), -8388608, 8388607).astype("<i4")
    return i.reshape(-1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
