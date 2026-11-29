import type { JobStatus } from "./types";

/** Worker-side job transitions: queued->running, running->running/done/failed. Finished jobs never change. */
export function canTransition(from: string, to: string): boolean {
  if (from === "queued") return to === "running";
  if (from === "running") return to === "running" || to === "done" || to === "failed";
  return false;
}
export const FINISHED: JobStatus[] = ["done", "failed", "cancelled"];
