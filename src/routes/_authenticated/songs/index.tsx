import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ChevronRight, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { songsQuery } from "@/lib/atmos/queries";
import { createDemoSong } from "@/lib/atmos/demo";
import { evaluateReport } from "@/lib/atmos/report";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge, PassBadge } from "@/components/atmos/badges";
import { fmtTime } from "@/components/atmos/format";

export const Route = createFileRoute("/_authenticated/songs/")({
  head: () => ({
    meta: [
      { title: "Songs — Stem to Atmos" },
      { name: "description", content: "Your songs and their latest immersive renders." },
      { property: "og:title", content: "Songs — Stem to Atmos" },
      { property: "og:description", content: "Your songs and their latest immersive renders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(songsQuery()),
  component: SongsPage,
  errorComponent: ({ error }) => <p className="p-6 text-destructive">{error instanceof Error ? error.message : "Could not load songs."}</p>,
  notFoundComponent: () => <p className="p-6">Not found.</p>,
});

function SongsPage() {
  const { data: songs } = useSuspenseQuery(songsQuery());
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const demo = useMutation({
    mutationFn: () => createDemoSong(user.id),
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ["songs"] });
      navigate({ to: "/songs/$songId/room", params: { songId: id } });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold">Songs</h1>
        <Button variant="outline" className="h-11" onClick={() => demo.mutate()} disabled={demo.isPending}>
          <Sparkles className="size-4" /> {demo.isPending ? "Creating…" : "Load demo song"}
        </Button>
        <Button className="h-11" onClick={() => setOpen(true)}>
          <Plus className="size-4" /> New song
        </Button>
      </div>
      {songs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
          No songs yet. Create one, or load the demo song to try every screen before your engine is connected.
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {songs.map((s) => {
            const r = s.lastRender;
            const evalr = r?.status === "done" ? evaluateReport(r.report) : null;
            return (
              <li key={s.id}>
                <Link to="/songs/$songId/room" params={{ songId: s.id }} className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 hover:bg-accent/50">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{s.title}</div>
                    <div className="truncate text-sm text-muted-foreground">
                      {s.artist || "—"} · {s.bed_format} · {s.sample_rate / 1000} kHz · {fmtTime(s.duration_s)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge status={s.status} />
                    {r ? r.status === "done" ? <PassBadge pass={evalr?.pass ?? null} /> : <StatusBadge status={`render ${r.status}`} /> : null}
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <NewSongDialog open={open} onOpenChange={setOpen} userId={user.id} />
    </main>
  );
}

function NewSongDialog({ open, onOpenChange, userId }: { open: boolean; onOpenChange: (v: boolean) => void; userId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({ title: "", artist: "", stems_folder: "", output_folder: "" });
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("songs").insert({ ...f, user_id: userId }).select("id").single();
      if (error) throw error;
      return data.id;
    },
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: ["songs"] });
      onOpenChange(false);
      navigate({ to: "/songs/$songId/stems", params: { songId: id } });
    },
    onError: (e) => toast.error(e.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  const field = (k: keyof typeof f, label: string, placeholder: string, required = false) => (
    <div className="space-y-2">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} required={required} placeholder={placeholder} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="h-12 font-mono text-base sm:text-sm" />
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New song</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {field("title", "Title", "Song title", true)}
          {field("artist", "Artist", "Artist")}
          {field("stems_folder", "Stems folder (on your Mac)", "/Users/you/Music/Stems/Song", true)}
          {field("output_folder", "Output folder (on your Mac)", "/Users/you/Music/Atmos/Song", true)}
          <DialogFooter>
            <Button type="submit" className="h-11" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create song"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
