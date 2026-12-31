import { createContext, useContext, useState, type ReactNode } from "react";
import type { SpeakerId } from "@/lib/atmos/speakers";

export type PanelId = "songs" | "stems" | "templates" | "settings" | "render" | "routing" | null;
export type BottomTab = "timeline" | "mixer" | "echoes";
export type InspectorTab = "place" | "tone" | "sends" | "moves";
interface UiCtx {
  panel: PanelId;
  setPanel: (p: PanelId) => void;
  bottom: BottomTab;
  setBottom: (b: BottomTab) => void;
  bottomOpen: boolean;
  setBottomOpen: (v: boolean) => void;
  tab: InspectorTab;
  setTab: (t: InspectorTab) => void;
  sheetSpeaker: SpeakerId | null;
  setSheetSpeaker: (s: SpeakerId | null) => void;
  tilt: boolean;
  setTilt: (v: boolean) => void;
}
const Ctx = createContext<UiCtx | null>(null);
export const useUi = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useUi outside UiProvider");
  return c;
};
export function UiProvider({ children }: { children: ReactNode }) {
  const [panel, setPanel] = useState<PanelId>(null);
  const [bottom, setBottom] = useState<BottomTab>("timeline");
  const [bottomOpen, setBottomOpen] = useState(true);
  const [tab, setTab] = useState<InspectorTab>("place");
  const [sheetSpeaker, setSheetSpeaker] = useState<SpeakerId | null>(null);
  const [tilt, setTilt] = useState(false);
  return <Ctx.Provider value={{ panel, setPanel, bottom, setBottom, bottomOpen, setBottomOpen, tab, setTab, sheetSpeaker, setSheetSpeaker, tilt, setTilt }}>{children}</Ctx.Provider>;
}
