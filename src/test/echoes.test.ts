import { describe, expect, it } from "vitest";
import {
  appendStep,
  echoWarnings,
  moveStep,
  newEcho,
  noteSeconds,
  readEchoes,
  removeStep,
  repeatSchedule,
  repeatTargets,
  stepsOnSpeaker,
  toggleInLastStep,
  writeEchoes,
  type Echo,
} from "@/lib/atmos/echoes";
import { buildLayout, layoutToRows, parseLayout } from "@/lib/atmos/layout";
import { readMasterFx } from "@/lib/atmos/tone";
import type { Element, Song } from "@/lib/atmos/types";

let n = 0;
const id = () => `id${++n}`;

describe("echo timing and repeats (same maths as the engine)", () => {
  it("note values at a tempo", () => {
    expect(noteSeconds("1/4", 120)).toBeCloseTo(0.5);
    expect(noteSeconds("1/4", 117)).toBeCloseTo(0.51282, 4); // the LUNA delay on Direct Competitors: 512.8 ms
    expect(noteSeconds("1/8d", 120)).toBeCloseTo(0.375);
    expect(noteSeconds("1/8t", 120)).toBeCloseTo(1 / 6);
    expect(noteSeconds("3/16", 120)).toBeCloseTo(0.375);
    expect(noteSeconds({ ms: 350 }, 0)).toBeCloseTo(0.35);
    expect(noteSeconds("1/4", 0)).toBeNull();
    expect(noteSeconds("nonsense", 120)).toBeNull();
  });

  it("where repeats go after the path", () => {
    const p: Echo["path"] = [["L"], ["Lss"], ["Lrs"]];
    expect(repeatTargets(p, 5, "cycle").map((g) => g[0])).toEqual(["L", "Lss", "Lrs", "L", "Lss"]);
    expect(repeatTargets(p, 5, "hold").map((g) => g[0])).toEqual(["L", "Lss", "Lrs", "Lrs", "Lrs"]);
    expect(repeatTargets(p, 7, "bounce").map((g) => g[0])).toEqual([
      "L",
      "Lss",
      "Lrs",
      "Lss",
      "L",
      "Lss",
      "Lrs",
    ]);
    expect(repeatTargets(p, 5, "stop")).toHaveLength(3);
  });

  it("repeat levels fall by the feedback until -60 dB", () => {
    const e = {
      ...newEcho(0, id),
      feedback: 0.5,
      path: [["L"], ["R"]] as Echo["path"],
      after_path: "cycle" as const,
    };
    const s = repeatSchedule(e, 120);
    expect(s[0]).toMatchObject({ index: 1, time_s: 0.5, level_db: 0, speakers: ["L"] });
    expect(s[1]!.level_db).toBeCloseTo(-6.02, 1);
    expect(s[1]!.speakers).toEqual(["R"]);
    expect(s.at(-1)!.level_db).toBeGreaterThanOrEqual(-66);
    expect(s).toHaveLength(10); // 0.5^9 is -54 dB, 0.5^10 would be -60.2
  });

  it("feedback 0 is a single repeat; a measured shape sets the first repeats", () => {
    expect(repeatSchedule({ ...newEcho(0, id), feedback: 0 }, 120)).toHaveLength(1);
    const luna = {
      ...newEcho(0, id),
      feedback: 0,
      path: [["L"], ["R"]] as Echo["path"],
      repeat_db: [0, -1.6, -22.2, -25.5],
    };
    expect(repeatSchedule(luna, 117).map((r) => r.level_db)).toEqual([0, -1.6, -22.2, -25.5]);
  });

  it("stops at the end of the song", () => {
    expect(repeatSchedule({ ...newEcho(0, id), feedback: 0.9 }, 120, 3).length).toBeLessThanOrEqual(
      5,
    );
  });
});

describe("editing the path", () => {
  it("click adds a repeat, shift-click groups, steps move and go", () => {
    let p: Echo["path"] = [];
    p = appendStep(p, "L");
    p = appendStep(p, "Lss");
    p = toggleInLastStep(p, "Rss");
    expect(p).toEqual([["L"], ["Lss", "Rss"]]);
    p = toggleInLastStep(p, "Rss");
    expect(p).toEqual([["L"], ["Lss"]]);
    p = moveStep(p, 1, -1);
    expect(p).toEqual([["Lss"], ["L"]]);
    expect(moveStep(p, 0, -1)).toEqual(p);
    p = appendStep(p, "L");
    expect(stepsOnSpeaker(p, "L")).toEqual([2, 3]);
    expect(removeStep(p, 0)).toEqual([["L"], ["L"]]);
  });

  it("warns about combing, big groups and no sends", () => {
    const e = { ...newEcho(0, id), time: { ms: 12 }, path: [["L", "R", "C"]] as Echo["path"] };
    const w = echoWarnings(e, 120).join(" ");
    expect(w).toContain("comb");
    expect(w).toContain("3+ speakers");
    expect(w).toContain("Nothing is sent");
  });
});

