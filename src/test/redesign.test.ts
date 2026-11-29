import { describe, expect, it } from "vitest";
import { elementsForStem, stereoMixStart } from "@/lib/atmos/factory";
import { estimatePoint, normalise, setZoneLevel, stereoSplit, toggleSpeaker, zoneLevel } from "@/lib/atmos/footprint";
import { levelsAt, poseAt } from "@/lib/atmos/interp";
import { canTransition } from "@/lib/atmos/jobs";
import { buildLayout, layoutToRows, parseLayout } from "@/lib/atmos/layout";
import { seedProfiles } from "@/lib/atmos/monitor";
import { generateMoveKeyframes, KEYS_PER_PERIOD, type MoveLike } from "@/lib/atmos/moves";
import { applyMove, deleteElement, deleteMove, moveGroup, setSend } from "@/lib/atmos/ops";
import { chipPatch } from "@/lib/atmos/placement";
import { BED_POSITIONS, SPEAKERS } from "@/lib/atmos/speakers";
import { barsBeats, secondsPerBar, tapTempo } from "@/lib/atmos/timecode";
import type { Keyframe, Move, Song, Space } from "@/lib/atmos/types";

let n = 0;
const newId = () => `id-${++n}`;
const ctx = { songId: "s1", userId: "u1", newId, startOrder: 0 };

describe("9.1.6 speakers", () => {
  it("has 16 speakers with outputs 1..16 in order", () => {
    expect(SPEAKERS.map((s) => s.id)).toEqual(["L", "R", "C", "SUB", "Lw", "Rw", "Lss", "Rss", "Lrs", "Rrs", "Ltf", "Rtf", "Ltm", "Rtm", "Ltr", "Rtr"]);
    expect(SPEAKERS.map((s) => s.order)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  it("puts the 7.1.2 top beds at the middle-above speakers", () => {
    expect(BED_POSITIONS.Lts).toEqual({ x: -1, y: 0, z: 1 });
    expect(BED_POSITIONS.Rts).toEqual({ x: 1, y: 0, z: 1 });
  });
});

describe("speaker estimate for a point", () => {
  it("normalises weights and favours the nearest speaker", () => {
    const e = estimatePoint(-1, 1, 0);
    const sum = Object.values(e).reduce((a, b) => a + (b ?? 0), 0);
    expect(sum).toBeCloseTo(1);
    const top = Object.entries(e).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0]![0];
    expect(top).toBe("L");
  });
  it("uses weight max(0, 1 - d/1.3)^2", () => {
    const e = estimatePoint(0, 1, 0); // C at d=0, L/R at d=1
    const wC = 1;
    const wLR = (1 - 1 / 1.3) ** 2;
    expect((e.C ?? 0) / (e.L ?? 1)).toBeCloseTo(wC / wLR);
    expect(e.Lrs).toBeUndefined(); // d > 1.3
  });
  it("blends layers by height: ear only at z=0, above only at z=1", () => {
    expect(Object.keys(estimatePoint(0, 0, 0)).every((k) => !k.includes("t"))).toBe(true);
    expect(Object.keys(estimatePoint(0, 0, 1)).every((k) => ["Ltf", "Rtf", "Ltm", "Rtm", "Ltr", "Rtr"].includes(k))).toBe(true);
  });
});

describe("footprints and zone faders", () => {
  it("a zone fader reads its loudest speaker", () => {
    expect(zoneLevel({ L: 0.4, C: 0.8 }, "front")).toBe(0.8);
  });
  it("moving a zone fader keeps the balance inside the zone", () => {
    const l = setZoneLevel({ L: 0.4, C: 0.8, Lrs: 0.5 }, "front", 0.4);
    expect(l.L).toBeCloseTo(0.2);
    expect(l.C).toBeCloseTo(0.4);
    expect(l.R).toBeUndefined();
    expect(l.Lrs).toBe(0.5);
  });
  it("a silent zone fills evenly, and zero removes it", () => {
    expect(setZoneLevel({}, "above_rear", 0.6)).toEqual({ Ltr: 0.6, Rtr: 0.6 });
    expect(setZoneLevel({ Lss: 1, Rss: 0.5 }, "sides", 0)).toEqual({});
  });
  it("taps toggle a speaker", () => {
    expect(toggleSpeaker({}, "C")).toEqual({ C: 0.8 });
    expect(toggleSpeaker({ C: 0.3 }, "C")).toEqual({});
  });
  it("stereo: left side feeds left speakers, C and SUB get both", () => {
    const l = { L: 1, R: 1, C: 1, SUB: 0.5, Ltf: 1, Rtf: 1 };
    expect(stereoSplit(l, "L")).toEqual({ L: 1, C: 1, SUB: 0.5, Ltf: 1 });
    expect(stereoSplit(l, "R")).toEqual({ R: 1, C: 1, SUB: 0.5, Rtf: 1 });
  });
  it("normalises to a sum of 1", () => {
    expect(normalise({ L: 1, R: 3 })).toEqual({ L: 0.25, R: 0.75 });
  });
  it("placement chips: Middle of the room is a point at 0,0,0 size 0.6", () => {
    expect(chipPatch("middle")).toMatchObject({ mode: "point", x: 0, y: 0, z: 0, size: 0.6 });
    expect(chipPatch("everywhere").mode).toBe("speakers");
    expect(Object.keys(chipPatch("everywhere").speaker_levels)).toHaveLength(15);
  });
});

describe("tempo", () => {
  it("bars|beats at 120 BPM", () => {
    expect(barsBeats(0, 120).text).toBe("001|1");
    expect(barsBeats(2.5, 120).text).toBe("002|2");
    expect(secondsPerBar(120)).toBe(2);
  });
  it("tap tempo averages the gaps", () => {
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 500, 5000, 5600])).toBe(100);
  });
});

