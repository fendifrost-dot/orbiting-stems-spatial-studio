import { describe, expect, it } from "vitest";
import { orderedByTime, poseAt } from "@/lib/atmos/interp";
import { changedRows, rowEqual } from "@/lib/atmos/diff";
import { parseWav, sliceWav, wrapPcmWav, type WavInfo } from "@/lib/atmos/wav-slice";
import { canAddObjects, countUsage } from "@/lib/atmos/counters";
import { buildLayout, layoutToRows, parseLayout } from "@/lib/atmos/layout";
import { elementsForStem } from "@/lib/atmos/factory";
import { applyTemplate, patternMatches } from "@/lib/atmos/templates";
import { evaluateReport } from "@/lib/atmos/report";
import { sha256Hex, generateToken } from "@/lib/atmos/token";
import type { Element, Keyframe, Song } from "@/lib/atmos/types";

let n = 0;
const newId = () => `id-${++n}`;
const ctx = { songId: "s1", userId: "u1", newId, startOrder: 0 };
const base = { x: 0, y: 0, z: 0, size: 0, gain_db: 0 };
const kf = (time_s: number, x: number, interp: "linear" | "jump" = "linear") => ({ ...base, time_s, x, interp });

describe("interpolation", () => {
  it("uses base pose with no keyframes", () => {
    expect(poseAt({ ...base, x: 0.3 }, [], 5).x).toBe(0.3);
  });
  it("interpolates linearly between keyframes", () => {
    expect(poseAt(base, [kf(0, -1), kf(10, 1)], 5).x).toBeCloseTo(0);
    expect(poseAt(base, [kf(0, -1), kf(10, 1)], 7.5).x).toBeCloseTo(0.5);
  });
  it("holds before the first and after the last keyframe", () => {
    expect(poseAt(base, [kf(2, -1), kf(4, 1)], 0).x).toBe(-1);
    expect(poseAt(base, [kf(2, -1), kf(4, 1)], 99).x).toBe(1);
  });
  it("jump holds the previous value then snaps", () => {
    const ks = [kf(0, -1), kf(10, 1, "jump")];
    expect(poseAt(base, ks, 9.99).x).toBe(-1);
    expect(poseAt(base, ks, 10).x).toBe(1);
  });
  it("accepts unsorted keyframes and keeps an already-sorted list", () => {
    const sorted = [kf(0, -1), kf(10, 1)];
    expect(orderedByTime(sorted)).toBe(sorted);
    expect(poseAt(base, [kf(10, 1), kf(0, -1)], 5).x).toBeCloseTo(0);
  });
});

describe("snapshot diff", () => {
  it("ignores shared and equal rows", () => {
    const row = { id: "a", x: 1, nested: { y: 2 } };
    expect(rowEqual(row, { id: "a", x: 1, nested: { y: 2 } })).toBe(true);
    expect(changedRows([row], [row])).toEqual({ upserts: [], deletes: [] });
    const next = { id: "a", x: 2, nested: { y: 2 } };
    expect(changedRows([row], [next]).upserts).toEqual([next]);
    expect(changedRows([row], []).deletes).toEqual(["a"]);
  });
});

describe("wav region", () => {
  it("cuts a PCM wav down to the requested seconds", () => {
    const samples = Array.from({ length: 40 }, (_, i) => i * 100);
    const pcm = new ArrayBuffer(samples.length * 2);
    const view = new DataView(pcm);
    samples.forEach((s, i) => view.setInt16(i * 2, s, true));
    const info: WavInfo = { audioFormat: 1, channels: 1, sampleRate: 10, bitsPerSample: 16, blockAlign: 2, dataOffset: 44, dataLength: pcm.byteLength };
    const file = wrapPcmWav(info, pcm);
    const parsed = parseWav(new DataView(file));
    expect(parsed?.sampleRate).toBe(10);
    const sliced = sliceWav(file, 1, 1);
    expect(sliced).not.toBeNull();
    const out = parseWav(new DataView(sliced!));
    expect(out?.dataLength).toBe(20);
    const body = new DataView(sliced!, out!.dataOffset, out!.dataLength);
    expect(body.getInt16(0, true)).toBe(1000);
    expect(body.getInt16(18, true)).toBe(1900);
  });
});

describe("counters", () => {
  it("counts objects and bed tracks against 118 / 128", () => {
    const els = Array.from({ length: 118 }, () => ({ kind: "object" as const }));
    const u = countUsage(els, "7.1.2");
    expect(u).toEqual({ objects: 118, bedTracks: 10, total: 128 });
    expect(canAddObjects(u, 1).ok).toBe(false);
  });
  it("allows adding below the limits", () => {
    expect(canAddObjects(countUsage([], "7.1.2"), 2).ok).toBe(true);
  });
  it("blocks on total tracks", () => {
    expect(canAddObjects({ objects: 100, bedTracks: 10, total: 127 }, 2).ok).toBe(false);
  });
});

