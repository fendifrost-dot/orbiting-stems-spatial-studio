import { useEffect, useState } from "react";
import { AlertTriangle, Crosshair, Link2Off, Trash2 } from "lucide-react";
import { deleteElement, deleteSpace, editPose, setSend, unlink, updateElement, updateSpace } from "@/lib/atmos/ops";
import { nearestSpeaker } from "@/lib/atmos/speakers";
import { BINAURAL_MODES, type Element, type Space } from "@/lib/atmos/types";
import type { Levels } from "@/lib/atmos/footprint";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useEditor } from "@/components/atmos/editor";
import { ParamKnobs, PluginPicker, PluginRack, usePlugins } from "@/components/atmos/plugin-rack";
import { Knob, Lbl, Led, VFader } from "./controls";
import { ZoneFaders } from "./footprint-editor";
import { ToneEditor } from "./tone-editor";
import { MovesTab } from "./moves";
import { usePlayback } from "./playback";
import { useUi, type InspectorTab } from "./ui-state";
import { BUILTIN_ROOM } from "./spaces";

const TABS: { id: InspectorTab; label: string }[] = [
  { id: "place", label: "Place" },
  { id: "tone", label: "Tone" },
  { id: "sends", label: "Sends" },
  { id: "moves", label: "Moves" },
];
const pct = (v: number) => `${Math.round(v * 100)}%`;
const db = (v: number) => `${v.toFixed(1)} dB`;

export function Inspector() {
  const ed = useEditor();
  const ui = useUi();
  const id = ed.selected.length === 1 ? ed.selected[0] : null;
  const el = id ? ed.elements.find((e) => e.id === id) : undefined;
  const sp = id ? ed.spaces.find((s) => s.id === id) : undefined;
  if (ed.selected.length > 1) return <Empty text={`${ed.selected.length} sounds selected · drag any of them on the map to move the group`} />;
  if (!el && !sp) return <Empty text="Tap a sound or a Space on the map or in the list" />;
  const colour = el?.colour ?? sp!.colour;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header el={el} sp={sp} />
      <div role="tablist" className="grid shrink-0 grid-cols-4 border-b border-border">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={ui.tab === t.id} type="button" onClick={() => ui.setTab(t.id)} className={cn("h-10 font-mono text-[10px] tracking-widest uppercase", ui.tab === t.id ? "text-foreground" : "text-muted-foreground")} style={ui.tab === t.id ? { boxShadow: `inset 0 -2px 0 ${colour}` } : undefined}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {el ? <ElementTab el={el} tab={ui.tab} /> : <SpaceTab sp={sp!} tab={ui.tab} />}
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="flex h-full items-center justify-center p-6 text-center label-xs">{text}</div>;
}

function Header({ el, sp }: { el?: Element | undefined; sp?: Space | undefined }) {
  const ed = useEditor();
  const name = el?.name ?? sp!.name;
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const rename = () => {
    const v = text.trim();
    if (!v || v === name) return setText(name);
    ed.commit((s) => (el ? updateElement(s, el.id, { name: v }) : updateSpace(s, sp!.id, { name: v })));
  };
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
      <span className="h-7 w-1.5 rounded-full" style={{ background: el?.colour ?? sp!.colour }} />
      <Input aria-label="Name" value={text} onChange={(e) => setText(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} className="h-9 border-transparent bg-transparent px-1 text-sm font-semibold focus-visible:border-border" />
      <span className="label-xs shrink-0">{el ? (el.kind === "bed" ? `Bed ${el.bed_channel}` : el.mode === "point" ? "Dot" : "Speakers") : "Space"}</span>
      <button type="button" aria-label={`Delete ${name}`} className="flex size-9 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive" onClick={() => { ed.setSelected([]); ed.commit((s) => (el ? deleteElement(s, el.id) : deleteSpace(s, sp!.id))); }}><Trash2 className="size-4" /></button>
    </div>
  );
}