describe("moves to keyframes", () => {
  const base = { x: 0, y: 0.5, z: 0, size: 0.1, gain_db: -3, mode: "point" as const, speaker_levels: {} };
  const move: MoveLike = { id: "m1", preset: "circle", start_s: 10, end_s: 18, period_bars: 2, depth: 1, direction: 1, params: {} };
  it("makes 8 keyframes per period, tagged and linear", () => {
    const k = generateMoveKeyframes(move, base, 120); // 2 bars at 120 = 4 s per period → 2 periods
    expect(k).toHaveLength(2 * KEYS_PER_PERIOD + 1);
    expect(k[0]!.time_s).toBe(10);
    expect(k[k.length - 1]!.time_s).toBe(18);
    expect(k.every((x) => x.move_id === "m1" && x.interp === "linear")).toBe(true);
    expect(k[0]!.size).toBe(0.1);
    expect(k[0]!.gain_db).toBe(-3);
  });
  it("circle starts at the front and is a quarter round after 2 keys", () => {
    const k = generateMoveKeyframes(move, base, 120);
    expect(k[0]!.y).toBeCloseTo(1);
    expect(k[2]!.x).toBeCloseTo(1);
  });
  it("hop uses jump keyframes", () => {
    const k = generateMoveKeyframes({ ...move, preset: "hop" }, base, 120);
    expect(k.every((x) => x.interp === "jump")).toBe(true);
  });
  it("in speakers mode the move animates speaker_levels", () => {
    const k = generateMoveKeyframes(move, { ...base, mode: "speakers", speaker_levels: { C: 1 } }, 120);
    expect(k[0]!.speaker_levels).not.toBeNull();
    expect(Object.keys(k[0]!.speaker_levels!)).toContain("C");
  });
  it("applyMove regenerates (replaces) the move's keyframes and mirrors a linked pair", () => {
    const [l, r] = elementsForStem({ id: "st", file_name: "PAD.wav", channels: 2 }, { mode: "pair", width: 0.5 }, ctx);
    const m: Move = { ...move, song_id: "s1", user_id: "u1", target_type: "element", target_id: l!.id } as Move;
    const once = applyMove({ elements: [l!, r!], keyframes: [] }, m, 120, newId);
    const twice = applyMove(once, { ...m, period_bars: 4 }, 120, newId);
    // path keys plus one rest key before and one after the move
    const path = (s: typeof once, id: string) => s.keyframes.filter((k) => k.element_id === id && k.time_s >= 10 && k.time_s <= 18);
    expect(path(once, l!.id)).toHaveLength(17);
    expect(once.keyframes.filter((k) => k.element_id === l!.id)).toHaveLength(19);
    expect(path(twice, l!.id)).toHaveLength(9);
    expect(twice.keyframes.filter((k) => k.element_id === l!.id)).toHaveLength(11);
    const lk = path(twice, l!.id);
    const rk = path(twice, r!.id);
    expect(rk[2]!.x).toBeCloseTo(-lk[2]!.x);
  });
  it("a moved sound rests at its own place before the move and returns to it after", () => {
    const [el] = elementsForStem({ id: "st", file_name: "SYN.wav", channels: 1 }, { mode: "mono" }, ctx);
    const home = { ...el!, x: 0.8, y: -0.2, z: 0 };
    const m: Move = { ...move, song_id: "s1", user_id: "u1", target_type: "element", target_id: home.id } as Move;
    const s = applyMove({ elements: [home], keyframes: [] }, m, 120, newId);
    const at = (t: number) => poseAt(home, s.keyframes, t);
    expect(at(0)).toMatchObject({ x: 0.8, y: -0.2 });
    expect(at(9.9)).toMatchObject({ x: 0.8, y: -0.2 });
    expect(at(10).y).toBeCloseTo(1); // on the circle from the first instant of the move
    expect(at(14).y).toBeCloseTo(1);
    expect(at(18.5).x).toBeCloseTo(0.8); // glided home within a quarter bar (0.5 s at 120)
    expect(at(60)).toMatchObject({ x: 0.8, y: -0.2 });
  });
  it("back-to-back moves do not drop a rest key inside each other, and deleting one restores the other's", () => {
    const [el] = elementsForStem({ id: "st", file_name: "SYN.wav", channels: 1 }, { mode: "mono" }, ctx);
    const home = { ...el!, x: 0.8, y: -0.2, z: 0 };
    const a: Move = { ...move, id: "a", song_id: "s1", user_id: "u1", target_type: "element", target_id: home.id } as Move;
    const b: Move = { ...a, id: "b", preset: "ping_pong", start_s: 18, end_s: 26 };
    let s = applyMove({ elements: [home], keyframes: [] }, a, 120, newId);
    s = applyMove(s, b, 120, newId);
    const times = (id: string) => s.keyframes.filter((k) => k.move_id === id).map((k) => k.time_s);
    expect(Math.max(...times("a"))).toBe(18); // no rest key of a inside b
    expect(Math.min(...times("b"))).toBe(18); // no rest key of b inside a
    expect(Math.min(...times("a"))).toBeCloseTo(9.999);
    expect(Math.max(...times("b"))).toBeCloseTo(26.5);
    s = deleteMove(s, "b", 120, newId);
    expect(s.keyframes.every((k) => k.move_id === "a")).toBe(true);
    expect(Math.max(...times("a"))).toBeCloseTo(18.5);
    expect(poseAt(home, s.keyframes, 40)).toMatchObject({ x: 0.8, y: -0.2 });
  });
  it("hand-made keyframes are never touched or overridden by rest keys", () => {
    const [el] = elementsForStem({ id: "st", file_name: "SYN.wav", channels: 1 }, { mode: "mono" }, ctx);
    const mine = { id: "mine", element_id: el!.id, user_id: "u1", time_s: 2, x: -1, y: 0, z: 0, size: 0, gain_db: 0, interp: "linear" as const, move_id: null };
    const m: Move = { ...move, song_id: "s1", user_id: "u1", target_type: "element", target_id: el!.id } as Move;
    const s = applyMove({ elements: [el!], keyframes: [mine] }, m, 120, newId);
    expect(s.keyframes.find((k) => k.id === "mine")).toEqual(mine);
    expect(s.keyframes.filter((k) => k.move_id === "m1")).toHaveLength(17);
  });
  it("deleting an element removes its moves, sends and keyframes", () => {
    const [el] = elementsForStem({ id: "st", file_name: "V.wav", channels: 1 }, { mode: "mono" }, ctx);
    const m: Move = { ...move, song_id: "s1", user_id: "u1", target_type: "element", target_id: el!.id } as Move;
    let s = applyMove({ elements: [el!], keyframes: [] }, m, 120, newId);
    s = setSend(s, el!.id, "sp1", 0.5, newId, "u1");
    const d = deleteElement(s, el!.id);
    expect(d.moves).toEqual([]);
    expect(d.sends).toEqual([]);
    expect(d.keyframes).toEqual([]);
  });
});

