import { useEffect, useState } from "react";
import { Crosshair, Link2Off, RotateCcw } from "lucide-react";
import { editPose, unlink, updateElement } from "@/lib/atmos/ops";
import { nearestSpeaker } from "@/lib/atmos/speakers";
import { BINAURAL_MODES, type BinauralMode, type Element, type Pose } from "@/lib/atmos/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useEditor } from "./editor";
import { PluginRack } from "./plugin-rack";

const FIELDS: { key: keyof Pose; label: string; min: number; max: number; step: number }[] = [
  { key: "x", label: "X (left ↔ right)", min: -1, max: 1, step: 0.01 },
  { key: "y", label: "Y (back ↔ front)", min: -1, max: 1, step: 0.01 },
  { key: "z", label: "Z (ear ↔ ceiling)", min: 0, max: 1, step: 0.01 },
  { key: "size", label: "Size", min: 0, max: 1, step: 0.01 },
  { key: "gain_db", label: "Gain (dB)", min: -60, max: 12, step: 0.1 },
];

function NumberBox({ value, min, max, onCommit, label }: { value: number; min: number; max: number; onCommit: (v: number) => void; label: string }) {
  const [text, setText] = useState(value.toFixed(2));
  useEffect(() => setText(value.toFixed(2)), [value]);
  const commit = () => {
    const v = Number(text);
    if (Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, v)));
    else setText(value.toFixed(2));
  };
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      className="h-11 w-20 shrink-0 text-right font-mono text-base sm:text-sm"
    />
  );
}

export function ElementPanel({ mirror }: { mirror: boolean }) {
  const ed = useEditor();
  const el = ed.selected.length === 1 ? ed.elements.find((e) => e.id === ed.selected[0]) : undefined;
  if (ed.selected.length > 1) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
        {ed.selected.length} elements selected. Drag any of them in the room to move the group.
      </div>
    );
  }
  if (!el) return <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">Tap a dot or a name in the list to edit it.</div>;
  return <Panel el={el} mirror={mirror} />;
}

function Panel({ el, mirror }: { el: Element; mirror: boolean }) {
  const ed = useEditor();
  const pose = ed.poseOf(el);
  const hasKeys = ed.keyframes.some((k) => k.element_id === el.id);
  const opts = { time: ed.time, mirror, newId: () => crypto.randomUUID() };
  const setPose = (patch: Partial<Pose>, liveMode: boolean) => (liveMode ? ed.live : ed.commit)((s) => editPose(s, el.id, patch, opts));
  const set = (patch: Partial<Element>) => ed.commit((s) => updateElement(s, el.id, patch));
  const [name, setName] = useState(el.name);
  useEffect(() => setName(el.name), [el.name]);
  const partner = el.linked_element_id ? ed.elements.find((e) => e.id === el.linked_element_id) : undefined;
  const isBed = el.kind === "bed";

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <span className="size-4 shrink-0 rounded-full" style={{ background: el.colour }} />
        <Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== el.name && set({ name: name.trim() })} className="h-11 text-base font-medium" />
      </div>
      <div className="text-xs text-muted-foreground">
        {isBed ? `Bed channel ${el.bed_channel} — pinned to its speaker` : "Object"}
        {partner ? ` · linked with ${partner.name}` : ""}
        {hasKeys ? " · automated: edits set a keyframe at the playhead" : ""}
      </div>
      <PluginRack
        value={el.inserts ?? []}
        onChange={(v) => set({ inserts: v })}
        onLive={(v) => ed.live((s) => updateElement(s, el.id, { inserts: v }))}
        onLiveEnd={() => ed.endGesture()}
      />
      {FIELDS.filter((f) => !isBed || f.key === "size" || f.key === "gain_db").map((f) => (
        <div key={f.key} className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{f.label}</Label>
          <div className="flex items-center gap-3">
            <Slider
              aria-label={f.label}
              className="flex-1 py-3"
              min={f.min}
              max={f.max}
              step={f.step}
              value={[pose[f.key]]}
              onValueChange={([v]) => v !== undefined && setPose({ [f.key]: v }, true)}
              onValueCommit={() => ed.endGesture()}
            />
            <NumberBox label={`${f.label} value`} value={pose[f.key]} min={f.min} max={f.max} onCommit={(v) => setPose({ [f.key]: v }, false)} />
          </div>
        </div>
      ))}
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Binaural mode</Label>
        <ToggleGroup type="single" value={el.binaural_mode} onValueChange={(v) => v && set({ binaural_mode: v as BinauralMode })} className="grid w-full grid-cols-4">
          {BINAURAL_MODES.map((m) => (
            <ToggleGroupItem key={m} value={m} className="h-11 capitalize data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{m}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-h-11 items-center justify-between rounded-lg border border-border px-3 text-sm">
          Mute <Switch checked={el.mute} onCheckedChange={(v) => set({ mute: v })} />
        </label>
        <label className="flex min-h-11 items-center justify-between rounded-lg border border-border px-3 text-sm">
          Solo <Switch checked={el.solo} onCheckedChange={(v) => set({ solo: v })} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {!isBed ? (
          <Button variant="secondary" className="h-11" onClick={() => { const s = nearestSpeaker(pose.x, pose.y, pose.z); setPose({ x: s.x, y: s.y, z: s.z }, false); }}>
            <Crosshair className="size-4" /> Snap to speaker
          </Button>
        ) : null}
        <Button variant="secondary" className="h-11" onClick={() => setPose(isBed ? { size: 0, gain_db: 0 } : { x: partner ? (el.stem_channel === "R" ? 0.5 : -0.5) : 0, y: 0.5, z: 0, size: 0, gain_db: 0 }, false)}>
          <RotateCcw className="size-4" /> Reset
        </Button>
        {partner ? (
          <Button variant="outline" className="col-span-2 h-11" onClick={() => ed.commit((s) => unlink(s, el.id))}>
            <Link2Off className="size-4" /> Unlink pair
          </Button>
        ) : null}
      </div>
    </div>
  );
}
