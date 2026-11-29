import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowUp, GripVertical, Plug, Plus, Search, X } from "lucide-react";
import { workersQuery } from "@/lib/atmos/queries";
import { CATEGORIES, categorize, choiceIndex, choiceValue, moveItem, newInsert, pluginStatus, pluginsFromCapabilities, type PluginCategory, type PluginInfo } from "@/lib/atmos/plugins";
import type { Insert } from "@/lib/atmos/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export function usePlugins() {
  const { data: workers = [] } = useQuery(workersQuery());
  return useMemo(() => pluginsFromCapabilities(workers.map((w) => w.capabilities)), [workers]);
}

/**
 * A chain of plug-in cards. onLive is called while a slider moves, onChange when an edit is final.
 */
export function PluginRack({ value, onChange, onLive, onLiveEnd, title = "Plug-ins" }: { value: Insert[]; onChange: (v: Insert[]) => void; onLive?: (v: Insert[]) => void; onLiveEnd?: () => void; title?: string }) {
  const plugins = usePlugins();
  const byId = new Map(plugins.map((p) => [p.id, p]));
  const [picker, setPicker] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const live = onLive ?? onChange;
  const setAt = (i: number, ins: Insert, isLive = false) => (isLive ? live : onChange)(value.map((x, j) => (j === i ? ins : x)));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</span>
        <Button variant="secondary" className="h-10" onClick={() => setPicker(true)}><Plus className="size-4" /> Add plug-in</Button>
      </div>
      {value.length === 0 ? <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">No plug-ins. The engine runs these in order.</p> : null}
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
            className={cn("space-y-2 rounded-xl border border-border bg-secondary/60 p-3", ins.bypass && "opacity-55", dragFrom === i && "ring-2 ring-primary")}
          >
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
              <GripVertical className="size-4 cursor-grab text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{i + 1}. {ins.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">{info ? info.maker : "Not reported by the engine right now"}</div>
              </div>
              <div className="flex shrink-0 items-center">
                <Button variant="ghost" size="icon" className="size-9" aria-label="Move up" disabled={i === 0} onClick={() => onChange(moveItem(value, i, i - 1))}><ArrowUp className="size-4" /></Button>
                <Button variant="ghost" size="icon" className="size-9" aria-label="Move down" disabled={i === value.length - 1} onClick={() => onChange(moveItem(value, i, i + 1))}><ArrowDown className="size-4" /></Button>
                <Button variant="ghost" size="icon" className="size-9" aria-label={`Remove ${ins.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><X className="size-4" /></Button>
              </div>
            </div>
            {st && st.kind !== "ok" ? <StatusLine p={info!} /> : null}
            <label className="flex min-h-10 items-center justify-between text-sm">Bypass <Switch checked={ins.bypass} onCheckedChange={(v) => setAt(i, { ...ins, bypass: v })} /></label>
            {params.map((p) => {
              const v = ins.params[p.name] ?? p.default;
              return (
                <div key={p.name} className="space-y-1">
                  <div className="flex justify-between text-xs"><span className="text-muted-foreground">{p.label}</span>{!p.choices ? <span className="font-mono">{v.toFixed(2)}</span> : null}</div>
                  {p.choices ? (
                    <Select value={String(choiceIndex(v, p.choices.length))} onValueChange={(c) => setAt(i, { ...ins, params: { ...ins.params, [p.name]: choiceValue(Number(c), p.choices!.length) } })}>
                      <SelectTrigger className="h-10" aria-label={p.label}><SelectValue /></SelectTrigger>
                      <SelectContent>{p.choices.map((c, ci) => <SelectItem key={ci} value={String(ci)}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : (
                    <Slider aria-label={p.label} className="py-2" min={0} max={1} step={0.01} value={[v]} onValueChange={([nv]) => nv !== undefined && setAt(i, { ...ins, params: { ...ins.params, [p.name]: nv } }, true)} onValueCommit={() => onLiveEnd?.()} />
                  )}
                </div>
              );
            })}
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

function PluginPicker({ open, onOpenChange, plugins, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; plugins: PluginInfo[]; onPick: (p: PluginInfo) => void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<PluginCategory | "All">("All");
  const list = plugins.filter((p) => (cat === "All" || categorize(p.name) === cat) && `${p.name} ${p.maker}`.toLowerCase().includes(q.toLowerCase()));
  const groups = new Map<string, PluginInfo[]>();
  for (const p of list) groups.set(p.maker, [...(groups.get(p.maker) ?? []), p]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add plug-in</DialogTitle>
          <DialogDescription>Plug-ins your engine reported. Unusable ones are listed with the reason.</DialogDescription>
        </DialogHeader>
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
