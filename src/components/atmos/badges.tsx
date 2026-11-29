import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const tone = /fail/.test(s) ? "border-destructive/40 text-destructive" : /running|queued|scan|render queued/.test(s) && !/scanned|rendered/.test(s) ? "border-primary/40 text-primary" : /done|rendered|scanned/.test(s) ? "border-success/40 text-success" : "border-border text-muted-foreground";
  return <span className={cn("inline-flex h-6 items-center rounded-full border px-2 text-xs capitalize", tone)}>{status.replace(/_/g, " ")}</span>;
}

export function PassBadge({ pass }: { pass: boolean | null }) {
  if (pass === null) return <span className="inline-flex h-6 items-center rounded-full border border-border px-2 text-xs text-muted-foreground">No report</span>;
  return (
    <span className={cn("inline-flex h-6 items-center rounded-full px-2 text-xs font-medium", pass ? "bg-success text-success-foreground" : "bg-destructive text-destructive-foreground")}>
      Loudness {pass ? "pass" : "fail"}
    </span>
  );
}