function SubBlock({ el }: { el: Element }) {
  const ed = useEditor();
  const set = (patch: Partial<Element>, liveMode: boolean) => (liveMode ? ed.live : ed.commit)((s) => {
    let n = updateElement(s, el.id, patch);
    if (el.linked_element_id) n = updateElement(n, el.linked_element_id, patch);
    return n;
  });
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center gap-4">
        <Knob label="Sub" size={44} value={el.sub_send} defaultValue={0} colour={el.colour} onChange={(v) => set({ sub_send: v }, true)} onCommit={() => ed.endGesture()} format={pct} />
        <Led size="lg" on={el.keep_in_mains} onClick={() => set({ keep_in_mains: !el.keep_in_mains }, false)} label="Keep in main speakers">Keep in main speakers</Led>
      </div>
      {el.sub_send > 0 && !el.keep_in_mains ? (
        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground"><AlertTriangle className="mt-0.5 size-3 shrink-0 text-warning" /> Phones and stereo playback may drop the subwoofer channel</p>
      ) : null}
    </div>
  );
}

function ElementTab({ el, tab }: { el: Element; tab: InspectorTab }) {
  const ed = useEditor();
  const pb = usePlayback();
  const pose = ed.poseOf(el);
  const opts = { time: ed.time, mirror: true, newId: () => crypto.randomUUID() };
  const setPose = (patch: Parameters<typeof editPose>[2], liveMode: boolean) => (liveMode ? ed.live : ed.commit)((s) => editPose(s, el.id, patch, opts));
  const set = (patch: Partial<Element>, liveMode = false) => (liveMode ? ed.live : ed.commit)((s) => updateElement(s, el.id, patch));
  const partner = el.linked_element_id ? ed.elements.find((e) => e.id === el.linked_element_id) : undefined;
  const isBed = el.kind === "bed";

  if (tab === "tone")
    return (
      <div className="space-y-4">
        <PluginRack value={el.inserts ?? []} onChange={(v) => set({ inserts: v })} onLive={(v) => set({ inserts: v }, true)} onLiveEnd={() => ed.endGesture()} />
        <div className="border-t border-border pt-3">
          <ToneEditor fx={el.fx} colour={el.colour} onLive={(fx) => set({ fx: fx as unknown as Record<string, unknown> }, true)} onCommit={() => ed.endGesture()} />
        </div>
      </div>
    );
  if (tab === "sends")
    return ed.spaces.length === 0 ? (
      <p className="label-xs py-4 text-center">No Spaces yet · add one with + in the track list</p>
    ) : (
      <div className="flex flex-wrap gap-4">
        {ed.spaces.map((sp) => {
          const amount = ed.sends.find((s) => s.element_id === el.id && s.space_id === sp.id)?.amount ?? 0;
          return <Knob key={sp.id} size={48} label={sp.name} colour={sp.colour} value={amount} defaultValue={0} onChange={(v) => ed.live((s) => setSend(s, el.id, sp.id, v, () => crypto.randomUUID(), ed.userId))} onCommit={() => ed.endGesture()} format={pct} />;
        })}
      </div>
    );
  if (tab === "moves") return isBed ? <p className="label-xs py-4 text-center">Bed sounds are pinned to their speaker</p> : <MovesTab target={{ type: "element", id: el.id }} colour={el.colour} />;

  return (
    <div className="space-y-4">
      {!isBed ? (
        <div className="grid grid-cols-2 gap-1">
          <Led size="lg" on={el.mode === "point"} onClick={() => ed.commit((s) => { let n = updateElement(s, el.id, { mode: "point" }); if (partner) n = updateElement(n, partner.id, { mode: "point" }); return n; })}>Dot</Led>
          <Led size="lg" on={el.mode === "speakers"} onClick={() => ed.commit((s) => { let n = updateElement(s, el.id, { mode: "speakers" }); if (partner) n = updateElement(n, partner.id, { mode: "speakers", speaker_levels: el.speaker_levels }); return n; })}>Speakers</Led>
        </div>
      ) : null}
      <div className="flex items-end gap-4">
        <VFader label="Level" min={-60} max={12} defaultValue={0} height={120} value={pose.gain_db} meter={pb.levelOf(el)} colour={el.colour} onChange={(v) => setPose({ gain_db: v }, true)} onCommit={() => ed.endGesture()} format={db} />
        {!isBed && el.mode === "point" ? (
          <div className="grid grid-cols-2 gap-3">
            <Knob label="Size" size={44} value={pose.size} defaultValue={0} colour={el.colour} onChange={(v) => setPose({ size: v }, true)} onCommit={() => ed.endGesture()} format={pct} />
            <Knob label="Height" size={44} value={pose.z} defaultValue={0} colour={el.colour} onChange={(v) => setPose({ z: v }, true)} onCommit={() => ed.endGesture()} format={(v) => (v < 0.05 ? "Ear level" : v > 0.95 ? "Above" : pct(v))} />
            <button type="button" className="raised col-span-2 flex h-10 items-center justify-center gap-1.5 text-xs" onClick={() => { const s = nearestSpeaker(pose.x, pose.y, pose.z); setPose({ x: s.x, y: s.y, z: s.z }, false); }}><Crosshair className="size-3.5" /> Snap to speaker</button>
          </div>
        ) : null}
        {!isBed && el.mode === "speakers" ? (
          <div className="flex flex-col items-center gap-1">
            <Knob label="Diffuse" size={48} value={el.diffuse} defaultValue={0} colour={el.colour} onChange={(v) => set({ diffuse: v }, true)} onCommit={() => ed.endGesture()} format={(v) => (v < 0.05 ? "Same sound" : v > 0.95 ? "Surrounds you" : pct(v))} />
          </div>
        ) : null}
      </div>
      {!isBed && el.mode === "speakers" ? (
        <div className="space-y-1">
          <Lbl>Zones</Lbl>
          <ZoneFaders colour={el.colour} levels={ed.levelsOf(el) as Levels} onLive={(l) => ed.live((s) => { let n = updateElement(s, el.id, { speaker_levels: l as Record<string, number> }); if (partner) n = updateElement(n, partner.id, { speaker_levels: l as Record<string, number> }); return n; })} onCommit={() => ed.endGesture()} />
          <p className="text-[10px] text-muted-foreground">{partner ? "Stereo: the left side feeds left speakers, the right side feeds right speakers; C and Sub get both." : "Tap speakers on the map to add or remove them."}</p>
        </div>
      ) : null}
      {!isBed ? <SubBlock el={el} /> : null}
      <div className="grid grid-cols-2 gap-1 border-t border-border pt-3">
        <Led size="lg" tone="amber" on={el.mute} onClick={() => set({ mute: !el.mute })}>Mute</Led>
        <Led size="lg" tone="green" on={el.solo} onClick={() => set({ solo: !el.solo })}>Solo</Led>
        {partner ? <button type="button" className="raised col-span-2 flex h-10 items-center justify-center gap-1.5 text-xs" onClick={() => ed.commit((s) => unlink(s, el.id))}><Link2Off className="size-3.5" /> Unlink from {partner.name}</button> : null}
      </div>
      <Collapsible>
        <CollapsibleTrigger className="label-xs flex h-9 w-full items-center justify-between border-t border-border pt-2">Numbers <span>▾</span></CollapsibleTrigger>
        <CollapsibleContent className="space-y-2 pt-2">
          <div className="grid grid-cols-5 gap-1 font-mono text-[11px] tabular-nums">
            {(["x", "y", "z", "size", "gain_db"] as const).map((k) => (
              <div key={k} className="lcd px-1 py-1 text-center"><div className="text-[9px] text-muted-foreground uppercase">{k === "gain_db" ? "dB" : k}</div>{pose[k].toFixed(2)}</div>
            ))}
          </div>
          <Lbl>Headphone distance</Lbl>
          <div className="grid grid-cols-4 gap-1">
            {BINAURAL_MODES.map((m) => <Led key={m} size="lg" on={el.binaural_mode === m} onClick={() => set({ binaural_mode: m })}>{m}</Led>)}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

function SpaceTab({ sp, tab }: { sp: Space; tab: InspectorTab }) {
  const ed = useEditor();
  const plugins = usePlugins();
  const [pick, setPick] = useState(false);
  const set = (patch: Partial<Space>, liveMode = false) => (liveMode ? ed.live : ed.commit)((s) => updateSpace(s, sp.id, patch));
  const info = plugins.find((p) => p.id === sp.plugin_id) ?? (sp.plugin_id === BUILTIN_ROOM.id ? BUILTIN_ROOM : undefined);
  if (tab === "tone")
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Lbl>Reverb</Lbl>
            <button type="button" className="raised h-8 px-2 text-xs" onClick={() => setPick(true)}>Change</button>
          </div>
          <div className="text-sm">{info?.name ?? sp.plugin_id}{!info ? <span className="text-xs text-muted-foreground"> · not reported by the engine right now</span> : null}</div>
          <ParamKnobs colour={sp.colour} params={info?.params ?? Object.keys(sp.params).map((n) => ({ name: n, label: n, default: 0.5, choices: null }))} values={sp.params} onLive={(v) => set({ params: v }, true)} onCommit={() => ed.endGesture()} />
        </div>
        <div className="border-t border-border pt-3">
          <PluginRack title="After the reverb" value={sp.inserts ?? []} onChange={(v) => set({ inserts: v })} onLive={(v) => set({ inserts: v }, true)} onLiveEnd={() => ed.endGesture()} />
        </div>
        <PluginPicker open={pick} onOpenChange={setPick} title="Choose the reverb" plugins={plugins} onPick={(p) => { set({ plugin_id: p.id, params: Object.fromEntries(p.params.map((q) => [q.name, q.default])) }); setPick(false); }} extra={<button type="button" className="raised h-11 w-full text-sm" onClick={() => { set({ plugin_id: BUILTIN_ROOM.id, params: Object.fromEntries(BUILTIN_ROOM.params.map((q) => [q.name, q.default])) }); setPick(false); }}>Room (built-in placeholder)</button>} />
      </div>
    );
  if (tab === "sends") {
    const feeding = ed.elements.filter((e) => e.kind === "object" || e.kind === "bed");
    return (
      <div className="flex flex-wrap gap-4">
        {feeding.map((e) => {
          const amount = ed.sends.find((s) => s.element_id === e.id && s.space_id === sp.id)?.amount ?? 0;
          return <Knob key={e.id} size={40} label={e.name} colour={e.colour} value={amount} defaultValue={0} onChange={(v) => ed.live((s) => setSend(s, e.id, sp.id, v, () => crypto.randomUUID(), ed.userId))} onCommit={() => ed.endGesture()} format={pct} />;
        })}
      </div>
    );
  }
  if (tab === "moves") return <MovesTab target={{ type: "space", id: sp.id }} colour={sp.colour} />;
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-4">
        <VFader label="Return" min={-60} max={12} defaultValue={0} height={120} value={sp.gain_db} colour={sp.colour} onChange={(v) => set({ gain_db: v }, true)} onCommit={() => ed.endGesture()} format={db} />
        <Knob label="Tail travel" size={48} value={sp.tail_travel} defaultValue={0.3} colour={sp.colour} onChange={(v) => set({ tail_travel: v }, true)} onCommit={() => ed.endGesture()} format={pct} />
        <Led size="lg" on={sp.mute} onClick={() => set({ mute: !sp.mute })}>Mute</Led>
      </div>
      <p className="text-[10px] text-muted-foreground">Tail travel: how much later and larger the reverb gets toward the rear and above.</p>
      <div className="space-y-1">
        <Lbl>Where the reverb goes</Lbl>
        <ZoneFaders colour={sp.colour} levels={ed.spaceLevelsOf(sp) as Levels} onLive={(l) => set({ speaker_levels: l as Record<string, number> }, true)} onCommit={() => ed.endGesture()} />
        <p className="text-[10px] text-muted-foreground">Tap speakers on the map to add or remove them.</p>
      </div>
    </div>
  );
}