describe("storage in master_fx", () => {
  it("round-trips and keeps the limiter settings", () => {
    const e = {
      ...newEcho(0, id),
      sends: [
        { element_id: "a", amount: 0.3 },
        { element_id: "b", amount: 0 },
      ],
    };
    const fx = writeEchoes({ limiter_on: true, ceiling_dbtp: -1.5 }, [e]);
    expect(fx["limiter_on"]).toBe(true);
    const back = readEchoes(fx);
    expect(back[0]!.path).toEqual(e.path);
    expect(back[0]!.sends).toEqual([{ element_id: "a", amount: 0.3 }]); // zero sends are dropped
  });

  it("toggling the limiter does not wipe the echoes", () => {
    const fx = writeEchoes({ limiter_on: false, ceiling_dbtp: -1 }, [newEcho(0, id)]);
    const toggled = { ...readMasterFx(fx), limiter_on: true }; // what the limiter button saves
    expect(readEchoes(toggled)).toHaveLength(1);
  });

  it("repairs malformed data", () => {
    const r = readEchoes({
      echoes: [
        {
          id: "x",
          time: "bad",
          feedback: 3,
          path: ["SUB", ["L", "L", "Nope"]],
          after_path: "sideways",
        },
        { nope: 1 },
      ],
    });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ time: "1/4", feedback: 0.95, path: [["L"]], after_path: "cycle" });
  });
});

describe("layout: echoes reach the engine and come back", () => {
  const song: Song = {
    id: "s",
    user_id: "u",
    title: "T",
    artist: "",
    stems_folder: "/stems",
    output_folder: "/out",
    sample_rate: 48000,
    bed_format: "7.1.2",
    stereo_reference_path: null,
    duration_s: 10,
    master_inserts: [],
    bpm: 117,
    master_fx: {},
    status: "draft",
    created_at: "",
    updated_at: "",
  };
  const el = {
    id: "vox",
    song_id: "s",
    user_id: "u",
    stem_id: "st",
    stem_channel: "mono",
    name: "Vox",
    kind: "object",
    bed_channel: null,
    x: 0,
    y: 1,
    z: 0,
    size: 0,
    gain_db: 0,
    mute: false,
    solo: false,
    binaural_mode: "mid",
    linked_element_id: null,
    colour: "#fff",
    sort_order: 0,
    inserts: [],
    mode: "point",
    speaker_levels: {},
    diffuse: 0,
    sub_send: 0,
    keep_in_mains: true,
    fx: {},
  } as unknown as Element;

  it("exports the engine's format and imports it again", () => {
    const echo = {
      ...newEcho(0, id),
      path: [["L"], ["Lss"], ["Lrs", "Rrs"]] as Echo["path"],
      sends: [
        { element_id: "vox", amount: 0.25 },
        { element_id: "deleted", amount: 0.5 },
      ],
    };
    const layout = buildLayout(
      { ...song, master_fx: writeEchoes({ limiter_on: true, ceiling_dbtp: -1 }, [echo]) },
      [el],
      [{ id: "st", file_name: "V.wav" }],
      [],
    );
    expect(layout.song.master_fx).toEqual({ limiter_on: true, ceiling_dbtp: -1 }); // echoes are not left inside master_fx
    expect(layout.echoes).toHaveLength(1);
    expect(layout.echoes[0]).toMatchObject({
      id: echo.id,
      time: "1/4",
      path: [["L"], ["Lss"], ["Lrs", "Rrs"]],
      after_path: "cycle",
    });
    expect(layout.elements[0]!.sends).toEqual([{ echo_id: echo.id, amount: 0.25 }]); // the deleted element's send is gone

    const p = parseLayout(JSON.stringify(layout));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const rows = layoutToRows(p.layout, {
      songId: "s2",
      userId: "u",
      stems: [{ id: "st2", file_name: "V.wav" }],
      newId: id,
      palette: ["#fff"],
    });
    expect(rows.echoes).toHaveLength(1);
    expect(rows.echoes[0]!.path).toEqual(echo.path);
    expect(rows.echoes[0]!.sends).toEqual([{ element_id: rows.elements[0]!.id, amount: 0.25 }]); // remapped to the new element id
    expect(rows.sends).toHaveLength(0); // no Space send was invented
  });

  it("reads engine layouts whose path steps are single speakers, and rejects sends to missing echoes", () => {
    const layout = buildLayout(song, [el], [{ id: "st", file_name: "V.wav" }], []);
    const engineStyle = {
      ...layout,
      echoes: [{ id: "e1", time: "1/8d", feedback: 0.4, path: ["L", "Lss", ["Lrs", "Rrs"]] }],
    };
    const p = parseLayout(JSON.stringify(engineStyle));
    expect(p.ok && p.layout.echoes[0]!.path).toEqual([["L"], ["Lss"], ["Lrs", "Rrs"]]);
    const bad = {
      ...layout,
      elements: [{ ...layout.elements[0]!, sends: [{ echo_id: "missing", amount: 0.2 }] }],
    };
    const q = parseLayout(JSON.stringify(bad));
    expect(q.ok).toBe(false);
  });
});