describe("keyframe rule for speaker_levels", () => {
  it("holds before the first key and blends linearly", () => {
    const ks = [
      { time_s: 2, interp: "linear" as const, speaker_levels: { L: 1 } },
      { time_s: 4, interp: "linear" as const, speaker_levels: { R: 1 } },
    ];
    expect(levelsAt({ C: 1 }, ks, 0)).toEqual({ L: 1 });
    const mid = levelsAt({}, ks, 3);
    expect(mid["L"]).toBeCloseTo(0.5);
    expect(mid["R"]).toBeCloseTo(0.5);
  });
  it("jump holds then snaps", () => {
    const ks = [
      { time_s: 0, interp: "linear" as const, speaker_levels: { L: 1 } },
      { time_s: 4, interp: "jump" as const, speaker_levels: { R: 1 } },
    ];
    expect(levelsAt({}, ks, 3.9)).toEqual({ L: 1 });
    expect(levelsAt({}, ks, 4)).toEqual({ R: 1 });
  });
});

describe("group move keeps size and level", () => {
  it("only changes position", () => {
    const [el] = elementsForStem({ id: "st", file_name: "V.wav", channels: 1 }, { mode: "mono" }, ctx);
    const k: Keyframe = { id: "k", element_id: el!.id, user_id: "u1", time_s: 0, x: 0, y: 0, z: 0, size: 0.7, gain_db: -9, interp: "linear" };
    const s = { elements: [el!], keyframes: [k] };
    const out = moveGroup(s, [el!.id], { dx: 0.2 }, s, { time: 0, mirror: false, newId });
    expect(out.keyframes[0]!.size).toBe(0.7);
    expect(out.keyframes[0]!.gain_db).toBe(-9);
    expect(out.keyframes[0]!.x).toBeCloseTo(0.2);
  });
});

