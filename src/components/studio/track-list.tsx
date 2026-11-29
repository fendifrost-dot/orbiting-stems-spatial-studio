import { useState } from "react";
import { Plus } from "lucide-react";
import { canAddObjects, countUsage, MAX_OBJECTS, MAX_TRACKS } from "@/lib/atmos/counters";
import { editPose, updateElement, updateSpace } from "@/lib/atmos/ops";
import { ROOM_SPEAKERS, SPEAKER, type SpeakerId } from "@/lib/atmos/speakers";
import type { Element, Space } from "@/lib/atmos/types";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { PluginPicker, usePlugins } from "@/components/atmos/plugin-rack";
import { HFader, Knob, Led, Meter } from "./controls";
import { elementFootprint } from "./feeds";
import { usePlayback } from "./playback";
import { BUILTIN_ROOM, newSpace } from "./spaces";
import { useUi } from "./ui-state";

export function Thumb({ levels, colour }: { levels: Record<string, number>; colour: string }) {
  return (
    <svg viewBox="-1.3 -1.3 2.6 2.6" className="size-7 shrink-0 rounded-[3px] bg-room" aria-hidden="true">
      <rect x={-1} y={-1} width={2} height={2} fill="none" stroke="var(--border)" strokeWidth={0.08} />
      {ROOM_SPEAKERS.map((s) => {
        const k = s.layer === "above" ? 0.6 : 1;
        const v = levels[s.id] ?? 0;
        return <circle key={s.id} cx={s.x * k} cy={-s.y * k} r={0.16 + 0.14 * v} fill={v > 0 ? colour : "var(--border)"} opacity={v > 0 ? 0.35 + 0.65 * Math.min(1, v * 2) : 0.6} />;
      })}
    </svg>
  );
}

function Rename({ name, onRename }: { name: string; onRename: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(name);
  if (editing)
    return (
      <input
        aria-label="Rename"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => { setEditing(false); if (text.trim() && text !== name) onRename(text.trim()); }}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        className="h-6 w-full min-w-0 rounded-[3px] border border-border bg-background px-1 text-xs"
      />
    );
  return <span className="min-w-0 truncate text-xs font-medium" onDoubleClick={(e) => { e.stopPropagation(); setText(name); setEditing(true); }}>{name}</span>;
}

