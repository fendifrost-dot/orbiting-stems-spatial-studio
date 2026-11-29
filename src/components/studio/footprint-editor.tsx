import { ZONES, setZoneLevel, zoneLevel, type Levels } from "@/lib/atmos/footprint";
import { VFader } from "./controls";

/** The seven zone faders for a footprint (sound in speakers mode, or a Space). */
export function ZoneFaders({ levels, onLive, onCommit, colour }: { levels: Levels; onLive: (l: Levels) => void; onCommit: () => void; colour?: string }) {
  return (
    <div className="flex justify-between gap-0.5 overflow-x-auto pb-1">
      {ZONES.map((z) => (
        <VFader
          key={z.id}
          label={z.label}
          height={110}
          min={0}
          max={1}
          defaultValue={0}
          colour={colour}
          value={zoneLevel(levels, z.id)}
          meter={zoneLevel(levels, z.id)}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => onLive(setZoneLevel(levels, z.id, v))}
          onCommit={onCommit}
        />
      ))}
    </div>
  );
}
