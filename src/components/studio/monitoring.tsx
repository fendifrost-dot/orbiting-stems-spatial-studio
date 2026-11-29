import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { MonitorProfile } from "@/lib/atmos/monitor";
import { monitorQuery } from "@/lib/atmos/queries";
import { SPEAKERS } from "@/lib/atmos/speakers";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Knob, Lbl, Led } from "./controls";

const OUTPUTS = Array.from({ length: 32 }, (_, i) => i + 1);

export function MonitoringSettings() {
  const qc = useQueryClient();
  const { data: profiles = [] } = useQuery(monitorQuery());
  const save = async (id: string, patch: Partial<MonitorProfile>) => {
    qc.setQueryData(["monitor_profiles"], (old: MonitorProfile[] | undefined) => old?.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    const { error } = await supabase.from("monitor_profiles").update(patch as never).eq("id", id);
    if (error) toast.error("Could not save monitoring", { description: error.message });
  };
  const activate = async (id: string) => {
    const a = await supabase.from("monitor_profiles").update({ active: false }).eq("active", true);
    const b = a.error ? a : await supabase.from("monitor_profiles").update({ active: true }).eq("id", id);
    if (b.error) toast.error("Could not switch", { description: b.error.message });
    void qc.invalidateQueries({ queryKey: ["monitor_profiles"] });
  };
  return (
    <div className="divide-y divide-border">
      {profiles.map((p) => (
        <section key={p.id} className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{p.name}</div>
              <Lbl>{p.kind} · {p.layout}</Lbl>
            </div>
            <Led size="lg" tone="green" on={p.active} onClick={() => void activate(p.id)}>{p.active ? "Active" : "Use this"}</Led>
          </div>
          {p.kind === "speakers" ? <SpeakerOutputs p={p} onSave={(patch) => void save(p.id, patch)} /> : (
            <div className="flex gap-3">
              {(["L", "R"] as const).map((s) => (
                <OutputPick key={s} label={s} value={p.output_map[s] ?? (s === "L" ? 1 : 2)} onChange={(v) => void save(p.id, { output_map: { ...p.output_map, [s]: v } })} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function OutputPick({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger aria-label={`Output for ${label}`} className="raised h-8 w-14 px-1.5 font-mono text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>{OUTPUTS.map((o) => <SelectItem key={o} value={String(o)}>{o}</SelectItem>)}</SelectContent>
      </Select>
      <span className="font-mono text-[10px] text-muted-foreground">{label}</span>
    </div>
  );
}

/** The speaker map with an output number on each tile, plus level/delay trims. */
function SpeakerOutputs({ p, onSave }: { p: MonitorProfile; onSave: (patch: Partial<MonitorProfile>) => void }) {
  const pos = (s: (typeof SPEAKERS)[number]) => {
    if (s.layer === "sub") return { left: "66%", top: "2%" };
    const k = s.layer === "above" ? 0.55 : 1;
    return { left: `${50 + s.x * k * 42}%`, top: `${50 - s.y * k * 40}%` };
  };
  const dupes = new Set(Object.values(p.output_map).filter((v, i, a) => a.indexOf(v) !== i));
  return (
    <div className="space-y-3">
      <div className="relative mx-auto aspect-square w-full max-w-md rounded-[4px] border border-border bg-room">
        <div className="absolute inset-[27%] rounded-[3px] border border-dashed border-above/40" />
        {SPEAKERS.map((s) => (
          <div key={s.id} className={cn("absolute -translate-x-1/2 -translate-y-1/2", dupes.has(p.output_map[s.id] ?? -1) && "rounded-[4px] ring-1 ring-destructive")} style={pos(s)}>
            <OutputPick label={s.id} value={p.output_map[s.id] ?? s.order} onChange={(v) => onSave({ output_map: { ...p.output_map, [s.id]: v } })} />
          </div>
        ))}
      </div>
      {dupes.size ? <p className="text-xs text-destructive">Two speakers share an output number.</p> : null}
      <details>
        <summary className="label-xs cursor-pointer py-1">Trims (level and delay per speaker)</summary>
        <div className="mt-2 grid grid-cols-4 gap-3 sm:grid-cols-8">
          {SPEAKERS.map((s) => {
            const t = p.trims[s.id] ?? { db: 0, delay_ms: 0 };
            return (
              <div key={s.id} className="flex flex-col items-center gap-1">
                <Knob size={30} label={`${s.id} dB`} min={-12} max={6} bipolar value={t.db} defaultValue={0} onChange={(v) => onSave({ trims: { ...p.trims, [s.id]: { ...t, db: Math.round(v * 10) / 10 } } })} format={(v) => `${v.toFixed(1)} dB`} />
                <Knob size={26} label="ms" min={0} max={20} value={t.delay_ms} defaultValue={0} onChange={(v) => onSave({ trims: { ...p.trims, [s.id]: { ...t, delay_ms: Math.round(v * 10) / 10 } } })} format={(v) => `${v.toFixed(1)} ms`} />
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}
