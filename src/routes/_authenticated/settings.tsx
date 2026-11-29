import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { tokensQuery, workersQuery } from "@/lib/atmos/queries";
import { generateToken, sha256Hex } from "@/lib/atmos/token";
import { ago } from "@/components/atmos/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Stem to Atmos" },
      { name: "description", content: "Engine status and worker tokens." },
      { property: "og:title", content: "Settings — Stem to Atmos" },
      { property: "og:description", content: "Engine status and worker tokens." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

const PROJECT_ID = "c11f58cd-c6fc-4834-84d3-9743918d5886";
const API_URLS = [
  { label: "Published app", url: `https://project--${PROJECT_ID}.lovable.app/api/public/worker-api` },
  { label: "Preview (latest changes)", url: `https://project--${PROJECT_ID}-dev.lovable.app/api/public/worker-api` },
];

function copy(text: string, what = "Copied") {
  void navigator.clipboard.writeText(text);
  toast.success(what);
}

function SettingsPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const { data: workers = [] } = useQuery(workersQuery());
  const { data: tokens = [] } = useQuery(tokensQuery());
  const [name, setName] = useState("Studio Mac");
  const [shown, setShown] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      const token = generateToken();
      const token_hash = await sha256Hex(token);
      const { error } = await supabase.from("worker_tokens").insert({ name: name.trim() || "Worker", token_hash, user_id: user.id });
      if (error) throw error;
      return token;
    },
    onSuccess: (t) => {
      setShown(t);
      void qc.invalidateQueries({ queryKey: ["worker_tokens"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("worker_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["worker_tokens"] }),
    onError: (e) => toast.error(e.message),
  });

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h2 className="font-semibold">Engine status</h2>
        {workers.length === 0 ? <p className="text-sm text-muted-foreground">No engine has checked in yet. Create a token below and start the worker on your Mac.</p> : null}
        <ul className="divide-y divide-border">
          {workers.map((w) => {
            const online = Date.now() - new Date(w.last_seen_at).getTime() < 60_000;
            return (
              <li key={w.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{w.name}</div>
                  <div className="truncate text-xs text-muted-foreground">version {w.version ?? "—"} · last seen {ago(w.last_seen_at)}</div>
                </div>
                <span className={cn("flex shrink-0 items-center gap-2 text-sm", online ? "text-success" : "text-muted-foreground")}>
                  <span className={cn("size-2.5 rounded-full", online ? "bg-success" : "bg-muted-foreground")} /> {online ? "Online" : "Offline"}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h2 className="font-semibold">Worker connection</h2>
        <p className="text-sm text-muted-foreground">Your engine sends POST requests with a JSON body {"{action, …}"} and the header “Authorization: Bearer &lt;token&gt;”.</p>
        {API_URLS.map((u) => (
          <div key={u.url} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">{u.label}</div>
              <div className="truncate font-mono text-xs">{u.url}</div>
            </div>
            <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Copy ${u.label} URL`} onClick={() => copy(u.url, "URL copied")}><Copy className="size-4" /></Button>
          </div>
        ))}
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h2 className="font-semibold">Worker tokens</h2>
        <div className="flex gap-2">
          <Input aria-label="Token name" value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base sm:text-sm" />
          <Button className="h-11 shrink-0" onClick={() => create.mutate()} disabled={create.isPending}><KeyRound className="size-4" /> Create worker token</Button>
        </div>
        <ul className="divide-y divide-border">
          {tokens.map((t) => (
            <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
              <div className="min-w-0">
                <div className={cn("truncate font-medium", t.revoked_at && "line-through opacity-60")}>{t.name}</div>
                <div className="truncate text-xs text-muted-foreground">created {ago(t.created_at)} · last used {ago(t.last_used_at)}{t.revoked_at ? ` · revoked ${ago(t.revoked_at)}` : ""}</div>
              </div>
              {!t.revoked_at ? <Button variant="outline" className="h-10 shrink-0" onClick={() => confirm(`Revoke “${t.name}”? The engine using it will stop working.`) && revoke.mutate(t.id)}>Revoke</Button> : null}
            </li>
          ))}
        </ul>
      </section>

      <Dialog open={!!shown} onOpenChange={(o) => !o && setShown(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your new worker token</DialogTitle>
            <DialogDescription>Copy it now — it is shown only once. Only a fingerprint of it is stored.</DialogDescription>
          </DialogHeader>
          <div className="break-all rounded-lg border border-border bg-room p-3 font-mono text-sm">{shown}</div>
          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">Worker API URL</div>
            <div className="break-all font-mono text-xs">{API_URLS[0]!.url}</div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-11" onClick={() => copy(API_URLS[0]!.url, "URL copied")}>Copy URL</Button>
            <Button className="h-11" onClick={() => shown && copy(shown, "Token copied")}><Copy className="size-4" /> Copy token</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