describe("stem entry", () => {
  it("stereo object pair is linked with L at -width and R at +width", () => {
    const [l, r] = elementsForStem({ id: "st", file_name: "PAD.wav", channels: 2 }, { mode: "pair", width: 0.6 }, ctx);
    expect(l!.x).toBe(-0.6);
    expect(r!.x).toBe(0.6);
    expect(l!.linked_element_id).toBe(r!.id);
    expect(r!.linked_element_id).toBe(l!.id);
    expect([l!.stem_channel, r!.stem_channel]).toEqual(["L", "R"]);
  });
  it("stereo bed defaults to an L/R bed pair", () => {
    const els = elementsForStem({ id: "st", file_name: "BED.wav", channels: 2 }, { mode: "bed", channel: "L" }, ctx);
    expect(els.map((e) => e.bed_channel)).toEqual(["L", "R"]);
  });
  it("mono bed goes to the chosen channel", () => {
    const els = elementsForStem({ id: "st", file_name: "808.wav", channels: 1 }, { mode: "bed", channel: "LFE" }, ctx);
    expect(els).toHaveLength(1);
    expect(els[0]!.bed_channel).toBe("LFE");
  });
});

const song: Song = {
  id: "s1", user_id: "u1", title: "T", artist: "A", stems_folder: "/a", output_folder: "/b", sample_rate: 48000,
  bed_format: "7.1.2", stereo_reference_path: null, duration_s: 100, master_inserts: [], bpm: 120, master_fx: {}, status: "draft", created_at: "", updated_at: "",
};

describe("layout json", () => {
  const els = elementsForStem({ id: "st1", file_name: "PAD.wav", channels: 2 }, { mode: "pair", width: 0.5 }, ctx) as Element[];
  const keys: Keyframe[] = [{ id: "k1", element_id: els[0]!.id, user_id: "u1", time_s: 3, ...base, interp: "jump" }];
  const layout = buildLayout(song, els, [{ id: "st1", file_name: "PAD.wav" }], keys);
  it("builds the atmos-layout/2 contract", () => {
    expect(layout.schema).toBe("atmos-layout/2");
    expect(layout.song.master_inserts).toEqual([]);
    expect(layout.elements[0]!.stem_file).toBe("PAD.wav");
    expect(layout.elements[0]!.keyframes).toEqual([{ time_s: 3, ...base, interp: "jump" }]);
    expect(Object.keys(layout.elements[0]!).sort()).toEqual(
      ["id", "name", "kind", "bed_channel", "stem_file", "stem_channel", "x", "y", "z", "size", "gain_db", "mute", "binaural_mode", "linked_element_id", "mode", "speaker_levels", "diffuse", "sub_send", "keep_in_mains", "fx", "sends", "inserts", "keyframes"].sort(),
    );
  });
  it("round-trips through parse and import with remapped links", () => {
    const p = parseLayout(JSON.stringify(layout));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const rows = layoutToRows(p.layout, { songId: "s2", userId: "u1", stems: [{ id: "new-stem", file_name: "PAD.wav" }], newId, palette: ["#fff"] });
    expect(rows.elements[0]!.stem_id).toBe("new-stem");
    expect(rows.elements[0]!.linked_element_id).toBe(rows.elements[1]!.id);
    expect(rows.keyframes[0]!.element_id).toBe(rows.elements[0]!.id);
    expect(rows.missingStems).toEqual([]);
  });
  it("rejects out-of-range coordinates", () => {
    const bad = structuredClone(layout);
    bad.elements[0]!.z = -0.5;
    expect(parseLayout(bad).ok).toBe(false);
  });
  it("rejects a wrong schema", () => {
    expect(parseLayout({ ...layout, schema: "x" }).ok).toBe(false);
  });
});

describe("templates", () => {
  it("matches stem names case-insensitively, with wildcards", () => {
    expect(patternMatches("lead", "03_LEAD_VOX.wav")).toBe(true);
    expect(patternMatches("KICK*", "SNARE.wav")).toBe(false);
    expect(patternMatches("*808*", "sub_808.wav")).toBe(true);
  });
  it("applies rules and reports unmatched stems", () => {
    const r = applyTemplate(
      [{ match: "808", kind: "bed", bed_channel: "LFE", x: 0, y: 0, z: 0, size: 0, gain_db: -3, binaural_mode: "off", stereo_width: 0 }],
      [{ id: "a", file_name: "808.wav", channels: 1 }, { id: "b", file_name: "ADLIB.wav", channels: 1 }],
      ctx,
    );
    expect(r.unmatched).toEqual(["ADLIB.wav"]);
    expect(r.elements[0]!.bed_channel).toBe("LFE");
    expect(r.elements[0]!.gain_db).toBe(-3);
  });
});

