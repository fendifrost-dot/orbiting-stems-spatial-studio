import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Disc3, LayoutTemplate, LogOut, Settings } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    return { user: { id: data.user.id, email: data.user.email ?? "" } };
  },
  component: AppShell,
});

function AppShell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }
  const nav = "flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground";
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-1 px-3">
          <Link to="/songs" className="mr-2 flex items-center gap-2 font-semibold">
            <span className="size-2.5 rounded-full bg-primary" />
            <span className="hidden sm:inline">Stem to Atmos</span>
          </Link>
          <Link to="/songs" className={nav} activeProps={{ className: "bg-accent text-foreground" }}>
            <Disc3 className="size-4" /> Songs
          </Link>
          <Link to="/templates" className={nav} activeProps={{ className: "bg-accent text-foreground" }}>
            <LayoutTemplate className="size-4" /> <span className="hidden sm:inline">Templates</span>
          </Link>
          <Link to="/settings" className={nav} activeProps={{ className: "bg-accent text-foreground" }}>
            <Settings className="size-4" /> <span className="hidden sm:inline">Settings</span>
          </Link>
          <div className="flex-1" />
          <Button variant="ghost" size="icon" className="size-11" onClick={signOut} aria-label="Sign out">
            <LogOut className="size-4" />
          </Button>
        </div>
      </header>
      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
    </div>
  );
}
