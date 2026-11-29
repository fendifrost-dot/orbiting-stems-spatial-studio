"""Writes an ADM BWF: one multichannel 24-bit WAV carrying the bed, the objects and their positions.

Follows ITU-R BS.2076 (the metadata) and BS.2088 (the file), with the names and IDs the Dolby Atmos
Master ADM profile uses. Files past 4 GB switch to the BW64 header by themselves.

NOT YET PROVEN: this file has to be opened in the Dolby Atmos Renderer before anything is delivered
from it. Until that check passes, deliver the ADM BWF the Renderer exports from the .atmos set.
"""
from __future__ import annotations

import struct
from pathlib import Path
from xml.sax.saxutils import escape

from .audio import Stems, to_pcm24
from .layout import BED_ORDER, Layout
from .motion import position_events

# speakerLabel, channel name, position (X, Y, Z) of each bed channel in the Dolby profile
BED = {
    "L": ("RC_L", "RoomCentricLeft", (-1, 1, 0)),
    "R": ("RC_R", "RoomCentricRight", (1, 1, 0)),
    "C": ("RC_C", "RoomCentricCenter", (0, 1, 0)),
    "LFE": ("RC_LFE", "RoomCentricLFE", (-1, 1, -1)),
    "Lss": ("RC_Lss", "RoomCentricLeftSideSurround", (-1, 0, 0)),
    "Rss": ("RC_Rss", "RoomCentricRightSideSurround", (1, 0, 0)),
    "Lrs": ("RC_Lrs", "RoomCentricLeftRearSurround", (-1, -1, 0)),
    "Rrs": ("RC_Rrs", "RoomCentricRightRearSurround", (1, -1, 0)),
    "Lts": ("RC_Lts", "RoomCentricLeftTopSurround", (-1, 0, 1)),
    "Rts": ("RC_Rts", "RoomCentricRightTopSurround", (1, 0, 1)),
}


def _time(samples: int, sr: int, sample_notation: bool) -> str:
    h, rem = divmod(samples, 3600 * sr)
    m, rem = divmod(rem, 60 * sr)
    s, frac = divmod(rem, sr)
    if sample_notation:
        return f"{h:02d}:{m:02d}:{s:02d}.{frac:05d}S{sr}"
    return f"{h:02d}:{m:02d}:{s:02d}.{round(frac / sr * 100000):05d}"


