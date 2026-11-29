export const secondsPerBar = (bpm: number) => (4 * 60) / Math.max(1, bpm);

/** "bar|beat" (both 1-based) for time t at 4/4. */
export function barsBeats(t: number, bpm: number): { bar: number; beat: number; text: string } {
  const beatLen = 60 / Math.max(1, bpm);
  const beats = Math.floor(Math.max(0, t) / beatLen + 1e-9);
  const bar = Math.floor(beats / 4) + 1;
  const beat = (beats % 4) + 1;
  return { bar, beat, text: `${String(bar).padStart(3, "0")}|${beat}` };
}

/** BPM from tap times in ms (last 8 taps, gaps over 2 s start over). Null until two taps. */
export function tapTempo(taps: readonly number[]): number | null {
  const recent: number[] = [];
  for (let i = taps.length - 1; i >= 0 && recent.length < 8; i--) {
    if (recent.length && (recent[0]! - taps[i]!) > 2000) break;
    recent.unshift(taps[i]!);
  }
  if (recent.length < 2) return null;
  const gap = (recent[recent.length - 1]! - recent[0]!) / (recent.length - 1);
  if (gap <= 0) return null;
  return Math.round((60000 / gap) * 10) / 10;
}
