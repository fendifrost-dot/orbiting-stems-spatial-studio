import { useState } from "react";
import { Search } from "lucide-react";
import { updateElement } from "@/lib/atmos/ops";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEditor } from "./editor";

export function ElementList() {
  const ed = useEditor();
  const [q, setQ] = useState("");
  const [multi, setMulti] = useState(false);
  const list = [...ed.elements].sort((a, b) => a.sort_order - b.sort_order).filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: string) => {
    if (multi) ed.setSelected(ed.selected.includes(id) ? ed.selected.filter((s) => s !== id) : [...ed.selected, id]);
    else ed.setSelected([id]);
  };
  return (
    <div className="rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border p-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search elements" placeholder="Search elements" value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-9 text-base sm:text-sm" />
        </div>
        <Button variant={multi ? "default" : "outline"} className="h-11" onClick={() => setMulti(!multi)} aria-pressed={multi}>
          Multi
        </Button>
        {multi ? (
          <Button variant="ghost" className="h-11" onClick={() => ed.setSelected(list.filter((e) => e.kind === "object").map((e) => e.id))}>
            All
          </Button>
        ) : null}
      </div>
      {list.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{ed.elements.length ? "No matches." : "No elements yet. Choose how stems enter the mix on the Stems tab."}</p> : null}
      <ul className="max-h-[28rem] overflow-y-auto">
        {list.map((e) => {
          const sel = ed.selected.includes(e.id);
          return (
            <li key={e.id} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-border/60 last:border-0", sel && "bg-accent")}>
              <button type="button" className="flex min-h-12 min-w-0 items-center gap-2 px-3 text-left" onClick={() => toggle(e.id)} aria-pressed={sel}>
                <span className={cn("size-3 shrink-0 rounded-full", e.kind === "bed" && "border-2 bg-transparent!")} style={{ background: e.colour, borderColor: e.colour }} />
                <span className="truncate text-sm">{e.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{e.kind === "bed" ? e.bed_channel : e.linked_element_id ? "pair" : ""}</span>
              </button>
              <div className="flex shrink-0 gap-1 pr-2">
                <button type="button" aria-label={`Mute ${e.name}`} aria-pressed={e.mute} onClick={() => ed.commit((s) => updateElement(s, e.id, { mute: !e.mute }))} className={cn("size-10 rounded-md border border-border text-xs font-bold", e.mute ? "bg-destructive text-destructive-foreground" : "text-muted-foreground")}>
                  M
                </button>
                <button type="button" aria-label={`Solo ${e.name}`} aria-pressed={e.solo} onClick={() => ed.commit((s) => updateElement(s, e.id, { solo: !e.solo }))} className={cn("size-10 rounded-md border border-border text-xs font-bold", e.solo ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                  S
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
