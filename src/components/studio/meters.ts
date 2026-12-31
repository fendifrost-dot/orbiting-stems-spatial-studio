type LevelFn = (n: number) => void;
type MasterFn = (l: number, r: number) => void;

/** Meter levels published from the audio frame loop. Listeners paint the DOM and do not go through React. */
class MeterBus {
  master: [number, number] = [0, 0];
  levels = new Map<string, number>();
  private masterLs = new Set<MasterFn>();
  private levelLs = new Map<string, Set<LevelFn>>();

  setMaster(l: number, r: number) {
    if (Math.abs(l - this.master[0]) < 0.004 && Math.abs(r - this.master[1]) < 0.004) return;
    this.master = [l, r];
    for (const fn of this.masterLs) fn(l, r);
  }

  setLevel(id: string, n: number) {
    const prev = this.levels.get(id);
    if (prev !== undefined && Math.abs(prev - n) < 0.004) return;
    this.levels.set(id, n);
    const ls = this.levelLs.get(id);
    if (ls) for (const fn of ls) fn(n);
  }

  subscribeMaster(fn: MasterFn) {
    this.masterLs.add(fn);
    fn(this.master[0], this.master[1]);
    return () => this.masterLs.delete(fn);
  }

  subscribeLevel(id: string, fn: LevelFn) {
    let ls = this.levelLs.get(id);
    if (!ls) this.levelLs.set(id, (ls = new Set()));
    ls.add(fn);
    fn(this.levels.get(id) ?? 0);
    return () => {
      ls.delete(fn);
      if (ls.size === 0) this.levelLs.delete(id);
    };
  }
}

export const meters = new MeterBus();
