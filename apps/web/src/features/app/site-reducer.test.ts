import type { Block, Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import type { Release } from "@/features/account/types";
import { initialEditorState } from "@/features/directions/editor/state";
import { discardDoc } from "@/features/publishing/release";

import { siteReducer, withSettings, type SiteDoc } from "./site-context";

// Provenance on the owner's own edits: an AI block that is changed becomes "ai-edited"; the profile's
// list of AI texts stays as it is when the owner edits them (only a new applied draft replaces it).

const link = (id: string, origin?: Block["origin"]): Block =>
  ({ id, type: "link", title: `Link ${id}`, url: `https://example.com/${id}`, visible: true, highlight: false, ...(origin ? { origin } : {}) });

const profile: Page["profile"] = {
  username: "lio-vance",
  displayName: "Lio Vance",
  bio: "DJ und Produzent aus Berlin.",
  tagline: "DJ · Producer",
  avatar: { src: "none:", alt: "" },
  verified: false,
  locale: "de",
  aiFields: ["tagline", "bio"],
};

const doc = (blocks: Block[]): SiteDoc => ({ profile, blocks, sizes: {}, theme: { template: "nocturne" } });

describe("siteReducer provenance", () => {
  it("an update of an AI block makes it ai-edited (one undoable step)", () => {
    const state = initialEditorState(doc([link("a", "ai"), link("b")]));
    const next = siteReducer(state, { type: "update", id: "a", patch: { title: "Neu" } as Partial<Block> });
    expect(next.present.blocks[0]).toMatchObject({ id: "a", title: "Neu", origin: "ai-edited" });
    expect(next.past).toHaveLength(1);
    expect(siteReducer(next, { type: "undo" }).present.blocks[0]?.origin).toBe("ai");
  });

  it("other blocks keep their origin: human stays human, ai-edited stays ai-edited", () => {
    const state = initialEditorState(doc([link("a", "ai-edited"), link("b"), link("c", "human")]));
    let next = siteReducer(state, { type: "update", id: "a", patch: { title: "x" } as Partial<Block> });
    next = siteReducer(next, { type: "update", id: "b", patch: { title: "y" } as Partial<Block> });
    next = siteReducer(next, { type: "update", id: "c", patch: { title: "z" } as Partial<Block> });
    expect(next.present.blocks.map((block) => block.origin)).toEqual(["ai-edited", undefined, "human"]);
  });

  it("details filled in later (enrich) do not change an AI block's origin", () => {
    const state = initialEditorState(doc([link("a", "ai")]));
    const next = siteReducer(state, { type: "enrich", id: "a", patch: { title: "From the platform" } as Partial<Block> });
    expect(next.present.blocks[0]?.origin).toBe("ai");
  });

  it("editing the bio keeps profile.aiFields as it is", () => {
    const state = initialEditorState(doc([]));
    const next = siteReducer(state, { type: "profile", patch: { bio: "Neu geschrieben." } });
    expect(next.present.profile.bio).toBe("Neu geschrieben.");
    expect(next.present.profile.aiFields).toEqual(["tagline", "bio"]);
    // A whole profile from a form (as the profile sheet saves it) keeps it too, even without the list.
    const { aiFields: _ignored, ...form } = { ...profile, displayName: "Lio V." };
    const saved = siteReducer(state, { type: "profile", patch: { ...form, aiFields: undefined } });
    expect(saved.present.profile).toMatchObject({ displayName: "Lio V.", aiFields: ["tagline", "bio"] });
  });

  it("only applying a draft (replace) changes the list", () => {
    const state = initialEditorState(doc([]));
    const next = siteReducer(state, { type: "replace", doc: { ...doc([link("n", "ai")]), profile: { ...profile, aiFields: ["bio"] } } });
    expect(next.present.profile.aiFields).toEqual(["bio"]);
    expect(siteReducer(next, { type: "undo" }).present.profile.aiFields).toEqual(["tagline", "bio"]);
  });
});

// D-09: Settings › Sichtbarkeit lives on the profile, but it is a setting of the page, not content.
describe("siteReducer and the page's visibility", () => {
  const paused = { paused: true, search: false, title: "Lio Vance – DJ", description: "Sets und Termine." };
  const withVisibility = (visibility?: Page["profile"]["visibility"]): SiteDoc => ({ ...doc([link("a")]), profile: { ...profile, ...(visibility ? { visibility } : {}) } });

  it("is changed like any profile field, as one undoable step", () => {
    const state = initialEditorState(withVisibility());
    const next = siteReducer(state, { type: "profile", patch: { visibility: { paused: true } } });
    expect(next.present.profile.visibility).toEqual({ paused: true });
    expect(siteReducer(next, { type: "undo" }).present.profile.visibility).toBeUndefined();
  });

  it("is kept when a draft, a proposal or an imported page replaces the page: the AI never unpauses or publishes it", () => {
    const state = initialEditorState(withVisibility(paused));
    const draft: SiteDoc = { ...doc([link("ai-1", "ai")]), profile: { ...profile, displayName: "Neu" } };
    const next = siteReducer(state, { type: "replace", doc: draft });
    expect(next.present.profile.displayName).toBe("Neu");
    expect(next.present.profile.visibility).toEqual(paused);
    // An imported file that carries other settings does not bring them either.
    const file = withVisibility({ paused: false, title: "Fremd" });
    expect(siteReducer(state, { type: "replace", doc: file }).present.profile.visibility).toEqual(paused);
    // A document that already carries the page's settings is taken as it is (an import's Undo compares it).
    const same = withVisibility(paused);
    expect(siteReducer(state, { type: "replace", doc: same }).present).toBe(same);
    // A page without settings stays without them.
    expect(siteReducer(initialEditorState(withVisibility()), { type: "replace", doc: file }).present.profile).not.toHaveProperty("visibility");
  });

  it("comes from the server as it is when the store replaced the page (reset)", () => {
    const state = initialEditorState(withVisibility(paused));
    expect(siteReducer(state, { type: "reset", doc: withVisibility() }).present.profile.visibility).toBeUndefined();
  });

  // ADR 0101: the QR code on computers is switched off in Settings › Sichtbarkeit, never by the AI or a file.
  it("keeps the desktop QR code switched off when a draft, a proposal or an imported page replaces the page", () => {
    const off = { desktopQr: false };
    const state = initialEditorState(withVisibility(off));
    // An AI draft or a proposal carries no visibility (the AI never writes it): the page keeps its own.
    const draft: SiteDoc = { ...doc([link("ai-1", "ai")]), profile: { ...profile, displayName: "Neu" } };
    expect(siteReducer(state, { type: "replace", doc: draft }).present.profile.visibility).toEqual(off);
    // Prepared for its Undo (withSettings), the draft takes the page's very settings and is applied as it is.
    const applied = withSettings(draft, state.present.profile);
    expect(applied.profile.visibility).toBe(state.present.profile.visibility);
    expect(siteReducer(state, { type: "replace", doc: applied }).present).toBe(applied);
    // An imported file never switches it back on: not with the code shown, not without settings, not with its kit.
    expect(siteReducer(state, { type: "replace", doc: withVisibility({ desktopQr: true }) }).present.profile.visibility).toEqual(off);
    expect(siteReducer(state, { type: "replace", doc: withVisibility(), kit: "incoming" }).present.profile.visibility).toEqual(off);
    // Nor does a file switch it off on a page that shows the code.
    const shown = initialEditorState(withVisibility({ search: false }));
    expect(siteReducer(shown, { type: "replace", doc: withVisibility(off) }).present.profile.visibility).toEqual({ search: false });
  });

  it("switches the desktop QR code off like any other setting, as one undoable step", () => {
    const state = initialEditorState(withVisibility(paused));
    const off = siteReducer(state, { type: "profile", patch: { visibility: { ...paused, desktopQr: false } } });
    expect(off.present.profile.visibility).toEqual({ ...paused, desktopQr: false });
    expect(siteReducer(off, { type: "undo" }).present.profile.visibility).toEqual(paused);
  });
});

// ADR 0089: a business page on Laufbahn (the team's `documents: false`, Chili Massage's once he claims it) offers no
// generated Lebenslauf. An AI draft or a proposal is built without the flag (plan-to-page's profile): the page keeps it.
describe("siteReducer and a business page's `documents: false`", () => {
  const business: SiteDoc = { ...doc([link("a")]), profile: { ...profile, documents: false } };
  const draft: SiteDoc = { ...doc([link("ai-1", "ai")]), profile: { ...profile, displayName: "Neu" } };

  it("is kept when an AI draft or a proposal replaces the page, and when it is prepared for its Undo", () => {
    const state = initialEditorState(business);
    expect(siteReducer(state, { type: "replace", doc: draft }).present.profile.documents).toBe(false);
    const applied = withSettings(draft, state.present.profile);
    expect(applied.profile).toMatchObject({ displayName: "Neu", documents: false });
    const next = siteReducer(state, { type: "replace", doc: applied });
    expect(next.present).toBe(applied);
    expect(siteReducer(next, { type: "undo" }).present).toBe(state.present);
  });

  it("is kept by an import without it, and brought by an import with it; a page without it gets none from a draft", () => {
    expect(siteReducer(initialEditorState(business), { type: "replace", doc: draft, kit: "incoming" }).present.profile.documents).toBe(false);
    const plain = initialEditorState(doc([link("a")]));
    expect(siteReducer(plain, { type: "replace", doc: business, kit: "incoming" }).present.profile.documents).toBe(false);
    expect(siteReducer(plain, { type: "replace", doc: business }).present.profile).not.toHaveProperty("documents");
    expect(withSettings(draft, plain.present.profile)).toBe(draft);
  });
});

// ADR 0095: the media kit holds the creator's own figures and its switch; only an imported file brings one.
describe("siteReducer and the media kit", () => {
  const kit: NonNullable<Page["profile"]["mediaKit"]> = { on: true, reachAsOf: "2026-11-29", reach: [{ id: "ig", platform: "instagram", handle: "@lio", metric: "followers", value: 12_000 }] };
  const withKit = (mediaKit?: Page["profile"]["mediaKit"], visibility?: Page["profile"]["visibility"]): SiteDoc => ({
    ...doc([link("a")]),
    profile: { ...profile, ...(visibility ? { visibility } : {}), ...(mediaKit ? { mediaKit } : {}) },
  });

  it("is kept when an AI draft or a proposal replaces the page, whatever it brought", () => {
    const state = initialEditorState(withKit(kit));
    const draft: SiteDoc = { ...doc([link("ai-1", "ai")]), profile: { ...profile, displayName: "Neu" } };
    expect(siteReducer(state, { type: "replace", doc: draft }).present.profile.mediaKit).toBe(kit);
    const other = withKit({ on: true, reach: [] });
    expect(siteReducer(state, { type: "replace", doc: other }).present.profile.mediaKit).toBe(kit);
    // A page without a kit gets none from a draft.
    expect(siteReducer(initialEditorState(withKit()), { type: "replace", doc: other }).present.profile).not.toHaveProperty("mediaKit");
  });

  it("comes from the document when an import says so (`kit: \"incoming\"`), the visibility still the page's own", () => {
    const paused = { paused: true };
    const state = initialEditorState(withKit(kit, paused));
    const incoming = { reach: [{ id: "tt", platform: "tiktok" as const, handle: "@lio", metric: "followers" as const, value: 3_000 }] };
    const next = siteReducer(state, { type: "replace", doc: withKit(incoming, { paused: false }), kit: "incoming" });
    expect(next.present.profile.mediaKit).toBe(incoming);
    expect(next.present.profile.visibility).toBe(paused);
    // A file without a kit, taken as it is, leaves the page without one.
    expect(siteReducer(state, { type: "replace", doc: withKit(undefined, paused), kit: "incoming" }).present.profile).not.toHaveProperty("mediaKit");
    // One step: undo brings the kit back.
    expect(siteReducer(next, { type: "undo" }).present.profile.mediaKit).toBe(kit);
  });

  it("takes a document that already carries the page's settings as it is (an import's Undo compares it)", () => {
    const paused = { paused: true };
    const state = initialEditorState(withKit(kit, paused));
    const same = withKit(kit, paused);
    expect(siteReducer(state, { type: "replace", doc: same }).present).toBe(same);
    const imported = withKit({ reach: [] }, paused);
    expect(siteReducer(state, { type: "replace", doc: imported, kit: "incoming" }).present).toBe(imported);
  });

  it("lets an applied AI draft or proposal be found again for its Undo: prepared with the page's settings, it is taken as it is", () => {
    const paused = { paused: true };
    const state = initialEditorState(withKit(kit, paused));
    const draft: SiteDoc = { ...doc([link("ai-1", "ai")]), profile: { ...profile, displayName: "Neu" } };
    // As the AI and proposal screens built it before: without the page's settings the page takes a copy, so
    // `latest() === applied` (the toast's Undo) never held for a page with a kit.
    expect(siteReducer(state, { type: "replace", doc: draft }).present).not.toBe(draft);
    const applied = withSettings(draft, state.present.profile);
    expect(applied.profile).toMatchObject({ displayName: "Neu", mediaKit: kit, visibility: paused });
    const next = siteReducer(state, { type: "replace", doc: applied });
    expect(next.present).toBe(applied);
    expect(siteReducer(next, { type: "undo" }).present).toBe(state.present);
    // A page without settings takes the draft itself, as before.
    expect(withSettings(draft, initialEditorState(withKit()).present.profile)).toBe(draft);
  });

  it("is changed like any profile field, as one undoable step", () => {
    const state = initialEditorState(withKit());
    const next = siteReducer(state, { type: "profile", patch: { mediaKit: kit } });
    expect(next.present.profile.mediaKit).toBe(kit);
    expect(siteReducer(next, { type: "undo" }).present.profile.mediaKit).toBeUndefined();
  });
});

// ADR 0098: "Änderungen verwerfen" is a client-side `replace` of the working copy with what visitors see.
describe("siteReducer and a discard of unpublished changes", () => {
  type LiveBlock = Extract<Block, { type: "live" }>;
  type LinkBlock = Extract<Block, { type: "link" }>;
  const live = (patch: Partial<LiveBlock>): LiveBlock => ({ id: "live", type: "live", platform: "twitch", channel: "lio", url: "https://www.twitch.tv/lio", isLive: false, visible: true, highlight: false, ...patch });
  const kit: NonNullable<Page["profile"]["mediaKit"]> = { on: true, reach: [] };
  const visibility = { paused: true, title: "Lio Vance – DJ" };
  // What visitors see: the profile as published, three blocks in the published order and an older look.
  const release: Release = {
    page: { profile: { ...profile, bio: "Veröffentlicht." }, blocks: [link("a"), live({ title: "Freitag" }), link("b")] },
    theme: { template: "daylight" },
    publishedAt: "2026-12-01T09:00:00.000Z",
  };
  // The working copy since: a new bio and a new block, "a" retitled and switched off, the live block on air with a new
  // title, a new look, and the page's own settings.
  const working: SiteDoc = {
    profile: { ...profile, bio: "Noch privat.", visibility, mediaKit: kit },
    blocks: [{ ...(link("a") as LinkBlock), title: "Neu", visible: false }, live({ title: "Samstag", isLive: true, viewers: 40 }), link("b"), link("c")],
    sizes: {},
    theme: { template: "nocturne" },
  };

  it("goes back to the published content and look in one undo step", () => {
    const state = initialEditorState(working);
    const doc = withSettings(discardDoc({ release }, working), working.profile);
    const next = siteReducer(state, { type: "replace", doc });
    // The page takes this very object, so the toast's Undo (`latest() === doc`) finds it.
    expect(next.present).toBe(doc);
    expect(next.present.profile.bio).toBe("Veröffentlicht.");
    expect(next.present.blocks.map((block) => block.id)).toEqual(["a", "live", "b"]);
    expect(next.present.blocks[0]).toMatchObject({ title: "Link a" });
    expect(next.present.blocks[1]).toMatchObject({ title: "Freitag" });
    expect(next.present.theme).toEqual({ template: "daylight" });
    expect(next.past).toHaveLength(1);
    expect(next.future).toEqual([]);
    expect(siteReducer(next, { type: "undo" }).present).toBe(working);
  });

  it("keeps the page's settings, the live status and the hides, which already apply without a publish", () => {
    const next = siteReducer(initialEditorState(working), { type: "replace", doc: discardDoc({ release }, working) });
    expect(next.present.profile.visibility).toBe(visibility);
    expect(next.present.profile.mediaKit).toBe(kit);
    expect(next.present.blocks[1]).toMatchObject({ isLive: true, viewers: 40 });
    // Hide wins: the block switched off since stays off; going back never shows it again.
    expect(next.present.blocks[0]).toMatchObject({ visible: false });
    expect(next.present.blocks[2]).toMatchObject({ visible: true });
  });

  it("changes nothing without a published copy (manual publishing is off)", () => {
    expect(discardDoc({}, working)).toBe(working);
  });
});
