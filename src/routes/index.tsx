import { createFileRoute, Link } from "@tanstack/react-router";
import { AudioLines, Box, Cpu } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Stem to Atmos — place stems, queue immersive masters" },
      { name: "description", content: "A studio interface for placing exported stems in a 3D room and queueing Dolby Atmos master renders on your own engine." },
      { property: "og:title", content: "Stem to Atmos" },
      { property: "og:description", content: "Place stems in an immersive room and queue Atmos master renders." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-primary">
          <span className="size-2 rounded-full bg-primary" /> Stem to Atmos
        </div>
        <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Put every stem where it belongs in the room.</h1>
        <p className="mt-4 text-lg text-muted-foreground">Place stems around the listener, automate their movement, preview on headphones and queue immersive master renders on your own Mac.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg" className="h-12 px-6 text-base">
            <Link to="/songs">Open the studio</Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
        <ul className="mt-12 grid gap-4 text-sm text-muted-foreground sm:grid-cols-3">
          <li className="flex gap-2"><Box className="size-5 shrink-0 text-primary" />Top and elevation room views</li>
          <li className="flex gap-2"><AudioLines className="size-5 shrink-0 text-primary" />Binaural headphone preview</li>
          <li className="flex gap-2"><Cpu className="size-5 shrink-0 text-primary" />Renders run on your engine</li>
        </ul>
      </div>
    </main>
  );
}
