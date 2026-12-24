import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * A sheet in a file of its own (ADR 0137). There is no document here, so React's hooks stand in for themselves: an effect runs at
 * once and leaves its clean-up in `cleanups`. With a real press, focus and network: e2e/late-sheets-app.spec.ts.
 */
const drawn = vi.hoisted((): { cleanups: (() => void)[]; toasts: unknown[] } => ({ cleanups: [], toasts: [] }));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useEffect: (effect: () => (() => void) | undefined) => {
    const cleanup = effect();
    if (cleanup) drawn.cleanups.push(cleanup);
  },
  useEffectEvent: (run: unknown) => run,
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, read: () => unknown) => {
    subscribe(() => undefined);
    return read();
  },
}));
vi.mock("next-intl", () => ({ useTranslations: (space: string) => (key: string) => `${space}.${key}` }));
vi.mock("@linkyo/ui", () => ({ toast: (what: unknown) => void drawn.toasts.push(what) }));

const { sheetFile, useSheetAhead, useSheetFile } = await import("./sheet-file");

class Tag {
  constructor(private readonly name: string, private readonly inside = "main") {}
  closest(selector: string) {
    return selector.split(", ").some((one) => one === this.name || one === this.inside) ? this : null;
  }
}
let page: EventTarget & { readyState: string };
let view: EventTarget & { requestIdleCallback?: (run: () => void) => number; cancelIdleCallback?: () => void; setTimeout: (run: () => void) => number; clearTimeout: () => void };
let idle: (() => void)[];
/** The failures handed to the layout's island (features/errors/client-error), as its listener gets them. */
let handed: { type: string; error: unknown }[];
/** `from`: what the focus left, null when nothing had it. */
const does = (type: string, name: string, from?: Tag | null, inside?: string) => {
  const event = new Event(type);
  Object.defineProperty(event, "target", { value: new Tag(name, inside) });
  if (from !== undefined) Object.defineProperty(event, "relatedTarget", { value: from });
  page.dispatchEvent(event);
};
const presses = (key: string, held: { ctrlKey?: boolean } = {}) =>
  page.dispatchEvent(Object.assign(new Event("keydown"), { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held }));
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A file that comes, or is refused, when the test says so. */
function net() {
  const asked: { come: () => void; refuse: () => void }[] = [];
  const file = sheetFile(() => new Promise<{ Sheet: string }>((resolve, reject) => asked.push({ come: () => resolve({ Sheet: "sheet" }), refuse: () => reject(new Error("offline")) })));
  return { asked, file };
}

beforeEach(() => {
  drawn.cleanups = [];
  drawn.toasts = [];
  idle = [];
  handed = [];
  page = Object.assign(new EventTarget(), { readyState: "complete" });
  view = Object.assign(new EventTarget(), {
    requestIdleCallback: (run: () => void) => idle.push(run),
    cancelIdleCallback: () => void (idle = []),
    setTimeout: (run: () => void) => idle.push(run),
    clearTimeout: () => void (idle = []),
  });
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", view);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("Element", Tag);
  // Neither is in Node.
  vi.stubGlobal("ErrorEvent", class extends Event {
    error: unknown;
    constructor(type: string, { error }: { error: unknown }) {
      super(type);
      this.error = error;
    }
  });
  vi.stubGlobal("dispatchEvent", (event: Event & { error: unknown }) => void handed.push({ type: event.type, error: event.error }));
});

describe("the file of a sheet", () => {
  it("is asked for once at a time, and again after a refusal", async () => {
    const { asked, file } = net();
    const first = file.load();
    void file.load();
    expect(asked).toHaveLength(1);
    asked[0]?.refuse();
    expect(await first).toBe(false);
    const second = file.load();
    expect(asked).toHaveLength(2);
    asked[1]?.come();
    expect(await second).toBe(true);
    expect(file.get()).toEqual({ Sheet: "sheet" });
    await file.load();
    expect(asked).toHaveLength(2);
  });

  it("is handed to the failure reports when it does not come: whoever asked for it takes the failure, and no window event names it", async () => {
    const { asked, file } = net();
    const came = file.load();
    void file.load();
    asked[0]?.refuse();
    expect(await came).toBe(false);
    expect(handed).toEqual([{ type: "linkyo:crash", error: new Error("offline") }]);
    void file.load();
    asked[1]?.come();
    await settled();
    expect(handed).toHaveLength(1);
  });
});

