"""Connects the engine on this Mac to the interface: reports in, picks up jobs, sends results back.

Settings live in ~/.atmos-engine.json (never in the repository):

  {
    "url":   "https://<the published app>/api/public/worker-api",
    "token": "sta_...",                      a worker token made in the app's Settings
    "name":  "Mac Studio",
    "roots": ["~/AtmosStudio"]               the ONLY folders the engine reads stems from or writes to
  }

The app has no login, so a job could arrive from anyone who has its address. `roots` is what keeps
such a job from reading or writing anywhere else on this Mac.

  python -m atmos_engine.worker            run until stopped
  python -m atmos_engine.worker --once     report in, do one job if there is one, stop
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf

from . import __version__
from .mix import MixError

CONFIG = Path.home() / ".atmos-engine.json"
PLUGIN_CACHE = Path.home() / ".atmos-engine-plugins.json"
AUDIO_EXT = {".wav", ".aif", ".aiff", ".flac"}
JOB_TYPES = ["scan_stems", "render_master"]
WAVE_POINTS = 2000


class Cancelled(Exception):
    pass


class Api:
    def __init__(self, url: str, token: str):
        self.url, self.token = url, token

    def call(self, action: str, **body) -> dict:
        req = urllib.request.Request(
            self.url,
            data=json.dumps({"action": action, **body}).encode(),
            headers={"authorization": f"Bearer {self.token}", "content-type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")[:300]
            if e.code == 409:  # the job was cancelled or already finished in the app
                raise Cancelled(detail) from e
            raise RuntimeError(f"{action}: HTTP {e.code} {detail}") from e


def load_config() -> dict:
    if not CONFIG.exists():
        raise SystemExit(f"{CONFIG} is missing. See the top of atmos_engine/worker.py for what goes in it.")
    cfg = json.loads(CONFIG.read_text())
    for key in ("url", "token"):
        if not cfg.get(key):
            raise SystemExit(f"{CONFIG}: {key!r} is empty")
    cfg["roots"] = [Path(r).expanduser().resolve() for r in cfg.get("roots") or ["~/AtmosStudio"]]
    return cfg


def allowed(path: str | Path, roots: list[Path]) -> Path:
    """The folder a job names must sit inside one of the engine's own roots."""
    p = Path(path).expanduser().resolve()
    if "Mobile Documents" in p.parts:
        raise MixError(f"{p} is in iCloud Drive. The engine does not read or write there.")
    if not any(p == r or r in p.parents for r in roots):
        raise MixError(f"{p} is outside the folders this engine is allowed to use ({', '.join(map(str, roots))}). Change the folder in the app, or add it to 'roots' in {CONFIG}.")
    return p


def plugin_capabilities(rescan: bool = False) -> list[dict]:
    """The plug-in list the interface's picker shows. Scanned once and kept in a file, because a scan takes minutes."""
    if PLUGIN_CACHE.exists() and not rescan:
        return json.loads(PLUGIN_CACHE.read_text())
    from .plugins import scan

    out = []
    for r in scan():
        pid = Path(r["path"]).stem
        if r.get("ok") and not r.get("is_effect", True):
            continue  # instruments have no place on a stem
        usable = r.get("ok") and r.get("passes_audio")
        out.append({
            "id": pid,
            "name": r.get("name") or pid,
            "maker": r.get("maker") or "",
            "params": r.get("param_list") or [],
            "requires_hardware": False,
            "load_error": None if usable else (r.get("error") or "loaded but passed no audio"),
        })
    PLUGIN_CACHE.write_text(json.dumps(out))
    return out


