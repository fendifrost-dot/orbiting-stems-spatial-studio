import { editPose, setSend, updateElement, updateSpace } from "@/lib/atmos/ops";
import { readMasterFx } from "@/lib/atmos/tone";
import type { Element, Space } from "@/lib/atmos/types";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { Knob, Led, Meter, VFader } from "./controls";
import { usePlayback } from "./playback";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const db = (v: number) => `${v.toFixed(1)} dB`;

function Strip({ children, colour, name, selected, onSelect, kind }: { children: React.ReactNode; colour: string; name: string; selected?: boolean; onSelect?: () => void; kind?: string }) {
  return (
    <div className={cn("flex h-full w-[76px] shrink-0 flex-col items-center gap-1.5 border-r border-border px-1 py-1.5", selected && "bg-raised/70")} onClick={onSelect}>
      {children}
      <div className="mt-auto w-full rounded-[2px] px-1 py-0.5 text-center" style={{ background: colour, color: "var(--background)" }}>
        <div className="truncate text-[10px] font-semibold">{name}</div>
      </div>
      {kind ? <span className="label-xs text-[8px]">{kind}</span> : null}
    </div>
  );
}

function SoundStrip({ el }: { el: Element }) {
  const ed = useEditor();
  const pb = usePlayback();
  const pose = ed.poseOf(el);
  const set = (patch: Partial<Element>, liveMode = false) => (liveMode ? ed.live : ed.commit)((s) => updateElement(s, el.id, patch));
  return (
    <Strip colour={el.colour} name={el.name} selected={ed.selected.includes(el.id)} onSelect={() => ed.setSelected([el.id])}>
      <div className="flex max-h-24 min-h-0 flex-col items-center gap-1 overflow-y-auto">
        {ed.spaces.map((sp) => <Knob key={sp.id} size={26} label={sp.name.slice(0, 6)} colour={sp.colour} value={ed.sends.find((s) => s.element_id === el.id && s.space_id === sp.id)?.amount ?? 0} defaultValue={0} onChange={(v) => ed.live((s) => setSend(s, el.id, sp.id, v, () => crypto.randomUUID(), ed.userId))} onCommit={() => ed.endGesture()} format={pct} />)}
      </div>
      {el.kind === "object" ? <Knob size={26} label="Sub" colour={el.colour} value={el.sub_send} defaultValue={0} onChange={(v) => set({ sub_send: v }, true)} onCommit={() => ed.endGesture()} format={pct} /> : null}
      <div className="flex gap-0.5">
        <Led on={el.mute} label={`Mute ${el.name}`} onClick={() => set({ mute: !el.mute })}>M</Led>
        <Led on={el.solo} tone="green" label={`Solo ${el.name}`} onClick={() => set({ solo: !el.solo })}>S</Led>
      </div>
      <VFader label={`Fader ${el.name}`} min={-60} max={12} defaultValue={0} height={96} value={pose.gain_db} meter={pb.levelOf(el)} colour={el.colour} onChange={(v) => ed.live((s) => editPose(s, el.id, { gain_db: v }, { time: ed.time, mirror: false, newId: () => crypto.randomUUID() }))} onCommit={() => ed.endGesture()} format={db} />
    </Strip>
  );
}

function ReturnStrip({ sp }: { sp: Space }) {
  const ed = useEditor();
  const set = (patch: Partial<Space>, liveMode = false) => (liveMode ? ed.live : ed.commit)((s) => updateSpace(s, sp.id, patch));
  return (
    <Strip colour={sp.colour} name={sp.name} kind="Return" selected={ed.selected.includes(sp.id)} onSelect={() => ed.setSelected([sp.id])}>
      <Knob size={26} label="Tail" colour={sp.colour} value={sp.tail_travel} defaultValue={0.3} onChange={(v) => set({ tail_travel: v }, true)} onCommit={() => ed.endGesture()} format={pct} />
      <Led on={sp.mute} label={`Mute ${sp.name}`} onClick={() => set({ mute: !sp.mute })}>M</Led>
      <VFader label={`Return ${sp.name}`} min={-60} max={12} defaultValue={0} height={96} value={sp.gain_db} colour={sp.colour} onChange={(v) => set({ gain_db: v }, true)} onCommit={() => ed.endGesture()} format={db} />
    </Strip>
  );
}

export function Mixer() {
  const ed = useEditor();
  const pb = usePlayback();
  const mfx = readMasterFx(ed.song.master_fx);
  return (
    <div className="flex h-full min-h-0 overflow-x-auto overflow-y-hidden bg-panel">
      {ed.elements.map((el) => <SoundStrip key={el.id} el={el} />)}
      {ed.spaces.map((sp) => <ReturnStrip key={sp.id} sp={sp} />)}
      <div className="ml-auto flex h-full w-[96px] shrink-0 flex-col items-center gap-1.5 border-l border-border bg-background/50 px-1 py-1.5">
        <span className="label-xs">Master</span>
        <Led on={mfx.limiter_on} label="Safety limiter" onClick={() => ed.updateSong({ master_fx: { ...mfx, limiter_on: !mfx.limiter_on } })}>LIMIT</Led>
        <span className="label-xs text-[8px]">safety only</span>
        <div className="flex h-24 gap-1">
          <Meter level={pb.master[0]} className="h-full w-2" />
          <Meter level={pb.master[1]} className="h-full w-2" />
        </div>
        <div className="mt-auto w-full rounded-[2px] bg-primary px-1 py-0.5 text-center text-[10px] font-semibold text-primary-foreground">MASTER</div>
      </div>
    </div>
  );
}