describe("a sheet that is wanted", () => {
  it("asks for nothing while nobody wants it", () => {
    const { asked, file } = net();
    expect(useSheetFile(file, false, vi.fn())).toBeNull();
    expect(asked).toHaveLength(0);
  });

  it("comes with its file, and at once from then on", async () => {
    const { asked, file } = net();
    const giveUp = vi.fn();
    expect(useSheetFile(file, true, giveUp)).toBeNull();
    asked[0]?.come();
    await settled();
    expect(useSheetFile(file, true, giveUp)).toEqual({ Sheet: "sheet" });
    expect(asked).toHaveLength(1);
    expect(giveUp).not.toHaveBeenCalled();
  });

  it.each([
    ["click", "button"],
    ["click", "a"],
    ["click", "[role=menuitem]"],
    ["focusin", "textarea", new Tag("button")],
    ["input", "input"],
  ])("is given up when somebody goes on with something else (%s, %s)", async (type, name, from?: Tag) => {
    const { asked, file } = net();
    const giveUp = vi.fn();
    useSheetFile(file, true, giveUp);
    does(type, name, from);
    expect(giveUp).toHaveBeenCalledTimes(1);
    // The screen draws again without it: nothing listens any more, and a refusal is nobody's business.
    for (const cleanup of drawn.cleanups) cleanup();
    does(type, name, from);
    asked[0]?.refuse();
    await settled();
    expect(giveUp).toHaveBeenCalledTimes(1);
    expect(drawn.toasts).toEqual([]);
  });

  it("stays wanted when the focus only goes back to a field, as after the ⌘K palette that asked for it", () => {
    const giveUp = vi.fn();
    useSheetFile(net().file, true, giveUp);
    does("focusin", "input", null);
    expect(giveUp).not.toHaveBeenCalled();
    // The field of a dialog that opens meanwhile: the sheet would come over it.
    does("focusin", "input", null, "[role=dialog]");
    expect(giveUp).toHaveBeenCalledTimes(1);
    does("input", "input");
    expect(giveUp).toHaveBeenCalledTimes(2);
  });

  it("stays wanted while somebody only reads or moves on with the keyboard", () => {
    const giveUp = vi.fn();
    useSheetFile(net().file, true, giveUp);
    does("click", "p");
    does("focusin", "button");
    presses("Tab");
    presses("?", { ctrlKey: true });
    expect(giveUp).not.toHaveBeenCalled();
  });

  it.each(["Escape", "?", "؟"])("is given up with %s: Escape takes the press back, the others open the list of shortcuts", (key) => {
    const giveUp = vi.fn();
    useSheetFile(net().file, true, giveUp);
    presses(key);
    expect(giveUp).toHaveBeenCalledTimes(1);
    for (const cleanup of drawn.cleanups) cleanup();
    presses(key);
    expect(giveUp).toHaveBeenCalledTimes(1);
  });

  it("says that its file did not come, and the next press asks again", async () => {
    const { asked, file } = net();
    const giveUp = vi.fn();
    useSheetFile(file, true, giveUp);
    asked[0]?.refuse();
    await settled();
    expect(drawn.toasts).toEqual([{ title: "app.invite.sheet.errors.serverError", tone: "danger" }]);
    expect(giveUp).toHaveBeenCalledTimes(1);
    useSheetFile(file, true, giveUp);
    expect(asked).toHaveLength(2);
  });
});

describe("a file fetched before anybody presses", () => {
  it("waits for the page and an idle moment", () => {
    const { asked, file } = net();
    page.readyState = "interactive";
    useSheetAhead(file);
    expect(idle).toHaveLength(0);
    view.dispatchEvent(new Event("load"));
    expect([asked.length, idle.length]).toEqual([0, 1]);
    idle[0]?.();
    expect(asked).toHaveLength(1);
  });

  it("does so in a browser without an idle callback, too", () => {
    const { asked, file } = net();
    delete view.requestIdleCallback;
    useSheetAhead(file);
    idle[0]?.();
    expect(asked).toHaveLength(1);
  });

  it("is not fetched once the screen is gone", () => {
    page.readyState = "interactive";
    useSheetAhead(net().file);
    for (const cleanup of drawn.cleanups) cleanup();
    view.dispatchEvent(new Event("load"));
    expect(idle).toHaveLength(0);
  });

  it("is left alone where somebody saves data, and where a screen does not ask for it", () => {
    useSheetAhead(net().file, false);
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    useSheetAhead(net().file);
    expect(idle).toHaveLength(0);
  });
});