def scan_stem(path: Path) -> dict:
    info = sf.info(str(path))
    bit_depth = {"PCM_16": 16, "PCM_24": 24, "PCM_32": 32, "FLOAT": 32, "DOUBLE": 64}.get(info.subtype)
    peak, bins = 0.0, np.zeros(WAVE_POINTS, np.float32)
    per = max(1, -(-info.frames // WAVE_POINTS))
    loud = None
    try:
        import pyloudnorm

        data, _ = sf.read(str(path), dtype="float32", always_2d=True)
        mono_peak = np.abs(data).max(axis=1)
        peak = float(mono_peak.max()) if len(mono_peak) else 0.0
        for i in range(0, len(mono_peak), per):
            bins[i // per] = mono_peak[i : i + per].max()
        if info.frames > info.samplerate * 0.5 and peak > 0:
            v = float(pyloudnorm.Meter(info.samplerate).integrated_loudness(data[:, :2]))
            loud = round(v, 2) if np.isfinite(v) else None
    except MemoryError:
        raise MixError(f"{path.name} is too large to read in one piece")
    return {
        "file_name": path.name,
        "file_path": str(path),
        "channels": 1 if info.channels == 1 else 2,
        "sample_rate": info.samplerate,
        "bit_depth": bit_depth,
        "duration_s": round(info.frames / info.samplerate, 3),
        "peak_dbfs": float(round(20 * np.log10(peak), 2)) if peak > 0 else -120.0,
        "lufs_i": loud,
        "waveform_peaks": [round(float(v), 4) for v in bins[: -(-info.frames // per)]],
        "proxy_path": None,
    }


def do_scan(api: Api, job: dict, roots: list[Path], log) -> dict:
    layout = api.call("get_layout", song_id=job["song_id"])["layout"]
    folder = allowed(layout["song"].get("stems_folder") or "", roots)
    if not folder.is_dir():
        raise MixError(f"stems folder not found: {folder}")
    files = sorted(p for p in folder.iterdir() if p.suffix.lower() in AUDIO_EXT and not p.name.startswith("."))
    if not files:
        raise MixError(f"no WAV, AIFF or FLAC files in {folder}")
    rows, sr = [], int(layout["song"].get("sample_rate") or 48000)
    for i, p in enumerate(files):
        log(f"scanning {p.name}")
        row = scan_stem(p)
        if row["sample_rate"] != sr:
            log(f"{p.name} is {row['sample_rate']} Hz but the song is {sr} Hz: re-export it before rendering", "warn")
        rows.append({**row, "sort_order": i})
        api.call("update_job", job_id=job["id"], progress=round((i + 1) / len(files), 3))
    api.call("upsert_stems", song_id=job["song_id"], stems=rows)
    return {"stems": len(rows), "note": "preview audio is not uploaded yet, so the in-browser headphone preview stays silent"}


def do_render(api: Api, job: dict, roots: list[Path], log) -> dict:
    from .cli import render_layout

    data = job.get("layout_snapshot") or api.call("get_layout", song_id=job["song_id"])["layout"]
    allowed(data["song"].get("stems_folder") or "", roots)
    out = allowed((job.get("params") or {}).get("output_folder") or data["song"].get("output_folder") or "", roots)
    last = [0.0]

    def progress(f: float):
        if f - last[0] >= 0.05:
            last[0] = f
            api.call("update_job", job_id=job["id"], progress=round(min(0.99, f), 3))

    result = render_layout(data, out, log=log, progress=progress)
    adm = Path(result["adm"]["file"]).resolve()
    api.call("add_output", job_id=job["id"], kind="adm_bwf", local_path=str(adm), bytes=adm.stat().st_size)
    wanted = set((job.get("params") or {}).get("outputs") or []) - {"adm_bwf"}
    report = {
        **(result.get("mix") or {}),
        "duration_s": result["adm"]["seconds"],
        "tracks": result["adm"]["tracks"],
        "master_set": result["damf"]["files"][0],
        "not_done": sorted(wanted),
        "notes": [
            "Loudness and true peak are not measured yet: check -18 LKFS / -1 dBTP in the Dolby Atmos Renderer before delivery.",
            "Open the .atmos file (or the ADM BWF) in the Dolby Atmos Renderer to listen and to export the deliverables.",
        ],
    }
    if wanted:
        log(f"not made (not built yet): {', '.join(sorted(wanted))}", "warn")
    return report


def handle(api: Api, job: dict, roots: list[Path]) -> None:
    def log(line: str, level: str = "info"):
        print(f"[{job['type']}] {line}")
        try:
            api.call("append_log", job_id=job["id"], lines=[{"level": level, "line": str(line)[:4000]}])
        except Cancelled:
            raise
        except Exception as e:
            print(f"  (log line not sent: {e})")

    try:
        report = (do_scan if job["type"] == "scan_stems" else do_render)(api, job, roots, log)
        api.call("update_job", job_id=job["id"], status="done", report=report, message="Done")
    except Cancelled:
        print(f"[{job['type']}] cancelled in the app; stopped")
    except (MixError, FileNotFoundError, ValueError) as e:
        log(str(e), "error")
        api.call("update_job", job_id=job["id"], status="failed", message=str(e)[:2000])
    except Exception as e:  # the job must not stay "running" for ever
        log(f"{type(e).__name__}: {e}", "error")
        api.call("update_job", job_id=job["id"], status="failed", message=f"Engine error: {type(e).__name__}: {e}"[:2000])


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="atmos_engine.worker")
    p.add_argument("--once", action="store_true")
    p.add_argument("--rescan-plugins", action="store_true")
    args = p.parse_args(argv)
    cfg = load_config()
    api = Api(cfg["url"], cfg["token"])
    name = cfg.get("name") or "Mac"
    caps = {"plugins": plugin_capabilities(args.rescan_plugins), "job_types": JOB_TYPES, "layouts": ["atmos-layout/1", "atmos-layout/2"]}
    api.call("heartbeat", name=name, version=__version__, capabilities=caps)
    print(f"engine {__version__} reporting as {name!r}; {len(caps['plugins'])} plug-ins; folders: {', '.join(map(str, cfg['roots']))}")
    beat = time.time()
    while True:
        job = api.call("claim_job", types=JOB_TYPES, worker_name=name).get("job")
        if job:
            handle(api, job, cfg["roots"])
        if args.once:
            return 0
        if not job:
            time.sleep(3)
        if time.time() - beat > 15:
            api.call("heartbeat", name=name, version=__version__, capabilities=caps)
            beat = time.time()


if __name__ == "__main__":
    sys.exit(main())