describe("start from my stereo mix", () => {
  it("stereo stems become a linked front pair at L/R, mono a front-centre dot, no sub", () => {
    const els = stereoMixStart([{ id: "a", file_name: "PAD.wav", channels: 2 }, { id: "b", file_name: "VOX.wav", channels: 1 }], { songId: "s", userId: "u", newId });
    expect(els).toHaveLength(3);
    expect(els.map((e) => [e.x, e.y, e.z])).toEqual([[-1, 1, 0], [1, 1, 0], [0, 1, 0]]);
    expect(els[0]!.linked_element_id).toBe(els[1]!.id);
    expect(els.every((e) => e.sub_send === 0 && e.mode === "point")).toBe(true);
  });
});

describe("worker job transitions", () => {
  it("allows queued→running and running→running/done/failed only", () => {
    expect(canTransition("queued", "running")).toBe(true);
    expect(canTransition("running", "running")).toBe(true);
    expect(canTransition("running", "done")).toBe(true);
    expect(canTransition("running", "failed")).toBe(true);
    expect(canTransition("queued", "done")).toBe(false);
  });
  it("never changes a finished job", () => {
    for (const f of ["done", "failed", "cancelled"]) for (const t of ["running", "done", "failed"]) expect(canTransition(f, t)).toBe(false);
  });
});

describe("monitoring seed", () => {
  it("headphones active, 9.1.6 speakers on outputs 1-16", () => {
    const [h, s] = seedProfiles("u");
    expect(h!.active).toBe(true);
    expect(s!.active).toBe(false);
    expect(s!.output_map).toMatchObject({ L: 1, R: 2, C: 3, SUB: 4, Rtr: 16 });
  });
});

