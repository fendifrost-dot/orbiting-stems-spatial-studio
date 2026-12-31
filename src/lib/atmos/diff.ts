/** Structural equality for editor rows. Shared references count as equal; nested JSON is compared field by field. */
export function rowEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!rowEqual(a[i], b[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = Object.keys(ao);
  if (keys.length !== Object.keys(bo).length) return false;
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(bo, k)) return false;
    if (!rowEqual(ao[k], bo[k])) return false;
  }
  return true;
}

export function sameRows(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return changedById(a, b);
  return true;
}

function changedById(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  const am = new Map(a.map((x) => [x.id, x]));
  if (am.size !== b.length) return false;
  for (const row of b) {
    const prev = am.get(row.id);
    if (prev === undefined || (prev !== row && !rowEqual(prev, row))) return false;
  }
  return true;
}

/** Rows to write. Unchanged references and equal rows are left out. */
export function changedRows<T extends { id: string }>(prev: readonly T[], next: readonly T[]): { upserts: T[]; deletes: string[] } {
  if (prev === next) return { upserts: [], deletes: [] };
  const am = new Map(prev.map((x) => [x.id, x]));
  const seen = new Set<string>();
  const upserts: T[] = [];
  for (const row of next) {
    seen.add(row.id);
    const old = am.get(row.id);
    if (old !== row && !rowEqual(old, row)) upserts.push(row);
  }
  const deletes: string[] = [];
  for (const row of prev) if (!seen.has(row.id)) deletes.push(row.id);
  return { upserts, deletes };
}
