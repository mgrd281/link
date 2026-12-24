import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PublicPage } from "@/features/creator/public-page";

/**
 * The share cards of a creator's page, a project and the media kit. A card is a photo fetched and a picture drawn, for
 * every service that shows a link: each is kept like its page (drawn on the first request, for a minute, dropped with
 * the page, features/creator/revalidate.ts), and answers "not found" itself. That it is kept, drawn anew and gone in time
 * is proven on a production build (e2e/share-cards-real.spec.ts).
 */
const state = vi.hoisted((): { found: unknown; drawn: string[]; kept: unknown[] } => ({ found: null, drawn: [], kept: [] }));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: () => Promise.resolve(state.found), cardPage: ({ page }: PublicPage) => page }));
vi.mock("@/features/share/og-card", () => {
  const draw = (name: string) => ({ kept }: { kept?: boolean }) => {
    state.drawn.push(name);
    state.kept.push(kept);
    return new Response("drawn");
  };
  return { OG_SIZE: { width: 1200, height: 630 }, ogCard: draw("page"), ogProjectCard: draw("project"), ogMediaKitCard: draw("kit") };
});
vi.mock("next-intl/server", () => ({ getTranslations: () => Promise.resolve((key: string) => key) }));

const cards = {
  page: await import("./opengraph-image"),
  project: await import("./[project]/opengraph-image"),
  kit: await import("./media-kit/opengraph-image"),
};
const names = ["page", "project", "kit"] as const;
const ask = (name: (typeof names)[number], project = "arbeit") => cards[name].default({ params: Promise.resolve({ username: "juna", project }) });

const page = (kit: object = { on: true, about: "Sound" }) => ({
  page: {
    profile: { username: "juna", displayName: "Juna", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de", mediaKit: kit },
    blocks: [{ id: "p1", type: "project", slug: "arbeit", title: "Arbeit", summary: "Eine Arbeit.", visible: true }],
  },
  theme: {},
  updatedAt: "2026-12-24T10:00:00Z",
});

beforeEach(() => {
  state.found = page();
  state.drawn = [];
  state.kept = [];
});

describe("the share cards under /u", () => {
  it.each(names)("the %s card is made on the first request and kept for a minute, as the page is", async (name) => {
    expect(cards[name].generateStaticParams()).toEqual([]);
    expect(cards[name].revalidate).toBe(60);
    expect((await ask(name)).status).toBe(200);
    expect(state.drawn).toEqual([name]);
  });

  // The kit's card has no photo (features/share/og-photo.test.ts has the rest).
  it("a card with a photo says that it is kept, so it is not drawn while the photo is only late", async () => {
    for (const name of names) await ask(name);
    expect(state.kept).toEqual([true, true, undefined]);
  });

  // Next keeps a thrown "not found" for a year and without its address: neither the minute nor a publish brings the card back.
  it.each(names)("the %s card answers a page nobody sees with a 404 of its own, and draws nothing", async (name) => {
    state.found = null;
    const answer = await ask(name);
    expect(answer).toBeInstanceOf(Response);
    expect(answer.status).toBe(404);
    expect(state.drawn).toEqual([]);
  });

  it("so do a project the page has not, a kit that is off, and the kit of a paused page", async () => {
    expect((await ask("project", "nirgends")).status).toBe(404);
    state.found = page({ on: false });
    expect((await ask("kit")).status).toBe(404);
    state.found = { ...page(), paused: true };
    expect((await ask("kit")).status).toBe(404);
    expect(state.drawn).toEqual([]);
  });
});
