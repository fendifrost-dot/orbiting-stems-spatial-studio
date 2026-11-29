export interface Preset {
  id: string;
  label: string;
  maxIntegratedLkfs: number;
  maxTruePeakDbtp: number;
}

export const APPLE_MUSIC: Preset = {
  id: "apple_music",
  label: "Apple Music: max -18 LKFS integrated, max -1 dBTP",
  maxIntegratedLkfs: -18,
  maxTruePeakDbtp: -1,
};

export interface ReportItem {
  key: string;
  label: string;
  value: string;
  pass: boolean | null; // null = informational / missing
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Duration matches the stereo reference within this many seconds. */
export const DURATION_TOLERANCE_S = 0.1;

/**
 * Expected report keys (written by the engine): integrated_lkfs, true_peak_dbtp, loudness_range_lu,
 * lfe_ok (bool) + lfe_note, duration_s, reference_duration_s, object_count, bed_count.
 */
export function evaluateReport(report: Record<string, unknown> | null, preset: Preset = APPLE_MUSIC): { items: ReportItem[]; pass: boolean | null } {
  if (!report) return { items: [], pass: null };
  const items: ReportItem[] = [];
  const lk = num(report["integrated_lkfs"]);
  items.push({ key: "integrated", label: "Integrated loudness", value: lk === null ? "—" : `${lk.toFixed(1)} LKFS`, pass: lk === null ? null : lk <= preset.maxIntegratedLkfs });
  const tp = num(report["true_peak_dbtp"]);
  items.push({ key: "true_peak", label: "True peak", value: tp === null ? "—" : `${tp.toFixed(1)} dBTP`, pass: tp === null ? null : tp <= preset.maxTruePeakDbtp });
  const lra = num(report["loudness_range_lu"]);
  items.push({ key: "lra", label: "Loudness range", value: lra === null ? "—" : `${lra.toFixed(1)} LU`, pass: null });
  const lfe = report["lfe_ok"];
  const lfeNote = typeof report["lfe_note"] === "string" ? (report["lfe_note"] as string) : "";
  items.push({ key: "lfe", label: "LFE check", value: typeof lfe === "boolean" ? (lfe ? "OK" : "Problem") + (lfeNote ? ` · ${lfeNote}` : "") : "—", pass: typeof lfe === "boolean" ? lfe : null });
  const dur = num(report["duration_s"]);
  const ref = num(report["reference_duration_s"]);
  items.push({
    key: "duration",
    label: "Duration vs stereo reference",
    value: dur === null ? "—" : ref === null ? `${dur.toFixed(2)} s (no reference)` : `${dur.toFixed(2)} s vs ${ref.toFixed(2)} s`,
    pass: dur === null || ref === null ? null : Math.abs(dur - ref) <= DURATION_TOLERANCE_S,
  });
  const oc = num(report["object_count"]);
  items.push({ key: "objects", label: "Objects", value: oc === null ? "—" : `${oc} / 118`, pass: oc === null ? null : oc <= 118 });
  const bc = num(report["bed_count"]);
  items.push({ key: "beds", label: "Bed channels", value: bc === null ? "—" : String(bc), pass: bc === null || oc === null ? null : bc + oc <= 128 });
  const judged = items.filter((i) => i.pass !== null);
  return { items, pass: judged.length === 0 ? null : judged.every((i) => i.pass) };
}
