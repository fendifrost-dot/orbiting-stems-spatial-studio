import { createFileRoute, Link, notFound, Outlet, useLocation } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ChevronLeft, Redo2, Undo2 } from "lucide-react";
import { songQuery } from "@/lib/atmos/queries";
import { EditorProvider, useEditor } from "@/components/atmos/editor";
import { PreviewProvider, TransportBar } from "@/components/atmos/preview";
import { SongMenu } from "@/components/atmos/song-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/songs/$songId")({
  loader: async ({ context, params }) => {
    const b = await context.queryClient.ensureQueryData(songQuery(params.songId));
    if (!b) throw notFound();
    return { title: b.song.title };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.title} — Stem to Atmos` : "Song — Stem to Atmos" },
      { name: "description", content: "Place stems in the room, automate, preview and render." },
      { property: "og:title", content: loaderData ? loaderData.title : "Song" },
      { property: "og:description", content: "Place stems in the room, automate, preview and render." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SongLayout,
  errorComponent: ({ error }) => <p className="p-6 text-destructive">{error instanceof Error ? error.message : "Could not load the song."}</p>,
  notFoundComponent: () => (
    <div className="p-6">
      <p>This song does not exist.</p>
      <Link to="/songs" className="text-primary underline">Back to songs</Link>
    </div>
  ),
});

function SongLayout() {
  const { songId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const { data } = useSuspenseQuery(songQuery(songId));
  if (!data) return null;
  return (
    <EditorProvider key={songId} bundle={data} userId={user.id}>
      <PreviewProvider>
        <SongFrame />
      </PreviewProvider>
    </EditorProvider>
  );
}

const TABS = [
  { to: "/songs/$songId/stems", label: "Stems" },
  { to: "/songs/$songId/room", label: "Room" },
  { to: "/songs/$songId/timeline", label: "Timeline" },
  { to: "/songs/$songId/render", label: "Render" },
] as const;

function SongFrame() {
  const ed = useEditor();
  const loc = useLocation();
  const showTransport = /\/(room|timeline)$/.test(loc.pathname);
  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b border-border">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2">
          <Button asChild variant="ghost" size="icon" className="size-11 shrink-0">
            <Link to="/songs" aria-label="All songs"><ChevronLeft className="size-5" /></Link>
          </Button>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{ed.song.title}</div>
            <div className="truncate text-xs text-muted-foreground">
              {ed.song.artist || "—"} · bed {ed.song.bed_format} · {ed.saving ? "Saving…" : "Saved"}
            </div>
          </div>
          <Button variant="ghost" size="icon" className="size-11" onClick={ed.undo} disabled={!ed.canUndo} aria-label="Undo"><Undo2 className="size-5" /></Button>
          <Button variant="ghost" size="icon" className="size-11" onClick={ed.redo} disabled={!ed.canRedo} aria-label="Redo"><Redo2 className="size-5" /></Button>
          <SongMenu />
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-3">
          {TABS.map((t) => (
            <Link
              key={t.to}
              to={t.to}
              params={{ songId: ed.song.id }}
              className="flex min-h-11 items-center border-b-2 border-transparent px-4 text-sm text-muted-foreground"
              activeProps={{ className: cn("border-primary! text-foreground") }}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
      {showTransport ? (
        <div className="sticky bottom-0 z-20">
          <TransportBar />
        </div>
      ) : null}
    </div>
  );
}