describe("loudness report (Apple Music preset)", () => {
  it("passes at -18 LKFS and -1 dBTP", () => {
    expect(evaluateReport({ integrated_lkfs: -18, true_peak_dbtp: -1 }).pass).toBe(true);
  });
  it("fails louder than -18 LKFS", () => {
    expect(evaluateReport({ integrated_lkfs: -17.9, true_peak_dbtp: -2 }).pass).toBe(false);
  });
  it("fails true peak above -1 dBTP", () => {
    expect(evaluateReport({ integrated_lkfs: -20, true_peak_dbtp: -0.5 }).pass).toBe(false);
  });
  it("fails duration off the stereo reference", () => {
    expect(evaluateReport({ duration_s: 180.5, reference_duration_s: 180 }).pass).toBe(false);
  });
});

describe("worker token", () => {
  it("is at least 40 characters and hashes to sha-256 hex", async () => {
    expect(generateToken().length).toBeGreaterThanOrEqual(40);
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

import { editPose, moveGroup } from "@/lib/atmos/ops";

describe("room edits", () => {
  const [l, r] = elementsForStem({ id: "st", file_name: "PAD.wav", channels: 2 }, { mode: "pair", width: 0.5 }, ctx);
  const scene = { elements: [l!, r!], keyframes: [] as Keyframe[] };
  const opts = { time: 0, mirror: true, newId };
  it("mirrors a linked pair across x=0 when one side is dragged", () => {
    const s = editPose(scene, l!.id, { x: -0.8, y: 0.2 }, opts);
    const rr = s.elements.find((e) => e.id === r!.id)!;
    expect(rr.x).toBeCloseTo(0.8);
    expect(rr.y).toBeCloseTo(0.2);
  });
  it("does not mirror when unlinked mirroring is off", () => {
    const s = editPose(scene, l!.id, { x: -0.8 }, { ...opts, mirror: false });
    expect(s.elements.find((e) => e.id === r!.id)!.x).toBe(0.5);
  });
  it("keeps beds pinned to their speaker", () => {
    const [bed] = elementsForStem({ id: "b", file_name: "K.wav", channels: 1 }, { mode: "bed", channel: "C" }, ctx);
    const s = editPose({ elements: [bed!], keyframes: [] }, bed!.id, { x: 0.9, gain_db: -6 }, opts);
    expect(s.elements[0]!.x).toBe(0);
    expect(s.elements[0]!.gain_db).toBe(-6);
  });
  it("adds a keyframe at the playhead for automated elements", () => {
    const k: Keyframe = { id: "k0", element_id: l!.id, user_id: "u1", time_s: 0, x: -0.5, y: 0.5, z: 0, size: 0, gain_db: 0, interp: "linear" };
    const s = editPose({ elements: [l!], keyframes: [k] }, l!.id, { z: 1 }, { ...opts, time: 10 });
    expect(s.keyframes).toHaveLength(2);
    expect(s.keyframes[1]!.time_s).toBe(10);
    expect(s.keyframes[1]!.z).toBe(1);
  });
  it("clamps group moves to the room", () => {
    const s = moveGroup(scene, [l!.id, r!.id], { dx: 5 }, scene, opts);
    expect(s.elements.map((e) => e.x)).toEqual([1, 1]);
  });
});

import { categorize, moveItem, pluginStatus, pluginsFromCapabilities } from "@/lib/atmos/plugins";

describe("plug-ins", () => {
  it("upgrades v1 layouts with empty insert chains", () => {
    const v1 = { schema: "atmos-layout/1", song: { id: "s", title: "", artist: "", sample_rate: 48000, bed_format: "7.1.2", stems_folder: "", output_folder: "", stereo_reference_path: null }, elements: [] };
    const p = parseLayout(v1);
    expect(p.ok && p.layout.song.master_inserts).toEqual([]);
  });
  it("carries element inserts through import", () => {
    const [e] = elementsForStem({ id: "st", file_name: "V.wav", channels: 1 }, { mode: "mono" }, ctx);
    e!.inserts = [{ plugin_id: "uad.1176", name: "1176", params: { ratio: 0.25 }, bypass: true }];
    const p = parseLayout(buildLayout(song, [e!], [], []));
    expect(p.ok && p.layout.elements[0]!.inserts[0]!.bypass).toBe(true);
  });
  it("never hides a plug-in: hardware and failed states are reported", () => {
    const ps = pluginsFromCapabilities([{ plugins: [{ id: "a", name: "Plate 140", maker: "UA" }, { id: "b", name: "Lexicon 224", requires_hardware: true }, { id: "c", name: "Broken", load_error: "Missing licence" }, "junk"] }]);
    expect(ps).toHaveLength(4);
    expect(ps.map((p) => pluginStatus(p).kind)).toEqual(["ok", "hardware", "failed", "ok"]);
  });
  it("guesses categories from the name", () => {
    expect(categorize("EMT 140 Plate Reverb")).toBe("Reverbs & delays");
    expect(categorize("1176 Classic Limiter")).toBe("Dynamics");
    expect(categorize("Pultec EQP-1A")).toBe("EQ");
    expect(categorize("Studer A800 Tape")).toBe("Tape & colour");
    expect(categorize("Mystery Box")).toBe("Other");
  });
  it("reorders chains", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  });
});