def build_axml(layout: Layout, total: int, sample_notation: bool = True) -> tuple[bytes, list[tuple[int, str, str, str]]]:
    """Returns the axml chunk and the chna rows (track number, UID, track format, pack format)."""
    sr = layout.sample_rate
    t = lambda n: _time(n, sr, sample_notation)
    end = t(total)
    objects = layout.objects
    n_bed = len(BED_ORDER)
    x: list[str] = []
    chna: list[tuple[int, str, str, str]] = []

    obj_ids = ["AO_1001"] + [f"AO_{0x1001 + n_bed + i:04x}" for i in range(len(objects))]
    x.append(f'<audioProgramme audioProgrammeID="APR_1001" audioProgrammeName="Atmos_Master" start="{t(0)}" end="{end}">')
    x.append("<audioContentIDRef>ACO_1001</audioContentIDRef>")
    x.append("</audioProgramme>")
    x.append('<audioContent audioContentID="ACO_1001" audioContentName="Atmos_Master_Content">')
    x += [f"<audioObjectIDRef>{i}</audioObjectIDRef>" for i in obj_ids]
    x.append('<dialogue mixedContentKind="0">2</dialogue>')
    x.append("</audioContent>")

    # the bed: one audioObject holding ten DirectSpeakers channels
    x.append(f'<audioObject audioObjectID="AO_1001" audioObjectName="Bed 1" start="{t(0)}" duration="{end}">')
    x.append("<audioPackFormatIDRef>AP_00011001</audioPackFormatIDRef>")
    x += [f"<audioTrackUIDRef>ATU_{i + 1:08x}</audioTrackUIDRef>" for i in range(n_bed)]
    x.append("</audioObject>")
    for i, el in enumerate(objects):
        n = 0x1001 + n_bed + i
        x.append(f'<audioObject audioObjectID="AO_{n:04x}" audioObjectName="{escape(el.name, {chr(34): "&quot;"})}" start="{t(0)}" duration="{end}">')
        x.append(f"<audioPackFormatIDRef>AP_0003{n:04x}</audioPackFormatIDRef>")
        x.append(f"<audioTrackUIDRef>ATU_{n_bed + i + 1:08x}</audioTrackUIDRef>")
        x.append("</audioObject>")

    x.append('<audioPackFormat audioPackFormatID="AP_00011001" audioPackFormatName="Bed 1" typeLabel="0001" typeDefinition="DirectSpeakers">')
    x += [f"<audioChannelFormatIDRef>AC_0001{0x1001 + i:04x}</audioChannelFormatIDRef>" for i in range(n_bed)]
    x.append("</audioPackFormat>")
    for i, el in enumerate(objects):
        n = 0x1001 + n_bed + i
        x.append(f'<audioPackFormat audioPackFormatID="AP_0003{n:04x}" audioPackFormatName="{escape(el.name, {chr(34): "&quot;"})}" typeLabel="0003" typeDefinition="Objects">')
        x.append(f"<audioChannelFormatIDRef>AC_0003{n:04x}</audioChannelFormatIDRef>")
        x.append("</audioPackFormat>")

    for i, ch in enumerate(BED_ORDER):
        label, cname, (px, py, pz) = BED[ch]
        n = 0x1001 + i
        x.append(f'<audioChannelFormat audioChannelFormatID="AC_0001{n:04x}" audioChannelFormatName="{cname}" typeLabel="0001" typeDefinition="DirectSpeakers">')
        x.append(f'<audioBlockFormat audioBlockFormatID="AB_0001{n:04x}_00000001">')
        x.append(f"<speakerLabel>{label}</speakerLabel><cartesian>1</cartesian>")
        x.append(f'<position coordinate="X">{px:.10f}</position><position coordinate="Y">{py:.10f}</position><position coordinate="Z">{pz:.10f}</position>')
        x.append("</audioBlockFormat></audioChannelFormat>")
    blocks = 0
    for i, el in enumerate(objects):
        n = 0x1001 + n_bed + i
        x.append(f'<audioChannelFormat audioChannelFormatID="AC_0003{n:04x}" audioChannelFormatName="{escape(el.name, {chr(34): "&quot;"})}" typeLabel="0003" typeDefinition="Objects">')
        events = position_events(el, sr, total)
        for b, ev in enumerate(events):
            stop = events[b + 1].sample if b + 1 < len(events) else total
            x.append(f'<audioBlockFormat audioBlockFormatID="AB_0003{n:04x}_{b + 1:08x}" rtime="{t(ev.sample)}" duration="{t(stop - ev.sample)}">')
            x.append("<cartesian>1</cartesian>")
            x.append(f'<position coordinate="X">{ev.x:.10f}</position><position coordinate="Y">{ev.y:.10f}</position><position coordinate="Z">{ev.z:.10f}</position>')
            x.append(f"<width>{ev.size:.10f}</width><depth>{ev.size:.10f}</depth><height>{ev.size:.10f}</height>")
            x.append(f'<jumpPosition interpolationLength="{min(ev.ramp, stop - ev.sample) / sr:.6f}">1</jumpPosition>')
            x.append("</audioBlockFormat>")
            blocks += 1
        x.append("</audioChannelFormat>")

    def stream(kind: str, n: int, name: str, track: int, pack: str):
        x.append(f'<audioStreamFormat audioStreamFormatID="AS_{kind}{n:04x}" audioStreamFormatName="PCM_{name}" formatLabel="0001" formatDefinition="PCM">')
        x.append(f"<audioChannelFormatIDRef>AC_{kind}{n:04x}</audioChannelFormatIDRef><audioTrackFormatIDRef>AT_{kind}{n:04x}_01</audioTrackFormatIDRef>")
        x.append("</audioStreamFormat>")
        x.append(f'<audioTrackFormat audioTrackFormatID="AT_{kind}{n:04x}_01" audioTrackFormatName="PCM_{name}" formatLabel="0001" formatDefinition="PCM">')
        x.append(f"<audioStreamFormatIDRef>AS_{kind}{n:04x}</audioStreamFormatIDRef>")
        x.append("</audioTrackFormat>")
        chna.append((track, f"ATU_{track:08x}", f"AT_{kind}{n:04x}_01", pack))

    for i, ch in enumerate(BED_ORDER):
        stream("0001", 0x1001 + i, BED[ch][1], i + 1, "AP_00011001")
    for i, el in enumerate(objects):
        n = 0x1001 + n_bed + i
        stream("0003", n, escape(el.name, {chr(34): "&quot;"}), n_bed + i + 1, f"AP_0003{n:04x}")
    for track, uid, tf, pack in chna:
        x.append(f'<audioTrackUID UID="{uid}" sampleRate="{sr}" bitDepth="24">')
        x.append(f"<audioTrackFormatIDRef>{tf}</audioTrackFormatIDRef><audioPackFormatIDRef>{pack}</audioPackFormatIDRef>")
        x.append("</audioTrackUID>")

    head = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<ebuCoreMain xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns="urn:ebu:metadata-schema:ebuCore_2016" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xml:lang="en">\n'
        "<coreMetadata><format>\n"
        f'<audioFormatExtended version="{"ITU-R_BS.2076-2" if sample_notation else "ITU-R_BS.2076-1"}">\n'
    )
    tail = "\n</audioFormatExtended>\n</format></coreMetadata>\n</ebuCoreMain>\n"
    return (head + "\n".join(x) + tail).encode("utf-8"), chna


