import type { Block, BlockOf } from "@linkyo/blocks";
import { NextIntlClientProvider } from "next-intl";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@linkyo/ui", async (original) => ({ ...(await original<Record<string, unknown>>()), toast }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
vi.mock("./site-context", () => ({ useSite: () => ({ doc: { blocks: [] }, site: {} }) }));

import type { BlockEditor } from "./block-editor";
import { useShowRules } from "./edit-sheet";

// Past events leave the page by themselves (ADR 0097). A save that changes the page and leaves an events block without
// an upcoming show says so in a neutral toast, which never says "saved": a real account's sync confirms that later,
// and the demo must never claim it.

/** 3 December 2026, 10:00 UTC: 28 November has ended (29 November, 12:00 UTC); July 2027 is ahead. */
const NOW = new Date("2026-12-03T10:00:00.000Z");
const FILES = { de, en, ar } as const;
const fail = (error: Error) => {
  throw error;
};

type Show = BlockOf<"events">["items"][number];
const show = (date: string, city = "Leipzig"): Show => ({ date, city, venue: "Werk 2", url: "https://tickets.example.com/x", status: "onsale" });
const events = (dates: readonly string[]): BlockOf<"events"> => ({ id: "tour", type: "events", visible: true, highlight: false, items: dates.map((date) => show(date)) });
const link: BlockOf<"link"> = { id: "shop", type: "link", visible: true, highlight: false, title: "Shop", url: "https://shop.example" };

/** A block editor whose save answers `saved` (false: the schema found a problem), as `useBlockEditor` would. */
function editorFor(draft: Block, options: { dirty: boolean; saved?: boolean; busy?: boolean }): BlockEditor<Block> {
  return {
    draft,
    errors: null,
    change: () => undefined,
    save: vi.fn(() => options.saved ?? true),
    dirty: options.dirty,
    failedSaves: 0,
    busy: options.busy ?? false,
    setBusy: () => undefined,
  };
}

/** The editor `useShowRules` hands the sheet, from one render in `locale`. */
function withRules(editor: BlockEditor<Block>, creating?: boolean, locale: keyof typeof FILES = "de"): BlockEditor<Block> {
  const out: { rules?: BlockEditor<Block> } = {};
  function Probe() {
    out.rules = creating === undefined ? useShowRules(editor) : useShowRules(editor, creating);
    return null;
  }
  renderToStaticMarkup(h(NextIntlClientProvider, { locale, messages: FILES[locale], timeZone: "Europe/Berlin", onError: fail, children: h(Probe) }));
  if (!out.rules) throw new Error("not rendered");
  return out.rules;
}

describe("useShowRules after a save of an events block", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    toast.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("says the block is not on the page when a changed draft has no upcoming show, without saying saved", () => {
    const editor = editorFor(events(["2026-11-28", "2026-11-30"]), { dirty: true });
    expect(withRules(editor).save()).toBe(true);
    expect(editor.save).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ title: "Alle Shows sind vorbei, deshalb steht der Block gerade nicht auf deiner Seite." });
  });

  it("says so for a block being created (the Add sheet, a new block), changed or not", () => {
    expect(withRules(editorFor(events(["2026-11-28"]), { dirty: false }), true, "en").save()).toBe(true);
    expect(toast).toHaveBeenCalledWith({ title: "All shows are over, so the block isn't on your page right now." });
  });

  it("says nothing after a save with nothing changed: nothing was dispatched", () => {
    expect(withRules(editorFor(events(["2026-11-28"]), { dirty: false })).save()).toBe(true);
    expect(withRules(editorFor(events(["2026-11-28"]), { dirty: false }), false).save()).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });

  it("says nothing while a show is ahead (an undated one counts: it has not ended)", () => {
    expect(withRules(editorFor(events(["2026-11-28", "2027-07-03"]), { dirty: true })).save()).toBe(true);
    // A show on 2 December has not ended yet at 10:00 UTC on the 3rd.
    expect(withRules(editorFor(events(["2026-12-02"]), { dirty: true })).save()).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });

  it("says nothing when the save did not go through", () => {
    // The schema found a problem (the editor's own save answered false).
    expect(withRules(editorFor(events(["2026-11-28"]), { dirty: true, saved: false })).save()).toBe(false);
    // Photos still on their way.
    const busy = editorFor(events(["2026-11-28"]), { dirty: true, busy: true });
    expect(withRules(busy).save()).toBe(false);
    expect(busy.save).not.toHaveBeenCalled();
    // A show without its city: the sheet asks for it first.
    const cityless = editorFor({ ...events([]), items: [show("2026-11-28", "")] }, { dirty: true });
    expect(withRules(cityless).save()).toBe(false);
    expect(cityless.save).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("leaves every other block's editor as it is", () => {
    const editor = editorFor(link, { dirty: true });
    expect(withRules(editor, true)).toBe(editor);
  });

  it("words the toast in every language without claiming a save", () => {
    const words = [de, en, ar].map((messages) => messages.app.fields.savedAllPast);
    expect(words[2]).toBe("انتهت كل العروض، لذلك لا تظهر الكتلة في صفحتك الآن.");
    for (const text of words) expect(text).not.toMatch(/gespeichert|saved|حُفظ|حفظ|محفوظ/i);
  });
});
