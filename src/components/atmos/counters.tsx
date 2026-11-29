import { MAX_OBJECTS, MAX_TRACKS, countUsage } from "@/lib/atmos/counters";
import { cn } from "@/lib/utils";
import { useEditor } from "./editor";

export function UsageCounters() {
  const ed = useEditor();
  const u = countUsage(ed.elements, ed.song.bed_format);
  const item = (label: string, v: number, max: number) => (
    <div className="rounded-xl border border-border bg-card px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("font-mono text-lg", v >= max ? "text-destructive" : v > max * 0.9 ? "text-primary" : "text-foreground")}>
        {v} <span className="text-sm text-muted-foreground">/ {max}</span>
      </div>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex">
      {item("Objects used", u.objects, MAX_OBJECTS)}
      {item(`Total tracks (bed ${u.bedTracks} + objects)`, u.total, MAX_TRACKS)}
    </div>
  );
}
