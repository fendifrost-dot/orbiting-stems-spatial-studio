import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readEchoes } from "@/lib/atmos/echoes";

// The panel only needs the song, the sounds and updateSong from the editor.
const state = vi.hoisted(() => ({
  song: {
    id: "s1",
    bpm: 117,
    duration_s: 313.77,
    master_fx: { limiter_on: true, ceiling_dbtp: -1 } as Record<string, unknown>,
  },
  saved: [] as Record<string, unknown>[],
}));
vi.mock("@/components/atmos/editor", () => ({
  useEditor: () => ({
    song: state.song,
    elements: [
      { id: "vox", name: "Lead Vox", colour: "#f5a524", sort_order: 0, mute: false },
      { id: "gtr", name: "Guitar", colour: "#38bdf8", sort_order: 1, mute: false },
    ],
    updateSong: (patch: { master_fx: Record<string, unknown> }) => {
      state.saved.push(patch.master_fx);
      state.song = { ...state.song, master_fx: patch.master_fx };
    },
  }),
}));

import { EchoesPanel } from "@/components/studio/echoes-panel";

beforeEach(() => {
  vi.useFakeTimers();
  state.saved = [];
  state.song = { ...state.song, master_fx: { limiter_on: true, ceiling_dbtp: -1 } };
});
afterEach(() => vi.useRealTimers());

const flush = () => act(() => void vi.advanceTimersByTime(500));
const speaker = (id: string) => screen.getByRole("button", { name: new RegExp(`^${id}(,|$)`) });

describe("Echoes panel", () => {
  it("adds an echo, builds a path by clicking speakers in order, and saves it with the song", () => {
    render(<EchoesPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Add an echo" }));
    // start from an empty path, then: front left, left side, back left, back right
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    for (const id of ["L", "Lss", "Lrs", "Rrs"]) fireEvent.click(speaker(id));
    // shift-click groups the right top-middle height into the last repeat
    fireEvent.click(speaker("Rtm"), { shiftKey: true });
    flush();

    const echo = readEchoes(state.song.master_fx)[0]!;
    expect(echo.path).toEqual([["L"], ["Lss"], ["Lrs"], ["Rrs", "Rtm"]]);
    expect(state.song.master_fx["limiter_on"]).toBe(true); // limiter settings kept
    expect(speaker("Lss")).toHaveAccessibleName("Lss, repeat 2");
    fireEvent.click(screen.getByRole("tab", { name: "Sound" }));
    expect(screen.getByText(/512\.8 ms at 117 BPM/)).toBeInTheDocument();
    expect(state.saved.length).toBe(1); // a burst of edits is one save
  });

  it("reorders and removes repeats, and shows the repeat count", () => {
    render(<EchoesPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Add an echo" }));
    fireEvent.click(screen.getByRole("button", { name: "Move repeat 2 earlier" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove repeat 4" }));
    flush();
    expect(readEchoes(state.song.master_fx)[0]!.path).toEqual([["Lss"], ["L"], ["Lrs"]]);
    expect(screen.getByText(/repeats over/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is sent to this echo yet/)).toBeInTheDocument();
  });

  it("sends a sound to the echo with its knob", () => {
    render(<EchoesPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Add an echo" }));
    fireEvent.click(screen.getByRole("tab", { name: "Sends" }));
    const knob = screen.getByRole("slider", { name: "Send Lead Vox" });
    for (let i = 0; i < 10; i++) fireEvent.keyDown(knob, { key: "ArrowUp" });
    flush();
    expect(readEchoes(state.song.master_fx)[0]!.sends).toEqual([
      { element_id: "vox", amount: 0.2 },
    ]);
    fireEvent.click(screen.getByRole("tab", { name: "Path" }));
    expect(screen.queryByText(/Nothing is sent/)).not.toBeInTheDocument();
  });

  it("animates the path at tempo when previewed", () => {
    vi.spyOn(performance, "now").mockReturnValue(0);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(
      (cb) => (frames.push(cb), frames.length),
    );
    render(<EchoesPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Add an echo" }));
    fireEvent.click(screen.getByRole("button", { name: /Show path/ }));
    vi.spyOn(performance, "now").mockReturnValue(1100); // just past the 2nd quarter note at 117 BPM
    act(() => frames.at(-1)!(1100));
    expect(screen.getByText(/repeat 2 · -6\.9 dB/)).toBeInTheDocument();
  });

  it("shows sound, path and sends side by side when the panel is wide, as tabs when narrow", () => {
    const RO = globalThis.ResizeObserver;
    let width = 1200;
    globalThis.ResizeObserver = class {
      constructor(private cb: ResizeObserverCallback) {}
      observe(el: Element) {
        vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ width } as DOMRect);
        this.cb(
          [{ contentRect: { width } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
    try {
      const wide = render(<EchoesPanel />);
      fireEvent.click(screen.getByRole("button", { name: "Add an echo" }));
      expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
      expect(screen.getByRole("slider", { name: "Send Lead Vox" })).toBeInTheDocument();
      expect(screen.getByText(/512\.8 ms/)).toBeInTheDocument();
      wide.unmount();
      width = 442; // the bottom panel's width beside the sound list on a 1024 px window
      render(<EchoesPanel />);
      expect(screen.getByRole("tablist", { name: "Echo settings" })).toBeInTheDocument();
      expect(screen.getByRole("group", { name: /Pick the speakers/ })).toBeInTheDocument(); // the map stays visible
    } finally {
      globalThis.ResizeObserver = RO;
    }
  });
});
