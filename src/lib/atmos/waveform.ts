/** Fake-but-plausible waveform peaks (0..1) for demo stems. Deterministic per seed. */
export function demoPeaks(seed: number, n = 2000, style: "drum" | "pad" | "vocal" | "bass" = "pad"): number[] {
  let s = seed * 9301 + 49297;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const section = t < 0.08 || t > 0.94 ? 0.25 : t > 0.45 && t < 0.55 ? 0.5 : 1;
    let v: number;
    if (style === "drum") v = (i % 25 < 3 ? 0.9 : 0.15) * (0.7 + 0.3 * rnd());
    else if (style === "bass") v = 0.55 + 0.25 * Math.sin(i / 7) * rnd();
    else if (style === "vocal") v = (Math.sin(i / 40) > -0.2 ? 0.6 : 0.05) * (0.5 + 0.5 * rnd());
    else v = 0.35 + 0.15 * Math.sin(i / 90) + 0.1 * rnd();
    out.push(Math.min(1, Math.max(0, v * section)));
  }
  return out;
}

/** Combine several stems' peaks into one envelope of n bins over songDuration. */
export function combinePeaks(stems: readonly { peaks: readonly number[] | null; duration: number | null }[], songDuration: number, n = 1000): number[] {
  const out = new Array<number>(n).fill(0);
  if (songDuration <= 0) return out;
  for (const st of stems) {
    const p = st.peaks;
    if (!p || p.length === 0) continue;
    const dur = st.duration && st.duration > 0 ? st.duration : songDuration;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * songDuration;
      if (t > dur) break;
      const v = p[Math.min(p.length - 1, Math.floor((t / dur) * p.length))] ?? 0;
      out[i] = (out[i] ?? 0) + v * v;
    }
  }
  const max = Math.max(...out.map(Math.sqrt), 1e-9);
  return out.map((v) => Math.sqrt(v) / max);
}
