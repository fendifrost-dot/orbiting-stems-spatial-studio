import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { createDemoSong } from "@/lib/atmos/demo";
import { seedProfiles } from "@/lib/atmos/monitor";
import { OWNER_ID } from "@/lib/atmos/owner";
import { songQuery, songsQuery } from "@/lib/atmos/queries";
import { EditorProvider } from "@/components/atmos/editor";
import { PlaybackProvider } from "@/components/studio/playback";
import { Studio } from "@/components/studio/studio";
import { UiProvider } from "@/components/studio/ui-state";
import { SongsPanel } from "@/components/studio/songs-panel";

const LAST_SONG_KEY = "stem-to-atmos:last-song";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { song?: string } => (typeof search["song"] === "string" ? { song: search["song"] } : {}),
  head: () => ({ meta: [{ title: "Stem to Atmos" }, { name: "description", content: "Place your stems on a 9.1.6 speaker map and queue immersive renders." }] }),
  ssr: false,
  component: StudioRoute,
});

/** First launch: the two monitoring profiles and a demo project, so the studio looks alive without the engine. */
async function bootstrap(): Promise<string | null> {
  const mp = await supabase.from("monitor_profiles").select("id").limit(1);
  if (!mp.error && (mp.data ?? []).length === 0) await supabase.from("monitor_profiles").insert(seedProfiles(OWNER_ID) as never);
  const songs = await supabase.from("songs").select("id").limit(1);
  if (songs.error) throw new Error(songs.error.message);
  if ((songs.data ?? []).length === 0) return createDemoSong(OWNER_ID);
  return null;
}

function Splash({ text }: { text: string }) {
  return <div className="flex h-dvh items-center justify-center bg-background"><span className="label-xs">{text}</span></div>;
}

function StudioRoute() {
  const { song } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const started = useRef(false);
  const { data: songs } = useQuery({ ...songsQuery(), enabled: ready });

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    bootstrap()
      .then(async (demoId) => {
        if (demoId) {
          await qc.invalidateQueries({ queryKey: ["songs"] });
          navigate({ to: "/", search: { song: demoId }, replace: true });
        }
        setReady(true);
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  }, [navigate, qc]);

  // No song in the URL: open the last one, else the newest.
  useEffect(() => {
    if (!ready || song || !songs) return;
    const last = localStorage.getItem(LAST_SONG_KEY);
    const pick = songs.find((s) => s.id === last) ?? songs[0];
    if (pick) navigate({ to: "/", search: { song: pick.id }, replace: true });
  }, [ready, song, songs, navigate]);

  useEffect(() => {
    if (song) localStorage.setItem(LAST_SONG_KEY, song);
  }, [song]);

  if (err) return <Splash text={`Could not open the studio: ${err}`} />;
  if (!ready) return <Splash text="Opening the studio…" />;
  if (!song) {
    if (songs && songs.length === 0) return <div className="mx-auto h-dvh max-w-md overflow-y-auto bg-panel"><SongsPanel /></div>;
    return <Splash text="Opening the studio…" />;
  }
  return <SongStudio key={song} songId={song} />;
}

function SongStudio({ songId }: { songId: string }) {
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery(songQuery(songId));
  useEffect(() => {
    if (!isLoading && data === null) {
      localStorage.removeItem(LAST_SONG_KEY);
      navigate({ to: "/", search: {}, replace: true });
    }
  }, [data, isLoading, navigate]);
  if (error) return <Splash text={`Could not load the song: ${error.message}`} />;
  if (!data) return <Splash text="Loading song…" />;
  return (
    <EditorProvider bundle={data} userId={OWNER_ID}>
      <UiProvider>
        <PlaybackProvider>
          <Studio />
        </PlaybackProvider>
      </UiProvider>
    </EditorProvider>
  );
}
