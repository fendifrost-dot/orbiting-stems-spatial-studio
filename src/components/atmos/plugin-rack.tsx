import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowUp, GripVertical, Plug, Plus, Search, X } from "lucide-react";
import { workersQuery } from "@/lib/atmos/queries";
import { CATEGORIES, categorize, choiceIndex, choiceValue, moveItem, newInsert, pluginStatus, pluginsFromCapabilities, type PluginCategory, type PluginInfo } from "@/lib/atmos/plugins";
import type { Insert } from "@/lib/atmos/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Knob, Led } from "@/components/studio/controls";

export function usePlugins() {
  const { data: workers = [] } = useQuery(workersQuery());
  return useMemo(() => pluginsFromCapabilities(workers.map((w) => w.capabilities)), [workers]);
}

/** Knobs (or a choice dropdown) for a plug-in's parameters. */
export function ParamKnobs({ params, values, onLive, onCommit, colour }: { params: PluginInfo["params"]; values: Record<string, number>; onLive: (v: Record<string, number>) => void; onCommit: () => void; colour?: string }) {
  if (params.length === 0) return <p className="label-xs">No parameters reported</p>;
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-3">
      {params.map((p) => {
        const v = values[p.name] ?? p.default;
        if (p.choices)
          return (
            <div key={p.name} className="flex w-28 flex-col gap-1">
              <Select value={String(choiceIndex(v, p.choices.length))} onValueChange={(c) => { onLive({ ...values, [p.name]: choiceValue(Number(c), p.choices!.length) }); onCommit(); }}>
                <SelectTrigger className="raised h-9 text-xs" aria-label={p.label}><SelectValue /></SelectTrigger>
                <SelectContent>{p.choices.map((c, ci) => <SelectItem key={ci} value={String(ci)}>{c}</SelectItem>)}</SelectContent>
              </Select>
              <span className="label-xs truncate text-[9px]">{p.label}</span>
            </div>
          );
        return <Knob key={p.name} className="w-14" label={p.label} value={v} defaultValue={p.default} colour={colour} onChange={(nv) => onLive({ ...values, [p.name]: nv })} onCommit={onCommit} format={(x) => `${Math.round(x * 100)}%`} />;
      })}
    </div>
  );
}

/**
 * A chain of plug-ins drawn as rack units with knobs. onLive is called while a knob moves, onChange when an edit is final.
 */
