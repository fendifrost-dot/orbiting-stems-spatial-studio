import { eqResponse, readTone, type Tone } from "@/lib/atmos/tone";
import { Knob, Led, Lbl } from "./controls";

const F_MIN = 20, F_MAX = 20000;
const logF = (f: number) => (Math.log10(f) - Math.log10(F_MIN)) / (Math.log10(F_MAX) - Math.log10(F_MIN));
const fromLog = (v: number) => Math.pow(10, Math.log10(F_MIN) + v * (Math.log10(F_MAX) - Math.log10(F_MIN)));
const hz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(1)}k` : `${Math.round(f)}`);

export function EqCurve({ eq, colour }: { eq: Tone["eq"]; colour: string }) {
  const W = 280, H = 80;
  const pts = Array.from({ length: 90 }, (_, i) => {
    const f = fromLog(i / 89);
    const db = eqResponse(eq, f);
    return `${(i / 89) * W},${H / 2 - (db / 18) * (H / 2)}`;
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full rounded-[4px] border border-border bg-background" role="img" aria-label="EQ curve">
      {[100, 1000, 10000].map((f) => <line key={f} x1={logF(f) * W} x2={logF(f) * W} y1={0} y2={H} stroke="var(--border)" />)}
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--border)" />
      <polyline points={`0,${H} ${pts.join(" ")} ${W},${H}`} fill={colour} fillOpacity={0.12} stroke="none" />
      <polyline points={pts.join(" ")} fill="none" stroke={colour} strokeWidth={1.5} />
    </svg>
  );
}

/** EQ + compressor touch-ups; values live in elements.fx. */
export function ToneEditor({ fx, onLive, onCommit, colour }: { fx: unknown; onLive: (fx: Tone) => void; onCommit: () => void; colour: string }) {
  const t = readTone(fx);
  const eq = t.eq;
  const setEq = (patch: Partial<Tone["eq"]>) => onLive({ ...t, eq: { ...eq, ...patch } });
  const setComp = (patch: Partial<Tone["comp"]>) => onLive({ ...t, comp: { ...t.comp, ...patch } });
  const fk = (v: number) => logF(v);
  return (
    <div className="space-y-3">
      <Lbl>EQ</Lbl>
      <EqCurve eq={eq} colour={colour} />
      <div className="grid grid-cols-5 gap-1">
        <Knob label="Low cut" colour={colour} value={fk(eq.low_cut_hz)} defaultValue={0} onChange={(v) => setEq({ low_cut_hz: fromLog(v) })} onCommit={onCommit} format={(v) => `${hz(fromLog(v))} Hz`} />
        <div className="flex flex-col items-center gap-2">
          <Knob label="Low Hz" colour={colour} value={fk(eq.low_shelf.hz)} defaultValue={fk(100)} onChange={(v) => setEq({ low_shelf: { ...eq.low_shelf, hz: fromLog(v) } })} onCommit={onCommit} format={(v) => `${hz(fromLog(v))} Hz`} />
          <Knob label="Low dB" bipolar colour={colour} min={-12} max={12} value={eq.low_shelf.db} defaultValue={0} onChange={(v) => setEq({ low_shelf: { ...eq.low_shelf, db: v } })} onCommit={onCommit} format={(v) => `${v.toFixed(1)} dB`} />
        </div>
        {(["bell1", "bell2"] as const).map((b, i) => (
          <div key={b} className="flex flex-col items-center gap-2">
            <Knob label={`Mid ${i + 1} Hz`} colour={colour} value={fk(eq[b].hz)} defaultValue={fk(i ? 3000 : 400)} onChange={(v) => setEq({ [b]: { ...eq[b], hz: fromLog(v) } })} onCommit={onCommit} format={(v) => `${hz(fromLog(v))} Hz`} />
            <Knob label={`Mid ${i + 1} dB`} bipolar colour={colour} min={-12} max={12} value={eq[b].db} defaultValue={0} onChange={(v) => setEq({ [b]: { ...eq[b], db: v } })} onCommit={onCommit} format={(v) => `${v.toFixed(1)} dB`} />
            <Knob label="Q" size={28} colour={colour} min={0.3} max={6} value={eq[b].q} defaultValue={1} onChange={(v) => setEq({ [b]: { ...eq[b], q: v } })} onCommit={onCommit} format={(v) => `Q ${v.toFixed(1)}`} />
          </div>
        ))}
        <div className="flex flex-col items-center gap-2">
          <Knob label="High Hz" colour={colour} value={fk(eq.high_shelf.hz)} defaultValue={fk(10000)} onChange={(v) => setEq({ high_shelf: { ...eq.high_shelf, hz: fromLog(v) } })} onCommit={onCommit} format={(v) => `${hz(fromLog(v))} Hz`} />
          <Knob label="High dB" bipolar colour={colour} min={-12} max={12} value={eq.high_shelf.db} defaultValue={0} onChange={(v) => setEq({ high_shelf: { ...eq.high_shelf, db: v } })} onCommit={onCommit} format={(v) => `${v.toFixed(1)} dB`} />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border pt-3">
        <Lbl>Compressor</Lbl>
        <Led on={t.comp.on} tone="green" label="Compressor on" onClick={() => { setComp({ on: !t.comp.on }); onCommit(); }}>{t.comp.on ? "ON" : "OFF"}</Led>
      </div>
      <div className={`grid grid-cols-5 gap-1 ${t.comp.on ? "" : "opacity-40"}`}>
        <Knob label="Thresh" colour={colour} min={-48} max={0} value={t.comp.threshold_db} defaultValue={-18} onChange={(v) => setComp({ threshold_db: v })} onCommit={onCommit} format={(v) => `${v.toFixed(1)} dB`} />
        <Knob label="Ratio" colour={colour} min={1} max={10} value={t.comp.ratio} defaultValue={2} onChange={(v) => setComp({ ratio: v })} onCommit={onCommit} format={(v) => `${v.toFixed(1)}:1`} />
        <Knob label="Attack" colour={colour} min={0.1} max={100} value={t.comp.attack_ms} defaultValue={10} onChange={(v) => setComp({ attack_ms: v })} onCommit={onCommit} format={(v) => `${v.toFixed(1)} ms`} />
        <Knob label="Release" colour={colour} min={10} max={1000} value={t.comp.release_ms} defaultValue={120} onChange={(v) => setComp({ release_ms: v })} onCommit={onCommit} format={(v) => `${Math.round(v)} ms`} />
        <Knob label="Makeup" colour={colour} min={0} max={18} value={t.comp.makeup_db} defaultValue={0} onChange={(v) => setComp({ makeup_db: v })} onCommit={onCommit} format={(v) => `${v.toFixed(1)} dB`} />
      </div>
    </div>
  );
}
