import { describe, expect, it } from "vitest";

import { nowPlaying, onPlayingChange, startPlaying, stopPlaying } from "./players";

describe("one player at a time (audit item 23)", () => {
  it("tells every player when another starts, so they go back to their poster", () => {
    const heard: string[] = [];
    const stopA = onPlayingChange(() => heard.push(`a sees ${String(nowPlaying())}`));
    const stopB = onPlayingChange(() => heard.push(`b sees ${String(nowPlaying())}`));
    startPlaying("a");
    expect(nowPlaying()).toBe("a");
    startPlaying("b");
    expect(nowPlaying()).toBe("b");
    expect(heard).toEqual(["a sees a", "b sees a", "a sees b", "b sees b"]);
    stopA();
    stopB();
  });

  it("forgets a player that leaves the page only if it was the one playing", () => {
    startPlaying("c");
    stopPlaying("d");
    expect(nowPlaying()).toBe("c");
    stopPlaying("c");
    expect(nowPlaying()).toBeNull();
  });

  it("stops telling a player that has left", () => {
    let calls = 0;
    const stop = onPlayingChange(() => (calls += 1));
    startPlaying("e");
    stop();
    startPlaying("f");
    expect(calls).toBe(1);
    stopPlaying("f");
  });
});
