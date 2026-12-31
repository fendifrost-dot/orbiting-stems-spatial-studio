"""Finds the effect plug-ins on this Mac that the engine can host.

Each plug-in is tried in its own process with a time limit, so one that crashes, hangs or opens a
licence window cannot take the scan down. A plug-in counts as usable only when it loads, lists its
controls and passes audio.

  python -m atmos_engine.plugins scan [--out plugins.json] [--match valhalla]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

VST3_DIRS = [Path("/Library/Audio/Plug-Ins/VST3"), Path.home() / "Library/Audio/Plug-Ins/VST3"]

_PROBE = r"""
import json, sys
import numpy as np
from pedalboard import load_plugin
path = sys.argv[1]
out = {"path": path}
try:
    plug = load_plugin(path)
    out["name"] = plug.name
    out["is_effect"] = bool(getattr(plug, "is_effect", True))
    out["params"] = len(plug.parameters)
    out["maker"] = str(getattr(plug, "manufacturer_name", "") or "")
    plist = []
    for key, prm in plug.parameters.items():
        if key.lower() in ("bypass", "enabled") or len(plist) >= 32:
            continue
        vv = list(getattr(prm, "valid_values", None) or [])
        choices = [str(v) for v in vv] if getattr(prm, "type", None) is str and 1 < len(vv) <= 24 else None
        plist.append({"name": key, "label": str(getattr(prm, "name", key)), "default": round(float(prm.raw_value), 4), "choices": choices})
    out["param_list"] = plist
    if out["is_effect"]:
        sr = 48000
        rng = np.random.default_rng(1)
        x = (rng.standard_normal((2, sr // 2)) * 0.1).astype("float32")
        y = plug(x, sr, reset=True)
        out["passes_audio"] = bool(np.isfinite(y).all() and float(np.abs(y).max()) > 1e-6)
        out["changes_audio"] = bool(y.shape != x.shape or float(np.abs(y - x).max()) > 1e-6)
    out["ok"] = True
except BaseException as e:
    out["ok"] = False
    out["error"] = f"{type(e).__name__}: {e}"[:300]
print("PROBE" + json.dumps(out))
"""


def probe(path: Path, timeout: float = 40.0) -> dict:
    try:
        r = subprocess.run([sys.executable, "-c", _PROBE, str(path)], capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"path": str(path), "ok": False, "error": f"no answer in {timeout:.0f} s (hung, or waiting on a licence window)"}
    for line in r.stdout.splitlines():
        if line.startswith("PROBE"):
            return json.loads(line[5:])
    return {"path": str(path), "ok": False, "error": f"crashed (exit {r.returncode})"}


def scan(match: str | None = None, workers: int = 4) -> list[dict]:
    paths = sorted({p for d in VST3_DIRS if d.exists() for p in d.glob("*.vst3")}, key=lambda p: p.name.lower())
    if match:
        paths = [p for p in paths if match.lower() in p.name.lower()]
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(probe, paths))


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="atmos_engine.plugins")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan")
    s.add_argument("--out", default="plugins.json")
    s.add_argument("--match")
    args = p.parse_args(argv)
    results = scan(args.match)
    Path(args.out).write_text(json.dumps(results, indent=1))
    usable = [r for r in results if r.get("ok") and r.get("is_effect") and r.get("passes_audio")]
    instruments = [r for r in results if r.get("ok") and not r.get("is_effect")]
    failed = [r for r in results if not r.get("ok") or (r.get("is_effect") and not r.get("passes_audio"))]
    print(f"{len(results)} plug-ins: {len(usable)} usable effects, {len(instruments)} instruments, {len(failed)} failed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