export function PluginRack({ value, onChange, onLive, onLiveEnd, title = "Plug-ins" }: { value: Insert[]; onChange: (v: Insert[]) => void; onLive?: (v: Insert[]) => void; onLiveEnd?: () => void; title?: string }) {
  const plugins = usePlugins();
  const byId = new Map(plugins.map((p) => [p.id, p]));
  const [picker, setPicker] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const live = onLive ?? onChange;
  const setAt = (i: number, ins: Insert, isLive = false) => (isLive ? live : onChange)(value.map((x, j) => (j === i ? ins : x)));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="label-xs">{title}</span>
        <button type="button" className="raised flex h-8 items-center gap-1 px-2 text-xs" onClick={() => setPicker(true)}><Plus className="size-3.5" /> Add plug-in</button>
      </div>
      {value.length === 0 ? <div className="rounded-[4px] border border-dashed border-border px-2 py-3 text-center label-xs">Empty rack · the engine runs these in order</div> : null}
      {value.map((ins, i) => {
        const info = byId.get(ins.plugin_id);
        const st = info ? pluginStatus(info) : null;
        const params = info?.params ?? Object.keys(ins.params).map((n) => ({ name: n, label: n, default: 0.5, choices: null }));
        return (
          <div
            key={`${ins.plugin_id}-${i}`}
            draggable
            onDragStart={() => setDragFrom(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => { if (dragFrom !== null && dragFrom !== i) onChange(moveItem(value, dragFrom, i)); setDragFrom(null); }}
            className={cn("relative rounded-[4px] border border-border bg-[linear-gradient(to_bottom,var(--raised),var(--panel))] px-5 py-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]", ins.bypass && "opacity-50", dragFrom === i && "ring-1 ring-primary")}
          >
            {/* rack ears */}
            <span className="absolute top-2 left-1.5 size-1.5 rounded-full bg-background" />
            <span className="absolute bottom-2 left-1.5 size-1.5 rounded-full bg-background" />
            <span className="absolute top-2 right-1.5 size-1.5 rounded-full bg-background" />
            <span className="absolute right-1.5 bottom-2 size-1.5 rounded-full bg-background" />
            <div className="mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5">
              <GripVertical className="size-3.5 cursor-grab text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0">
                <div className="truncate font-mono text-[11px] font-semibold uppercase tracking-wider">{ins.name}</div>
                <div className="truncate text-[10px] text-muted-foreground">{info ? info.maker : "Not reported by the engine right now"}</div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Led on={!ins.bypass} tone="green" label={ins.bypass ? `Turn on ${ins.name}` : `Bypass ${ins.name}`} onClick={() => setAt(i, { ...ins, bypass: !ins.bypass })}>{ins.bypass ? "BYP" : "ON"}</Led>
                <button type="button" className="flex size-7 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-30" aria-label="Move up" disabled={i === 0} onClick={() => onChange(moveItem(value, i, i - 1))}><ArrowUp className="size-3.5" /></button>
                <button type="button" className="flex size-7 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-30" aria-label="Move down" disabled={i === value.length - 1} onClick={() => onChange(moveItem(value, i, i + 1))}><ArrowDown className="size-3.5" /></button>
                <button type="button" className="flex size-7 items-center justify-center text-muted-foreground hover:text-destructive" aria-label={`Remove ${ins.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><X className="size-3.5" /></button>
              </div>
            </div>
            {st && st.kind !== "ok" ? <StatusLine p={info!} /> : null}
            <ParamKnobs params={params} values={ins.params} onLive={(v) => setAt(i, { ...ins, params: v }, true)} onCommit={() => (onLive ? onLiveEnd?.() : undefined)} />
          </div>
        );
      })}
      <PluginPicker open={picker} onOpenChange={setPicker} plugins={plugins} onPick={(p) => { onChange([...value, newInsert(p)]); setPicker(false); }} />
    </div>
  );
}

function StatusLine({ p }: { p: PluginInfo }) {
  const st = pluginStatus(p);
  if (st.kind === "ok") return <span className="text-[11px] text-success">Usable</span>;
  if (st.kind === "hardware") return <span className="flex items-center gap-1 text-[11px] text-primary"><Plug className="size-3" /> Needs the Apollo connected</span>;
  return <span className="flex items-start gap-1 text-[11px] text-destructive"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> Could not be loaded: {st.reason}</span>;
}

export function PluginPicker({ open, onOpenChange, plugins, onPick, title = "Add plug-in", extra }: { open: boolean; onOpenChange: (v: boolean) => void; plugins: PluginInfo[]; onPick: (p: PluginInfo) => void; title?: string; extra?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<PluginCategory | "All">("All");
  const list = plugins.filter((p) => (cat === "All" || categorize(p.name) === cat) && `${p.name} ${p.maker}`.toLowerCase().includes(q.toLowerCase()));
  const groups = new Map<string, PluginInfo[]>();
  for (const p of list) groups.set(p.maker, [...(groups.get(p.maker) ?? []), p]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Plug-ins your engine reported. Unusable ones are listed with the reason.</DialogDescription>
        </DialogHeader>
        {extra}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search plug-ins" placeholder="Search plug-ins" value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-9 text-base sm:text-sm" />
        </div>
        <div className="flex flex-wrap gap-1">
          {(["All", ...CATEGORIES] as const).map((c) => (
            <Button key={c} variant={cat === c ? "default" : "outline"} className="h-9 px-3 text-xs" onClick={() => setCat(c)}>{c}</Button>
          ))}
        </div>
        {plugins.length === 0 ? <p className="text-sm text-muted-foreground">No plug-ins reported yet. Start your engine — it sends its plug-in list when it checks in.</p> : list.length === 0 ? <p className="text-sm text-muted-foreground">No matches.</p> : null}
        {[...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([maker, ps]) => (
          <div key={maker} className="space-y-1">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{maker}</div>
            {ps.map((p) => {
              const st = pluginStatus(p);
              return (
                <button key={p.id} type="button" disabled={st.kind === "failed"} onClick={() => onPick(p)} className="flex min-h-12 w-full flex-col items-start justify-center rounded-lg border border-border px-3 py-2 text-left hover:bg-accent disabled:cursor-not-allowed disabled:opacity-70">
                  <span className="text-sm">{p.name} <span className="text-xs text-muted-foreground">· {categorize(p.name)}</span></span>
                  <StatusLine p={p} />
                </button>
              );
            })}
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}
