"""A Space: any stereo effect plug-in turned into a reverb that fills the room.

The plug-in itself stays stereo. The engine runs one instance of it per zone (front, wide, side,
rear, above front / middle / rear), all with the SAME settings, and gives each instance a slightly
different copy of the input. That makes the seven stereo returns independent of each other, which is
what lets a reverb surround you instead of collapsing to one spot. Nothing here depends on a
plug-in's own parameter names, so it works for any reverb, delay or modulation effect.

`tail_travel` delays the zones further from the front by a few milliseconds, so the sound still
starts at the front and blooms backwards and upwards.
"""
from __future__ import annotations

import numpy as np
from pedalboard import load_plugin

# zone -> (left speaker, right speaker, delay in ms at tail_travel = 1)
ZONES = {
    "front": ("L", "R", 0.0),
    "wide": ("Lw", "Rw", 5.0),
    "side": ("Lss", "Rss", 11.0),
    "rear": ("Lrs", "Rrs", 22.0),
    "top_front": ("Ltf", "Rtf", 8.0),
    "top_mid": ("Ltm", "Rtm", 15.0),
    "top_rear": ("Ltr", "Rtr", 26.0),
}


def decorrelator(sr: int, seed: int, length_ms: float = 30.0, pulses: int = 30) -> np.ndarray:
    """A short velvet-noise filter: sparse +/-1 taps under a fast decay. Flat in level, scrambles phase."""
    n = int(sr * length_ms / 1000)
    rng = np.random.default_rng(seed)
    h = np.zeros(n, dtype=np.float32)
    grid = n / pulses
    for i in range(pulses):
        pos = min(n - 1, int(i * grid + rng.random() * grid))
        h[pos] = rng.choice([-1.0, 1.0]) * np.exp(-3.0 * pos / n)
    h[0] = 1.0  # keeps the attack in place
    return h / np.sqrt((h * h).sum())


def _filter(x: np.ndarray, h: np.ndarray) -> np.ndarray:
    return np.stack([np.convolve(ch, h)[: x.shape[1]] for ch in x]).astype(np.float32)


def zone_returns(
    x: np.ndarray,
    sr: int,
    plugin_path: str,
    raw_params: dict[str, float] | None = None,
    zones: list[str] | None = None,
    tail_travel: float = 0.5,
    tail_s: float = 0.0,
) -> dict[str, np.ndarray]:
    """x is [2, frames] (the send). Returns {zone: [2, frames + tail]} wet returns, one per zone."""
    zones = zones or list(ZONES)
    pad = int(tail_s * sr)
    if pad:
        x = np.pad(x, ((0, 0), (0, pad)))
    out = {}
    for i, zone in enumerate(zones):
        plug = load_plugin(plugin_path)
        for name, value in (raw_params or {}).items():
            plug.parameters[name].raw_value = float(value)
        fed = x if zone == "front" else _filter(x, decorrelator(sr, seed=101 + i))
        y = plug(fed, sr, reset=True)
        delay = int(ZONES[zone][2] * tail_travel * sr / 1000)
        if delay:
            y = np.pad(y, ((0, 0), (delay, 0)))[:, : y.shape[1]]
        out[zone] = y.astype(np.float32)
    return out


def correlation(a: np.ndarray, b: np.ndarray, sr: int, max_lag_ms: float = 30.0) -> float:
    """Largest normalised correlation between two channels within +/- max_lag. 1 = the same, 0 = unrelated."""
    a = a - a.mean()
    b = b - b.mean()
    n = len(a) + len(b) - 1
    size = 1 << (n - 1).bit_length()
    c = np.fft.irfft(np.fft.rfft(a, size) * np.conj(np.fft.rfft(b, size)), size)
    lag = int(max_lag_ms * sr / 1000)
    window = np.concatenate([c[: lag + 1], c[-lag:]])
    return float(np.abs(window).max() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-12))
