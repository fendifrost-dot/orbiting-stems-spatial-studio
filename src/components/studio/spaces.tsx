import type { PluginInfo } from "@/lib/atmos/plugins";
import type { Space } from "@/lib/atmos/types";

/** Shown when no engine has reported plug-ins yet. */
export const BUILTIN_ROOM: PluginInfo = {
  id: "builtin.room",
  name: "Room (built-in placeholder)",
  maker: "Stem to Atmos",
  params: [
    { name: "size", label: "Size", default: 0.5, choices: null },
    { name: "decay", label: "Decay", default: 0.4, choices: null },
    { name: "predelay", label: "Pre-delay", default: 0.2, choices: null },
    { name: "mix", label: "Mix", default: 1, choices: null },
  ],
  requires_hardware: false,
  load_error: null,
};

export const SPACE_COLOURS = ["#7dd3fc", "#c4b5fd", "#99f6e4", "#fda4af"];

export function newSpace(songId: string, userId: string, order: number, plugin: PluginInfo = BUILTIN_ROOM): Space {
  return {
    id: crypto.randomUUID(),
    song_id: songId,
    user_id: userId,
    name: plugin.id === BUILTIN_ROOM.id ? "Room" : plugin.name,
    plugin_id: plugin.id,
    params: Object.fromEntries(plugin.params.map((p) => [p.name, p.default])),
    inserts: [],
    speaker_levels: { L: 0.6, R: 0.6, Lss: 0.7, Rss: 0.7, Lrs: 0.8, Rrs: 0.8, Ltm: 0.5, Rtm: 0.5 },
    tail_travel: 0.3,
    gain_db: 0,
    mute: false,
    colour: SPACE_COLOURS[order % SPACE_COLOURS.length]!,
    sort_order: order,
  };
}
