import type { Insert } from "./types";

export interface PluginParam {
  name: string;
  label: string;
  default: number; // 0..1
  choices: string[] | null; // when set, value maps to index: i / (n-1)
}
export interface PluginInfo {
  id: string;
  name: string;
  maker: string;
  params: PluginParam[];
  requires_hardware: boolean;
  load_error: string | null;
}
export type PluginStatus = { kind: "ok" } | { kind: "hardware" } | { kind: "failed"; reason: string };
export type PluginCategory = "Reverbs & delays" | "Dynamics" | "EQ" | "Tape & colour" | "Other";
export const CATEGORIES: PluginCategory[] = ["Reverbs & delays", "Dynamics", "EQ", "Tape & colour", "Other"];

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Read plug-ins from workers.capabilities.plugins (all workers merged, first one wins per id). Malformed entries are kept with a reason, never dropped. */
export function pluginsFromCapabilities(caps: readonly unknown[]): PluginInfo[] {
  const out = new Map<string, PluginInfo>();
  for (const c of caps) {
    const list = c && typeof c === "object" ? (c as Record<string, unknown>)["plugins"] : null;
    if (!Array.isArray(list)) continue;
    list.forEach((raw, i) => {
      const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const id = str(p["id"]) || str(p["plugin_id"]) || `unknown-${i}`;
      if (out.has(id)) return;
      const params = Array.isArray(p["params"])
        ? (p["params"] as unknown[]).map((q, j) => {
            const o = (q && typeof q === "object" ? q : {}) as Record<string, unknown>;
            const name = str(o["name"]) || `param${j}`;
            const choices = Array.isArray(o["choices"]) ? (o["choices"] as unknown[]).map((x) => String(x)) : null;
            return { name, label: str(o["label"]) || name, default: typeof o["default"] === "number" ? clamp01(o["default"]) : 0.5, choices: choices && choices.length > 1 ? choices : null };
          })
        : [];
      const err = str(p["load_error"]) || str(p["error"]);
      out.set(id, {
        id,
        name: str(p["name"]) || id,
        maker: str(p["maker"]) || str(p["vendor"]) || "Unknown maker",
        params,
        requires_hardware: p["requires_hardware"] === true,
        load_error: err || (p["loaded"] === false ? "The engine could not load this plug-in." : null),
      });
    });
  }
  return [...out.values()];
}

export function pluginStatus(p: PluginInfo): PluginStatus {
  if (p.load_error) return { kind: "failed", reason: p.load_error };
  if (p.requires_hardware) return { kind: "hardware" };
  return { kind: "ok" };
}

export function categorize(name: string): PluginCategory {
  const n = name.toLowerCase();
  if (/reverb|verb|plate|room|hall|chamber|delay|echo|space|spring/.test(n)) return "Reverbs & delays";
  if (/eq\b|equal|pultec|filter|^eq|\beq/.test(n)) return "EQ";
  if (/comp|limit|1176|la-?2a|la-?3a|gate|expander|dynamic|de-?ess|transient|clip/.test(n)) return "Dynamics";
  if (/tape|studer|ampex|satur|colou?r|tube|preamp|neve|console|distort|drive|warm/.test(n)) return "Tape & colour";
  return "Other";
}

export function newInsert(p: PluginInfo): Insert {
  return { plugin_id: p.id, name: p.name, params: Object.fromEntries(p.params.map((q) => [q.name, q.default])), bypass: false };
}

export const choiceIndex = (v: number, n: number) => Math.round(clamp01(v) * (n - 1));
export const choiceValue = (i: number, n: number) => (n <= 1 ? 0 : i / (n - 1));

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const l = [...list];
  if (from < 0 || from >= l.length || to < 0 || to >= l.length) return l;
  const [x] = l.splice(from, 1);
  l.splice(to, 0, x as T);
  return l;
}
