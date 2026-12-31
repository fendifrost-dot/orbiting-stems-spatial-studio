export interface Band {
  hz: number;
  db: number;
  q?: number;
}
export interface Tone {
  eq: { low_cut_hz: number; low_shelf: Band; bell1: Band & { q: number }; bell2: Band & { q: number }; high_shelf: Band };
  comp: { on: boolean; threshold_db: number; ratio: number; attack_ms: number; release_ms: number; makeup_db: number };
}
export const DEFAULT_TONE: Tone = {
  eq: { low_cut_hz: 20, low_shelf: { hz: 100, db: 0 }, bell1: { hz: 400, db: 0, q: 1 }, bell2: { hz: 3000, db: 0, q: 1 }, high_shelf: { hz: 10000, db: 0 } },
  comp: { on: false, threshold_db: -18, ratio: 2, attack_ms: 10, release_ms: 120, makeup_db: 0 },
};

/** Fill missing fields of a stored fx object with the defaults. */
export function readTone(fx: unknown): Tone {
  const f = (fx && typeof fx === "object" ? fx : {}) as Partial<Tone>;
  const e = (f.eq ?? {}) as Partial<Tone["eq"]>;
  return {
    eq: {
      low_cut_hz: e.low_cut_hz ?? DEFAULT_TONE.eq.low_cut_hz,
      low_shelf: { ...DEFAULT_TONE.eq.low_shelf, ...e.low_shelf },
      bell1: { ...DEFAULT_TONE.eq.bell1, ...e.bell1 },
      bell2: { ...DEFAULT_TONE.eq.bell2, ...e.bell2 },
      high_shelf: { ...DEFAULT_TONE.eq.high_shelf, ...e.high_shelf },
    },
    comp: { ...DEFAULT_TONE.comp, ...(f.comp ?? {}) },
  };
}

/** Approximate EQ response in dB at frequency f (for the curve drawing only). */
export function eqResponse(eq: Tone["eq"], f: number): number {
  const lo = Math.log2(f);
  let db = 0;
  if (eq.low_cut_hz > 20) db += f < eq.low_cut_hz ? -12 * (Math.log2(eq.low_cut_hz) - lo) : 0;
  const shelf = (b: Band, low: boolean) => {
    const x = (lo - Math.log2(b.hz)) * 2;
    const s = 1 / (1 + Math.exp(low ? x : -x));
    return b.db * s;
  };
  db += shelf(eq.low_shelf, true) + shelf(eq.high_shelf, false);
  for (const b of [eq.bell1, eq.bell2]) {
    const x = (lo - Math.log2(b.hz)) * Math.max(0.1, b.q) * 1.5;
    db += b.db * Math.exp(-x * x);
  }
  return Math.max(-36, Math.min(24, db));
}

export interface MasterFx {
  limiter_on: boolean;
  ceiling_dbtp: number;
}
/** The limiter settings, plus every other key stored beside them (echoes), so `{ ...readMasterFx(v), limiter_on }` keeps them. */
export const readMasterFx = (v: unknown): MasterFx => {
  const o = (v && typeof v === "object" ? v : {}) as Partial<MasterFx>;
  return { ...o, limiter_on: o.limiter_on ?? false, ceiling_dbtp: typeof o.ceiling_dbtp === "number" ? o.ceiling_dbtp : -1 };
};
