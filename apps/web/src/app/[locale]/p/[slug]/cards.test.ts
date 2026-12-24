import { beforeEach, describe, expect, it, vi } from "vitest";

import { kitAddress, pageAddress } from "@/lib/page-url";

/**
 * The share cards of a prepared page's project and media kit print the address the page will have. A team page's /p link
 * ends in random letters that protect it: its cards print the page's own username, never the link. A page of the code
 * prints what it always has.
 */
const state = vi.hoisted(() => ({ printed: [] as string[], online: true }));
vi.mock("next-intl/server", () => ({ getTranslations: () => Promise.resolve((key: string) => key) }));
vi.mock("@/features/share/og-card", () => ({
  OG_SIZE: { width: 1200, height: 630 },
  ogProjectCard: ({ address }: { address: string }) => state.printed.push(address),
}));
vi.mock("@/features/media-kit/card", () => ({ kitCard: ({ address }: { address: string }) => state.printed.push(address) }));
vi.mock("@/features/directions/poster/project-page", () => ({ findProject: () => ({ kind: "found", project: { slug: "arbeit" } }) }));
vi.mock("@linkyo/blocks/media-kit", () => ({ isKitOn: () => true }));
vi.mock("@/features/previews/server/load", () => ({
  loadPreview: () =>
    Promise.resolve(
      state.online
        ? { preview: { username: "juna", theme: {}, pages: {}, name: {} }, page: { profile: { username: "juna", displayName: "Juna", locale: "de" }, blocks: [] } }
        : null,
    ),
}));

const projectFile = await import("./[project]/opengraph-image");
const kitFile = await import("./media-kit/opengraph-image");
const pageFile = await import("./opengraph-image");
const project = projectFile.default;
const kit = kitFile.default;

const draw = async (slug: string) => {
  await project({ params: Promise.resolve({ locale: "de", slug, project: "arbeit" }) });
  await kit({ params: Promise.resolve({ locale: "de", slug }) });
};

beforeEach(() => {
  state.printed = [];
  state.online = true;
});

describe("the address on a prepared page's cards", () => {
  it("is the username for a team page, whose link stays unprinted", async () => {
    await draw("juna-x7k2pq");
    expect(state.printed).toEqual([`${pageAddress("juna")}/arbeit`, kitAddress("juna")]);
    expect(state.printed.join()).not.toContain("x7k2pq");
  });

  it("stays the slug's for a page of the code", async () => {
    await draw("jonas-brandt");
    expect(state.printed).toEqual([`${pageAddress("jonas-brandt")}/arbeit`, kitAddress("jonas-brandt")]);
  });
});

describe("a card asked for before its page was online", () => {
  it.each([
    ["the page's", pageFile],
    ["the project's", projectFile],
    ["the media kit's", kitFile],
  ])("%s answers \"not found\" itself, for five minutes at most: Next keeps a thrown one for a year", async (_name, file) => {
    state.online = false;
    const answer = await file.default({ params: Promise.resolve({ locale: "de", slug: "juna-x7k2pq", project: "arbeit" }) });
    expect(answer).toBeInstanceOf(Response);
    expect(answer.status).toBe(404);
    expect(state.printed).toEqual([]);
    expect(file.revalidate).toBe(300);
  });
});