describe("layout v2", () => {
  const song = { id: "s", title: "T", artist: "", sample_rate: 48000, bed_format: "7.1.2", stems_folder: "", output_folder: "", stereo_reference_path: null, bpm: 96, master_fx: { limiter_on: true, ceiling_dbtp: -1 }, master_inserts: [] } as unknown as Song;
  const [el] = elementsForStem({ id: "st", file_name: "V.wav", channels: 1 }, { mode: "mono" }, ctx);
  el!.mode = "speakers";
  el!.speaker_levels = { C: 1, Lss: 0.5 };
  el!.sub_send = 0.3;
  const sp: Space = { id: "sp", song_id: "s", user_id: "u1", name: "Plate", plugin_id: "valhalla.vv", params: { mix: 1 }, inserts: [], speaker_levels: { Lrs: 1 }, tail_travel: 0.4, gain_db: -2, mute: false, colour: "#fff", sort_order: 0 };
  const layout = buildLayout(song, [el!], [{ id: "st", file_name: "V.wav" }], [], {
    spaces: [sp],
    sends: [{ id: "x", element_id: el!.id, space_id: "sp", user_id: "u1", amount: 0.6 }],
    sections: [{ id: "sec", song_id: "s", user_id: "u1", name: "Hook", start_s: 10, end_s: 20, colour: "#fff" }],
    monitor: { name: "Headphones", kind: "headphones" },
  });
  it("carries song, element, space and monitor fields", () => {
    expect(layout.schema).toBe("atmos-layout/2");
    expect(layout.speaker_layout).toBe("9.1.6");
    expect(layout.song.bpm).toBe(96);
    expect(layout.song.sections).toEqual([{ name: "Hook", start_s: 10, end_s: 20 }]);
    expect(layout.song.master_fx).toEqual({ limiter_on: true, ceiling_dbtp: -1 });
    expect(layout.elements[0]).toMatchObject({ mode: "speakers", speaker_levels: { C: 1, Lss: 0.5 }, sub_send: 0.3, keep_in_mains: true, sends: [{ space_id: "sp", amount: 0.6 }] });
    expect(layout.spaces[0]).toMatchObject({ id: "sp", plugin_id: "valhalla.vv", speaker_levels: { Lrs: 1 }, tail_travel: 0.4, keyframes: [] });
    expect(layout.monitor).toEqual({ name: "Headphones", kind: "headphones" });
  });
  it("round-trips with remapped sends", () => {
    const p = parseLayout(JSON.stringify(layout));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const rows = layoutToRows(p.layout, { songId: "s2", userId: "u1", stems: [], newId, palette: ["#fff"] });
    expect(rows.spaces).toHaveLength(1);
    expect(rows.sends[0]!.space_id).toBe(rows.spaces[0]!.id);
    expect(rows.sends[0]!.element_id).toBe(rows.elements[0]!.id);
    expect(rows.sections[0]!.name).toBe("Hook");
  });
  it("still imports atmos-layout/1 with defaults", () => {
    const v1 = { schema: "atmos-layout/1", song: { id: "s", title: "", artist: "", sample_rate: 48000, bed_format: "7.1.2", stems_folder: "", output_folder: "", stereo_reference_path: null }, elements: [{ id: "e", name: "A", kind: "object", bed_channel: null, stem_file: null, stem_channel: "mono", x: 0, y: 0, z: 0, size: 0, gain_db: 0, mute: false, binaural_mode: "mid", linked_element_id: null, keyframes: [] }] };
    const p = parseLayout(v1);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.layout.schema).toBe("atmos-layout/2");
    expect(p.layout.song.bpm).toBe(120);
    expect(p.layout.spaces).toEqual([]);
    expect(p.layout.elements[0]).toMatchObject({ mode: "point", sub_send: 0, keep_in_mains: true, sends: [], inserts: [] });
  });
  it("rejects a send to a missing space", () => {
    const bad = structuredClone(layout);
    bad.elements[0]!.sends = [{ space_id: "nope", amount: 1 }];
    expect(parseLayout(bad).ok).toBe(false);
  });
});