def _chna_chunk(rows) -> bytes:
    body = struct.pack("<HH", len(rows), len(rows))
    for track, uid, tf, pack in rows:
        body += struct.pack("<H12s14s11sx", track, uid.encode(), tf.encode(), pack.encode())
    return body


def _chunk(tag: bytes, body: bytes) -> bytes:
    return tag + struct.pack("<I", len(body)) + body + (b"\x00" if len(body) % 2 else b"")


def write_adm_bwf(layout: Layout, path: Path, sample_notation: bool = True, progress=None) -> dict:
    path.parent.mkdir(parents=True, exist_ok=True)
    stems = Stems(layout)
    sr, total = layout.sample_rate, stems.total
    channels = len(BED_ORDER) + len(layout.objects)
    axml, rows = build_axml(layout, total, sample_notation)
    data_size = total * channels * 3
    fmt = struct.pack("<HHIIHH", 1, channels, sr, sr * channels * 3, channels * 3, 24)
    chna = _chna_chunk(rows)
    with open(path, "wb") as f:
        f.write(b"RIFF\x00\x00\x00\x00WAVE")
        f.write(_chunk(b"JUNK", b"\x00" * 28))  # room for ds64 if the file passes 4 GB
        f.write(_chunk(b"fmt ", fmt))
        f.write(_chunk(b"chna", chna))
        f.write(b"data" + struct.pack("<I", min(data_size, 0xFFFFFFFF)))
        for start, block in stems.blocks():
            f.write(to_pcm24(block))
            if progress:
                progress((start + len(block)) / total)
        if data_size % 2:
            f.write(b"\x00")
        f.write(_chunk(b"axml", axml))
        size = f.tell()
        riff = size - 8
        if riff > 0xFFFFFFFF or data_size > 0xFFFFFFFF:
            f.seek(0)
            f.write(b"BW64\xff\xff\xff\xffWAVE")
            f.write(b"ds64" + struct.pack("<IQQQI", 28, riff, data_size, total, 0))
            f.seek(12 + 36 + 8 + len(fmt) + 8 + len(chna) + (len(chna) % 2) + 4)
            f.write(b"\xff\xff\xff\xff")
        else:
            f.seek(4)
            f.write(struct.pack("<I", riff))
    stems.close()
    return {"file": str(path), "bytes": size, "tracks": channels, "objects": len(layout.objects), "seconds": total / sr, "axml_bytes": len(axml)}
