import { NO_IMAGE, type Page } from "@linkyo/blocks";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PREVIEWS, previewPage } from "../registry";

/** H3.4: a page under /p is the one in the code, else the one the team has put online. */
const state = vi.hoisted(() => ({
  enabled: true,
  rpc: vi.fn<(name: string, args: unknown) => Promise<{ data: unknown; error: unknown }>>(),
  signals: [] as AbortSignal[],
}));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => ({
      abortSignal: (signal: AbortSignal) => {
        state.signals.push(signal);
        return state.rpc(name, args);
      },
    }),
  }),
}));

const { loadPreview } = await import("./load");

const NOW = new Date("2026-12-24T10:00:00Z");
const page = (locale: "de" | "en" | "ar", extra: Partial<Page["profile"]> = {}): Page => ({
  profile: { username: "old-name", displayName: "Juna", bio: "", avatar: { src: "https://elsewhere.example/a.jpg", alt: "" }, verified: false, locale, ...extra },
  blocks: [
    { id: "a", type: "link", visible: true, highlight: false, title: "Shown", url: "https://example.com" },
    { id: "b", type: "link", visible: false, highlight: false, title: "Hidden", url: "https://example.com" },
  ],
});
const online = (over: Record<string, unknown> = {}) => ({
  slug: "juna-neu",
  invited: false,
  username: "juna",
  name: { de: "Juna" },
  theme: { template: "nocturne", nonsense: 1 },
  pages: { de: page("de"), en: page("en") },
  verified: false,
  ...over,
});
const answer = (data: unknown, error: unknown = null) => state.rpc.mockResolvedValue({ data, error });

beforeEach(() => {
  state.enabled = true;
  state.signals = [];
  state.rpc.mockReset().mockImplementation(() => {
    throw new Error("the database was asked");
  });
});

describe("loadPreview: what is in the code", () => {
  it("answers every slug of the code exactly as previewPage, and never asks", async () => {
    for (const slug of Object.keys(PREVIEWS)) {
      for (const locale of ["de", "en", "ar", "fr"]) expect(await loadPreview(slug, locale, NOW), `${slug} ${locale}`).toEqual(previewPage(slug, locale, NOW));
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("asks nothing for a slug that cannot be one, or without real accounts", async () => {
    for (const slug of ["a", "ab", "Juna-Neu", "-juna", "juna-", "juna_neu", "x".repeat(65), "../etc", "__proto__", "constructor.x"]) expect(await loadPreview(slug, "de", NOW), slug).toBeNull();
    state.enabled = false;
    expect(await loadPreview("juna-neu", "de", NOW)).toBeNull();
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("loadPreview: what the team has put online", () => {
  it("asks prepared_page with a limit, and shows the page as a visitor may see it", async () => {
    answer(online());
    const found = await loadPreview("juna-neu", "de", NOW);
    expect(state.rpc).toHaveBeenCalledWith("prepared_page", { page_slug: "juna-neu" });
    expect(state.signals).toHaveLength(1);
    expect(found?.preview).toMatchObject({ name: { de: "Juna" }, username: "juna", theme: { template: "nocturne" }, verified: false });
    expect(found?.preview.theme).toEqual({ template: "nocturne" });
    expect(Object.keys(found?.preview.pages ?? {})).toEqual(["de", "en"]);
    expect(found?.preview.invite).toBeUndefined();
    // Hidden blocks and foreign pictures never reach a visitor.
    expect(found?.page.blocks.map((block) => block.id)).toEqual(["a"]);
    expect(found?.page.profile.avatar.src).toBe(NO_IMAGE);
  });

  it("says that a page is invited, never to whom", async () => {
    answer(online({ invited: true }));
    expect((await loadPreview("juna-neu", "de", NOW))?.preview.invite).toEqual({ emailSha256: [] });
  });

  it("takes the address and the badge from the page's columns, never from the document", async () => {
    answer(online({ verified: true, pages: { de: page("de", { verified: false }) } }));
    expect((await loadPreview("juna-neu", "de", NOW))?.page.profile).toMatchObject({ username: "juna", verified: true });
    answer(online({ verified: false, pages: { de: page("de", { verified: true }) } }));
    expect((await loadPreview("juna-neu", "de", NOW))?.page.profile).toMatchObject({ username: "juna", verified: false });
  });

  it("is not found for a page that is not there, a language it lacks or cannot read, or an answer without a page", async () => {
    for (const [data, locale] of [
      [null, "de"],
      [online(), "ar"],
      [online(), "fr"],
      [online({ pages: { de: { profile: {} } } }), "de"],
      [online({ pages: null }), "de"],
      ["page", "de"],
    ] as const) {
      answer(data);
      expect(await loadPreview("juna-neu", locale, NOW), JSON.stringify(data)).toBeNull();
    }
  });

  it("is not found on a database without the migration", async () => {
    answer(null, { code: "PGRST202", message: "Could not find the function public.prepared_page" });
    expect(await loadPreview("juna-neu", "de", NOW)).toBeNull();
  });

  it("throws on any other error, so nothing false is cached", async () => {
    answer(null, { code: "57014", message: "TimeoutError" });
    await expect(loadPreview("juna-neu", "de", NOW)).rejects.toThrow("prepared_page");
  });
});
