import { elementsForStem, stemLabel, type EntryMode } from "./factory";
import type { BedChannel, BinauralMode, Element, ElementKind, Stem } from "./types";

export interface TemplateRule {
  match: string;
  kind: ElementKind;
  bed_channel: BedChannel | null;
  x: number;
  y: number;
  z: number;
  size: number;
  gain_db: number;
  binaural_mode: BinauralMode;
  stereo_width: number; // >0 means "stereo object pair" for stereo stems
}

/** Case-insensitive; '*' is a wildcard; without '*' the pattern matches anywhere in the name. */
export function patternMatches(pattern: string, fileName: string): boolean {
  const p = pattern.trim();
  if (!p) return false;
  const esc = p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const re = new RegExp(p.includes("*") ? `^${esc}$` : esc, "i");
  return re.test(fileName);
}

/** "03_LEAD_VOX.wav" -> "LEAD_VOX" (drops extension and leading numbers). */
export function suggestPattern(fileName: string): string {
  return stemLabel(fileName).replace(/^[\d\s._-]+/, "").toUpperCase() || stemLabel(fileName).toUpperCase();
}

export function rulesFromElements(elements: readonly Element[], stems: readonly Pick<Stem, "id" | "file_name">[]): TemplateRule[] {
  const stemName = new Map(stems.map((s) => [s.id, s.file_name]));
  const seen = new Set<string>();
  const rules: TemplateRule[] = [];
  for (const e of [...elements].sort((a, b) => a.sort_order - b.sort_order)) {
    if (!e.stem_id || seen.has(e.stem_id)) continue;
    const fn = stemName.get(e.stem_id);
    if (!fn) continue;
    seen.add(e.stem_id);
    const isPair = e.kind === "object" && e.linked_element_id !== null;
    rules.push({
      match: suggestPattern(fn),
      kind: e.kind,
      bed_channel: e.kind === "bed" ? e.bed_channel : null,
      x: isPair ? 0 : e.x,
      y: e.y,
      z: e.z,
      size: e.size,
      gain_db: e.gain_db,
      binaural_mode: e.binaural_mode,
      stereo_width: isPair ? Math.abs(e.x) : 0,
    });
  }
  return rules;
}

export function applyTemplate(
  rules: readonly TemplateRule[],
  stems: readonly Pick<Stem, "id" | "file_name" | "channels">[],
  ctx: { songId: string; userId: string; newId: () => string; startOrder: number },
): { elements: Element[]; matched: string[]; unmatched: string[] } {
  const elements: Element[] = [];
  const matched: string[] = [];
  const unmatched: string[] = [];
  let order = ctx.startOrder;
  for (const stem of stems) {
    const rule = rules.find((r) => patternMatches(r.match, stem.file_name));
    if (!rule) {
      unmatched.push(stem.file_name);
      continue;
    }
    matched.push(stem.file_name);
    let entry: EntryMode;
    if (rule.kind === "bed" && rule.bed_channel) entry = { mode: "bed", channel: rule.bed_channel };
    else if (stem.channels === 2 && rule.stereo_width > 0) entry = { mode: "pair", width: rule.stereo_width };
    else entry = { mode: "mono" };
    const made = elementsForStem(stem, entry, { ...ctx, startOrder: order });
    for (const el of made) {
      el.size = rule.size;
      el.gain_db = rule.gain_db;
      el.binaural_mode = rule.binaural_mode;
      if (el.kind === "object") {
        el.y = rule.y;
        el.z = rule.z;
        if (entry.mode === "mono") el.x = rule.x;
      }
    }
    order += made.length;
    elements.push(...made);
  }
  return { elements, matched, unmatched };
}
