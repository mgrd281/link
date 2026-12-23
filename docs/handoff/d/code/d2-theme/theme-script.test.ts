import { afterEach, describe, expect, it, vi } from "vitest";

import { THEME_STORAGE_KEY, themeInitScript } from "./theme-script";

interface Meta {
  media: string;
  content: string;
  dataset: Record<string, string>;
}
const meta = (content: string, media = ""): Meta => ({ media, content, dataset: {} });
const pair = () => [meta("white", "(prefers-color-scheme: light)"), meta("black", "(prefers-color-scheme: dark)")];

/** Runs the script as the page's head does, on a stand-in document with these `theme-color` metas. */
function run({ app, stored, metas = [], broken = false }: { app?: string; stored: string | null; metas?: Meta[]; broken?: boolean }) {
  const dataset: Record<string, string> = app === undefined ? {} : { app };
  const store = { value: stored };
  const listeners = new Map<string, (event: unknown) => void>();
  const observers: (() => void)[] = [];
  vi.stubGlobal("document", { documentElement: { dataset }, head: {}, querySelectorAll: () => metas });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => {
      if (broken) throw new Error("blocked");
      return key === THEME_STORAGE_KEY ? store.value : null;
    },
  });
  vi.stubGlobal("addEventListener", (name: string, listener: (event: unknown) => void) => listeners.set(name, listener));
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {
        /* the stand-in answers through `mutate` */
      }
    },
  );
  // The inline script exactly as the page runs it.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the script is a string by design (it runs before any bundle)
  const script = new Function(themeInitScript) as () => void;
  script();
  return {
    dataset,
    /** What the browser calls after `data-theme` or the head's metas changed. */
    mutate: () => {
      for (const callback of observers) callback();
    },
    /** An event of the window, after the stored choice changed elsewhere. */
    fire: (name: string, event: unknown, value: string | null) => {
      store.value = value;
      listeners.get(name)?.(event);
    },
    listeners,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the theme script before the first paint", () => {
  it("applies a stored light or dark choice in a browser", () => {
    expect(run({ stored: "dark" }).dataset.theme).toBe("dark");
    expect(run({ stored: "light" }).dataset.theme).toBe("light");
    expect(run({ stored: null }).dataset.theme).toBeUndefined();
    expect(run({ stored: "blue" }).dataset.theme).toBeUndefined();
    expect(run({ stored: "dark", broken: true }).dataset.theme).toBeUndefined();
  });

  it("leaves the appearance to the device inside the iPhone app, whatever is stored (the app sets it)", () => {
    for (const stored of ["dark", "light"]) {
      const metas = pair();
      const page = run({ app: "ios", stored, metas });
      expect(page.dataset.theme).toBeUndefined();
      expect(metas.map((one) => one.media)).toEqual(pair().map((one) => one.media));
      expect(page.listeners.size).toBe(0);
    }
  });

  it("treats a platform the code does not know as a browser, as the rest of app mode does", () => {
    expect(run({ app: "android", stored: "dark" }).dataset.theme).toBe("dark");
  });
});

describe("the browser's bars (theme-color)", () => {
  it("follow the stored choice, and the device again without one", () => {
    const metas = pair();
    const page = run({ stored: "dark", metas });
    expect(metas.map((one) => one.media)).toEqual(["not all", "all"]);
    page.dataset.theme = "light";
    page.mutate();
    expect(metas.map((one) => one.media)).toEqual(["all", "not all"]);
    delete page.dataset.theme;
    page.mutate();
    expect(metas.map((one) => one.media)).toEqual(pair().map((one) => one.media));
    // The colours themselves are the page's: React finds the server's metas by them.
    expect(metas.map((one) => one.content)).toEqual(["white", "black"]);
  });

  it("follow it in the metas a link navigation puts into the head", () => {
    const metas = pair();
    const page = run({ stored: "dark", metas });
    metas.splice(0, 2, meta("grey", "(prefers-color-scheme: light)"), meta("ink", "(prefers-color-scheme: dark)"));
    page.mutate();
    expect(metas.map((one) => one.media)).toEqual(["not all", "all"]);
  });

  it("leave a creator page's own colour alone, with or without a width query", () => {
    const metas = [meta("rose"), meta("sand", "(max-width: 1023px)")];
    run({ stored: "dark", metas });
    expect(metas.map((one) => one.media)).toEqual(["", "(max-width: 1023px)"]);
  });
});

describe("a choice made elsewhere", () => {
  it("in another tab reaches this page (and its removal: Automatic)", () => {
    const page = run({ stored: null });
    page.fire("storage", { key: THEME_STORAGE_KEY }, "dark");
    expect(page.dataset.theme).toBe("dark");
    page.fire("storage", { key: "something-else" }, "light");
    expect(page.dataset.theme).toBe("dark");
    page.fire("storage", { key: null }, null);
    expect(page.dataset.theme).toBeUndefined();
  });

  it("while this page waited in the browser's memory is there when it comes back", () => {
    const page = run({ stored: "light" });
    page.fire("pageshow", { persisted: false }, "dark");
    expect(page.dataset.theme).toBe("light");
    page.fire("pageshow", { persisted: true }, "dark");
    expect(page.dataset.theme).toBe("dark");
  });
});
