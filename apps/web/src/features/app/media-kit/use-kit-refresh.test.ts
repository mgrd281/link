import { describe, expect, it, vi } from "vitest";

import { kitRefresher, kitRefreshKey } from "./use-kit-refresh";

describe("the kit's cache follows its switch (ADR 0095)", () => {
  it("keys only what the public side depends on beyond the content", () => {
    expect(kitRefreshKey(undefined)).toBe(kitRefreshKey({}));
    expect(kitRefreshKey({ on: false })).toBe(kitRefreshKey(undefined));
    expect(kitRefreshKey({ on: true })).not.toBe(kitRefreshKey(undefined));
    expect(kitRefreshKey({ on: true, footerLink: false })).not.toBe(kitRefreshKey({ on: true }));
    expect(kitRefreshKey({ on: true, footerLink: true })).toBe(kitRefreshKey({ on: true }));
    // Content is not part of it: the one-minute window stays for edits.
    expect(kitRefreshKey({ on: true, reach: [{ id: "a", platform: "x", handle: "@a", metric: "followers", value: 1 }] })).toBe(kitRefreshKey({ on: true }));
  });

  it("refreshes once after a saved switch, and again after the undo that switches it back", () => {
    const send = vi.fn();
    const seen = kitRefresher(kitRefreshKey(undefined), { demo: false, send });
    const on = kitRefreshKey({ on: true });
    const off = kitRefreshKey(undefined);
    // Switched on: nothing until the save has landed.
    expect(seen(false, on)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(seen(true, on)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    // The same state saved again (another edit's save) sends nothing.
    expect(seen(true, on)).toBe(false);
    // ⌘Z: off again, saved: the cached kit goes.
    expect(seen(false, off)).toBe(false);
    expect(seen(true, off)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    // The footer link alone counts too.
    expect(seen(true, kitRefreshKey({ footerLink: false }))).toBe(true);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("refreshes once for a switch flipped and flipped back before its save was confirmed", () => {
    const send = vi.fn();
    const off = kitRefreshKey(undefined);
    const on = kitRefreshKey({ on: true });
    const seen = kitRefresher(off, { demo: false, send });
    // On (sent, not confirmed), off again before the save landed: the database may have held "on" for a moment.
    expect(seen(false, on)).toBe(false);
    expect(seen(false, off)).toBe(false);
    expect(seen(true, off)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    // Nothing moved since: nothing more.
    expect(seen(true, off)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for content edits", () => {
    const send = vi.fn();
    const seen = kitRefresher(kitRefreshKey({ on: true }), { demo: false, send });
    for (let step = 0; step < 5; step += 1) seen(step % 2 === 0, kitRefreshKey({ on: true, intro: `Version ${String(step)}` }));
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing in the demo, which has no public page", () => {
    const send = vi.fn();
    const seen = kitRefresher(kitRefreshKey(undefined), { demo: true, send });
    expect(seen(true, kitRefreshKey({ on: true }))).toBe(false);
    expect(seen(true, kitRefreshKey(undefined))).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
