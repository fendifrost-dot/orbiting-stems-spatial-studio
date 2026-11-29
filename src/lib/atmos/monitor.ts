import { SPEAKERS } from "./speakers";

export interface MonitorProfile {
  id: string;
  user_id: string;
  name: string;
  kind: "headphones" | "speakers";
  layout: "2.0" | "5.1.2" | "7.1.4" | "9.1.6";
  output_map: Record<string, number>;
  trims: Record<string, { db: number; delay_ms: number }>;
  active: boolean;
}

/** The two profiles every studio starts with. */
export function seedProfiles(userId: string): Omit<MonitorProfile, "id">[] {
  return [
    { user_id: userId, name: "Headphones (2 outputs)", kind: "headphones", layout: "2.0", output_map: { L: 1, R: 2 }, trims: {}, active: true },
    { user_id: userId, name: "9.1.6 speakers (16 outputs)", kind: "speakers", layout: "9.1.6", output_map: Object.fromEntries(SPEAKERS.map((s) => [s.id, s.order])), trims: {}, active: false },
  ];
}
