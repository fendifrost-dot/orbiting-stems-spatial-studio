import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Link2 } from "lucide-react";
import { RoomView } from "@/components/atmos/room-view";
import { ElementPanel } from "@/components/atmos/element-panel";
import { ElementList } from "@/components/atmos/element-list";
import { UsageCounters } from "@/components/atmos/counters";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/components/atmos/editor";
import { fmtTime } from "@/components/atmos/format";

export const Route = createFileRoute("/_authenticated/songs/$songId/room")({
  component: RoomPage,
});

function RoomPage() {
  const ed = useEditor();
  const [mirror, setMirror] = useState(true);
  return (
    <main className="mx-auto grid w-full max-w-7xl gap-4 px-3 py-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3">
            <Link2 className="size-4 text-primary" /> Mirror linked pairs <Switch checked={mirror} onCheckedChange={setMirror} />
          </label>
          <span className="font-mono text-xs text-muted-foreground">Room at {fmtTime(ed.time)}</span>
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
          <RoomView plane="top" mirror={mirror} />
          <div className="space-y-3">
            <RoomView plane="rear" mirror={mirror} />
            <UsageCounters />
          </div>
        </div>
      </div>
      <aside className="space-y-3">
        <ElementPanel mirror={mirror} />
        <ElementList />
      </aside>
    </main>
  );
}