function SoundRow({ el }: { el: Element }) {
  const ed = useEditor();
  const pb = usePlayback();
  const sel = ed.selected.includes(el.id);
  const pose = ed.poseOf(el);
  const set = (patch: Partial<Element>, liveMode = false) => (liveMode ? ed.live : ed.commit)((s) => updateElement(s, el.id, patch));
  const fp = elementFootprint(el, pose, ed.levelsOf(el));
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Track ${el.name}`}
      aria-pressed={sel}
      onClick={(e) => ed.setSelected(e.shiftKey || e.metaKey ? (sel ? ed.selected.filter((x) => x !== el.id) : [...ed.selected, el.id]) : [el.id])}
      className={cn("grid grid-cols-[4px_minmax(0,1fr)] border-b border-border", sel ? "bg-raised" : "hover:bg-raised/50", ed.selected.length && !sel && "opacity-70")}
    >
      <span style={{ background: el.colour }} />
      <div className="space-y-1 px-2 py-1.5">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5">
          <Thumb levels={fp as Record<string, number>} colour={el.colour} />
          <Rename name={el.name} onRename={(v) => set({ name: v })} />
          <div className="flex items-center gap-0.5">
            <Led on={el.mute} label={`Mute ${el.name}`} onClick={() => set({ mute: !el.mute })}>M</Led>
            <Led on={el.solo} tone="green" label={`Solo ${el.name}`} onClick={() => set({ solo: !el.solo })}>S</Led>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Meter horizontal level={pb.levelOf(el)} className="w-10 shrink-0" />
          <HFader label={`Level of ${el.name}`} min={-60} max={12} defaultValue={0} value={pose.gain_db} colour={el.colour} onChange={(v) => ed.live((s) => editPose(s, el.id, { gain_db: v }, { time: ed.time, mirror: false, newId: () => crypto.randomUUID() }))} onCommit={() => ed.endGesture()} />
          {el.kind === "object" ? <Knob size={22} label="" value={el.sub_send} defaultValue={0} colour={el.colour} onChange={(v) => set({ sub_send: v }, true)} onCommit={() => ed.endGesture()} format={(v) => `Sub ${Math.round(v * 100)}%`} /> : <span className="w-[22px]" />}
        </div>
      </div>
    </div>
  );
}

function SpaceRow({ sp }: { sp: Space }) {
  const ed = useEditor();
  const sel = ed.selected.includes(sp.id);
  const set = (patch: Partial<Space>, liveMode = false) => (liveMode ? ed.live : ed.commit)((s) => updateSpace(s, sp.id, patch));
  const sending = ed.sends.filter((s) => s.space_id === sp.id && s.amount > 0).length;
  return (
    <div role="button" tabIndex={0} aria-label={`Space ${sp.name}`} aria-pressed={sel} onClick={() => ed.setSelected([sp.id])} className={cn("grid grid-cols-[4px_minmax(0,1fr)] border-b border-border", sel ? "bg-raised" : "hover:bg-raised/50")}>
      <span style={{ background: sp.colour, opacity: 0.7 }} />
      <div className="space-y-1 px-2 py-1.5">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5">
          <Thumb levels={ed.spaceLevelsOf(sp)} colour={sp.colour} />
          <div className="min-w-0">
            <Rename name={sp.name} onRename={(v) => set({ name: v })} />
            <div className="label-xs text-[9px]">{sending} sending</div>
          </div>
          <Led on={sp.mute} label={`Mute ${sp.name}`} onClick={() => set({ mute: !sp.mute })}>M</Led>
        </div>
        <HFader label={`Return level of ${sp.name}`} min={-60} max={12} defaultValue={0} value={sp.gain_db} colour={sp.colour} onChange={(v) => set({ gain_db: v }, true)} onCommit={() => ed.endGesture()} />
      </div>
    </div>
  );
}

export function TrackList() {
  const ed = useEditor();
  const ui = useUi();
  const plugins = usePlugins();
  const [pick, setPick] = useState(false);
  const usage = countUsage(ed.elements, ed.song.bed_format);
  const addSpace = (p = BUILTIN_ROOM) => {
    const sp = newSpace(ed.song.id, ed.userId, ed.spaces.length, p);
    ed.commit((s) => ({ ...s, spaces: [...(s.spaces ?? []), sp] }));
    ed.setSelected([sp.id]);
    setPick(false);
  };
  const full = !canAddObjects(usage, 1).ok;
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-2">
        <span className="label-xs">Sounds</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Add" className="raised flex h-7 w-7 items-center justify-center"><Plus className="size-3.5" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => ui.setPanel("stems")}>Add a sound from the stems…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => (plugins.length ? setPick(true) : addSpace())}>New Space (reverb)</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {ed.elements.length === 0 ? (
          <div className="space-y-2 p-3 text-center">
            <p className="label-xs">No sounds placed yet</p>
            <button type="button" className="h-10 w-full rounded-[4px] bg-primary text-xs font-semibold text-primary-foreground" onClick={() => ui.setPanel("stems")}>Open stems</button>
          </div>
        ) : null}
        {ed.elements.map((el) => <SoundRow key={el.id} el={el} />)}
        <div className="flex h-8 items-center border-b border-border bg-background/40 px-2"><span className="label-xs">Spaces</span></div>
        {ed.spaces.map((sp) => <SpaceRow key={sp.id} sp={sp} />)}
        {ed.spaces.length === 0 ? <button type="button" className="label-xs w-full p-3 hover:text-foreground" onClick={() => (plugins.length ? setPick(true) : addSpace())}>+ Add a Space</button> : null}
      </div>
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-t border-border px-2 font-mono text-[10px] text-muted-foreground tabular-nums" aria-label="Usage">
        <span className={cn(usage.objects >= MAX_OBJECTS && "text-destructive")}>OBJ {usage.objects}/{MAX_OBJECTS}</span>
        <span className={cn(usage.total >= MAX_TRACKS && "text-destructive")}>TRK {usage.total}/{MAX_TRACKS}</span>
        {full ? <span className="text-destructive">FULL</span> : null}
      </div>
      <PluginPicker open={pick} onOpenChange={setPick} title="New Space: choose a reverb" plugins={plugins} onPick={(p) => addSpace(p)} extra={<button type="button" className="raised h-11 w-full text-sm" onClick={() => addSpace()}>Room (built-in placeholder)</button>} />
    </div>
  );
}

export const speakerLabel = (id: SpeakerId) => SPEAKER[id].id;
