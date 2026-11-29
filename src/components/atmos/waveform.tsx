export function MiniWave({ peaks, className, bins = 120 }: { peaks: readonly number[] | null; className?: string; bins?: number }) {
  if (!peaks || peaks.length === 0) return <div className={className} />;
  const step = peaks.length / bins;
  const vals: number[] = [];
  for (let i = 0; i < bins; i++) {
    let m = 0;
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) m = Math.max(m, Math.abs(peaks[j] ?? 0));
    vals.push(m);
  }
  const d = vals.map((v, i) => `M${i + 0.5} ${10 - v * 9.5}V${10 + v * 9.5}`).join("");
  return (
    <svg viewBox={`0 0 ${bins} 20`} preserveAspectRatio="none" className={className} aria-hidden="true">
      <path d={d} stroke="currentColor" strokeWidth={0.7} />
    </svg>
  );
}
