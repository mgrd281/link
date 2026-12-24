import type { Block, Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import type { Release, Site } from "@/features/account/types";
import type { SiteDoc } from "@/features/app/site-context";

import {
  discardDoc,
  hasUnpublished,
  hiddenReleased,
  LIVE_BLOCK_FIELDS,
  LIVE_PROFILE_KEYS,
  MANUAL_FOR_NEW_ACCOUNTS,
  releaseCopy,
  releaseKey,
  sameContent,
  SERVER_PROFILE_KEYS,
  shownPage,
} from "./release";

type Profile = Page["profile"];

const theme: CreatorThemeConfig = { template: "nocturne" };
const kit = { on: true, intro: "Für Marken" } as Profile["mediaKit"];

const link = (id: string, extra: Partial<Block> = {}): Block =>
  ({ id, type: "link", title: `Link ${id}`, url: `https://example.com/${id}`, visible: true, highlight: false, ...extra }) as Block;
const text = (id: string, body: string, extra: Partial<Block> = {}): Block => ({ id, type: "text", text: body, visible: true, highlight: false, ...extra }) as Block;
const live = (id: string, extra: Record<string, unknown> = {}): Block => ({
  id,
  type: "live",
  platform: "twitch",
  channel: "lio",
  url: "https://twitch.tv/lio",
  isLive: false,
  title: "Freitag live",
  visible: true,
  highlight: false,
  ...extra,
});

const profile: Profile = {
  username: "lio-vance",
  displayName: "Lio Vance",
  bio: "DJ und Produzent aus Berlin.",
  avatar: { src: "none:", alt: "" },
  verified: false,
  locale: "de",
  visibility: { search: false },
  mediaKit: kit,
};

const page = (blocks: Block[], patch: Partial<Profile> = {}): Page => ({ profile: { ...profile, ...patch }, blocks });
const release = (published: Page, look: CreatorThemeConfig = theme): Release => ({ page: releaseCopy(published), theme: look, publishedAt: "2026-12-02T10:00:00.000Z" });
const site = (working: Page, published: Release | undefined, look: CreatorThemeConfig = theme): Pick<Site, "page" | "theme" | "release"> => ({ page: working, theme: look, release: published });
const blockOf = (shown: Page, id: string) => shown.blocks.find((block) => block.id === id) as Record<string, unknown> | undefined;

/** The same object with its keys in reverse order, all the way down (as Postgres may hand jsonb back). */
const reversed = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map(reversed) as T;
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).reverse().map(([key, field]) => [key, reversed(field)])) as T;
  return value;
};

describe("the lists that mirror the SQL helpers", () => {
  it("names the live settings, the server keys and a live block's status, and starts new accounts with the mode on (OD-2)", () => {
    expect(LIVE_PROFILE_KEYS).toEqual(["visibility", "mediaKit"]);
    expect(SERVER_PROFILE_KEYS).toEqual(["username", "verified"]);
    // I-10: playback, title, startsAt, channel, url and platform are content and wait for a publish.
    expect(LIVE_BLOCK_FIELDS).toEqual({ live: ["isLive", "viewers"] });
    expect(MANUAL_FOR_NEW_ACCOUNTS).toBe(true);
  });
});

describe("releaseCopy", () => {
  it("drops exactly the live settings (visibility and mediaKit) and keeps everything else", () => {
    const working = page([link("a")], { tagline: "DJ · Producer", aiFields: ["bio"] });
    const copy = releaseCopy(working);
    const { visibility: _visibility, mediaKit: _mediaKit, ...rest } = working.profile;
    expect(copy.profile).toEqual(rest);
    expect(Object.keys(working.profile).filter((key) => !(key in copy.profile))).toEqual(["visibility", "mediaKit"]);
    expect(copy.blocks).toEqual(working.blocks);
    // The working page is not changed.
    expect(working.profile.visibility).toEqual({ search: false });
    expect(working.profile.mediaKit).toBe(kit);
  });

  it("is the page's content as it is when there are no live settings", () => {
    const { visibility: _visibility, mediaKit: _mediaKit, ...bare } = profile;
    const working: Page = { profile: bare, blocks: [link("a")] };
    expect(releaseCopy(working)).toEqual(working);
  });
});

describe("shownPage", () => {
  it("is the working page itself without a release", () => {
    const working = page([link("a")]);
    expect(shownPage(working, undefined)).toBe(working);
  });

  it("takes the content from the release", () => {
    const published = page([link("a"), text("b", "Alt")], { bio: "Alter Text." });
    const working = page([text("b", "Neu"), link("c")], { bio: "Neuer Text.", displayName: "Lio V." });
    const shown = shownPage(working, release(published));
    expect(shown.profile.bio).toBe("Alter Text.");
    expect(shown.profile.displayName).toBe("Lio Vance");
    expect(shown.blocks.map((block) => block.id)).toEqual(["a", "b"]);
    expect(blockOf(shown, "b")?.text).toBe("Alt");
  });

  it("takes the live settings from the working copy: present, absent and removed", () => {
    const published = page([link("a")], { visibility: { paused: true }, mediaKit: { on: false } });
    const { visibility: _visibility, mediaKit: _mediaKit, ...bare } = profile;
    // Present in the working copy: the working value.
    expect(shownPage(page([], { visibility: { search: false }, mediaKit: kit }), release(published)).profile).toMatchObject({ visibility: { search: false }, mediaKit: kit });
    // Removed from (or never in) the working copy: absent, whatever the release had when it was taken.
    const shown = shownPage({ profile: bare, blocks: [] }, { page: published });
    expect("visibility" in shown.profile).toBe(false);
    expect("mediaKit" in shown.profile).toBe(false);
    // In the working copy but not in the release: present.
    const { visibility: _v, mediaKit: _m, ...plain } = published.profile;
    expect(shownPage(page([]), { page: { ...published, profile: plain } }).profile).toMatchObject({ visibility: { search: false }, mediaKit: kit });
  });

  it("takes the server keys (username and verified) from the working copy", () => {
    const published = page([link("a")], { username: "old-name", verified: false });
    const shown = shownPage(page([], { username: "lio", verified: true }), release(published));
    expect(shown.profile.username).toBe("lio");
    expect(shown.profile.verified).toBe(true);
  });

  it("takes a live block's isLive and viewers from the working block with the same id, never its title or next date", () => {
    const published = page([live("l", { isLive: false, title: "Freitag live", startsAt: "2026-12-04T20:00:00+01:00" })]);
    const working = page([live("l", { isLive: true, viewers: 312, title: "Neuer Titel", startsAt: "2026-12-05T20:00:00+01:00", channel: "neu" })]);
    expect(blockOf(shownPage(working, release(published)), "l")).toMatchObject({
      isLive: true,
      viewers: 312,
      title: "Freitag live",
      startsAt: "2026-12-04T20:00:00+01:00",
      channel: "lio",
    });
    // A viewer count the working block no longer has is gone too.
    const counted = page([live("l", { isLive: true, viewers: 20 })]);
    const ended = shownPage(page([live("l", { isLive: false })]), release(counted));
    expect(blockOf(ended, "l")).toMatchObject({ isLive: false });
    expect("viewers" in (blockOf(ended, "l") ?? {})).toBe(false);
  });

  it("never takes a live status from a working block with another id or of another type", () => {
    const published = page([live("l", { isLive: false })]);
    expect(blockOf(shownPage(page([live("other", { isLive: true, viewers: 9 })]), release(published)), "l")).toMatchObject({ isLive: false });
    // The same id on a block of another type: nothing is copied (and other types have no live fields).
    const shown = blockOf(shownPage(page([link("l", { isLive: true })]), release(published)), "l");
    expect(shown).toMatchObject({ type: "live", isLive: false });
    const links = page([link("a", { title: "Release" })]);
    expect(blockOf(shownPage(page([link("a", { title: "Working", isLive: true })]), release(links)), "a")).toEqual(links.blocks[0]);
  });

  it("does not show a live block that exists only in the working copy", () => {
    const shown = shownPage(page([link("a"), live("l", { isLive: true })]), release(page([link("a")])));
    expect(shown.blocks.map((block) => block.id)).toEqual(["a"]);
  });

  it("hide wins: a published block switched off in the working copy is hidden at once", () => {
    const shown = shownPage(page([link("a", { visible: false }), link("b")]), release(page([link("a"), link("b")])));
    expect(blockOf(shown, "a")?.visible).toBe(false);
    expect(blockOf(shown, "b")?.visible).toBe(true);
  });

  it("hide wins one way only: a block the release hides stays hidden while its working block is on", () => {
    const shown = shownPage(page([link("a", { visible: true })]), release(page([link("a", { visible: false })])));
    expect(blockOf(shown, "a")?.visible).toBe(false);
  });

  it("a block removed from the working copy hides nothing: it stays as published", () => {
    const shown = shownPage(page([link("b")]), release(page([link("a"), link("b")])));
    expect(shown.blocks.map((block) => [block.id, block.visible])).toEqual([
      ["a", true],
      ["b", true],
    ]);
  });

  it("only an explicit visible: false hides (stored JSON may lack the field, whose default is true)", () => {
    const { visible: _visible, ...bare } = link("a");
    const working = page([bare as Block]);
    const published = release(page([link("a")]));
    expect(blockOf(shownPage(working, published), "a")?.visible).toBe(true);
    expect(hiddenReleased({ page: working, release: published })).toEqual([]);
  });

  it("keeps the release's order and never changes its inputs", () => {
    const published = release(page([link("a"), live("l"), link("b")]));
    const working = page([link("b"), live("l", { isLive: true }), link("a", { visible: false })]);
    const before = structuredClone({ published, working });
    expect(shownPage(working, published).blocks.map((block) => block.id)).toEqual(["a", "l", "b"]);
    expect({ published, working }).toEqual(before);
  });
});

describe("releaseKey", () => {
  it("is the same whatever the key order, and leaves out the live settings, server keys and live status", () => {
    const working = page([link("a"), live("l", { isLive: true, viewers: 3 })]);
    expect(releaseKey(reversed(working), reversed(theme))).toBe(releaseKey(working, theme));
    const changed = page([link("a"), live("l", { isLive: false })], { visibility: { paused: true }, username: "neu", verified: true });
    expect(releaseKey({ ...changed, profile: { ...changed.profile, mediaKit: undefined } }, theme)).toBe(releaseKey(working, theme));
  });

  it("differs for content and for the theme", () => {
    expect(releaseKey(page([link("a", { title: "Neu" })]), theme)).not.toBe(releaseKey(page([link("a")]), theme));
    expect(releaseKey(page([link("a")]), { template: "daylight" })).not.toBe(releaseKey(page([link("a")]), theme));
  });
});

describe("hasUnpublished", () => {
  const blocks = [link("a"), text("b", "Hallo"), live("l")];
  const published = release(page(blocks));

  it("is false without a release, and right after switching on", () => {
    expect(hasUnpublished(site(page([link("x")]), undefined))).toBe(false);
    expect(hasUnpublished(site(page(blocks), published))).toBe(false);
  });

  it("is false for differences of key order only", () => {
    expect(hasUnpublished(site(reversed(page(blocks)), published, reversed(theme)))).toBe(false);
  });

  it("is false for the server keys (username and verified)", () => {
    expect(hasUnpublished(site(page(blocks, { username: "neu-name", verified: true }), published))).toBe(false);
  });

  it("is false for the live settings (visibility and mediaKit)", () => {
    expect(hasUnpublished(site(page(blocks, { visibility: { paused: true, title: "Pause" }, mediaKit: { on: false } }), published))).toBe(false);
    const { visibility: _visibility, mediaKit: _mediaKit, ...bare } = profile;
    expect(hasUnpublished(site({ profile: bare, blocks }, published))).toBe(false);
  });

  it("is false for a live block's status (isLive and viewers)", () => {
    expect(hasUnpublished(site(page([link("a"), text("b", "Hallo"), live("l", { isLive: true, viewers: 1200 })]), published))).toBe(false);
  });

  it("is false for a hide only: it is already applied", () => {
    expect(hasUnpublished(site(page([link("a", { visible: false }), text("b", "Hallo"), live("l")]), published))).toBe(false);
  });

  it("is false for changes only in blocks switched off: a new one, an edit, a move, a removal (visitors see none of them)", () => {
    const withHidden = release(page([link("a"), text("h", "Alt", { visible: false }), live("l")]));
    expect(hasUnpublished(site(page([link("a"), text("h", "Alt", { visible: false }), live("l"), link("x", { visible: false })]), withHidden))).toBe(false);
    expect(hasUnpublished(site(page([link("a"), text("h", "Neu", { visible: false }), live("l")]), withHidden))).toBe(false);
    expect(hasUnpublished(site(page([text("h", "Alt", { visible: false }), link("a"), live("l")]), withHidden))).toBe(false);
    expect(hasUnpublished(site(page([link("a"), live("l")]), withHidden))).toBe(false);
    // A published block switched off and then edited: hidden at once, and the edit waits until it is on again.
    expect(hasUnpublished(site(page([link("a", { visible: false, title: "Neu" }), text("b", "Hallo"), live("l")]), published))).toBe(false);
    // The new block switched on, or the hidden one: something visitors will see.
    expect(hasUnpublished(site(page([link("a"), text("h", "Alt", { visible: false }), live("l"), link("x")]), withHidden))).toBe(true);
    expect(hasUnpublished(site(page([link("a"), text("h", "Alt"), live("l")]), withHidden))).toBe(true);
  });

  it("is true for a block added, removed or moved", () => {
    expect(hasUnpublished(site(page([...blocks, link("c")]), published))).toBe(true);
    expect(hasUnpublished(site(page([link("a"), live("l")]), published))).toBe(true);
    expect(hasUnpublished(site(page([text("b", "Hallo"), link("a"), live("l")]), published))).toBe(true);
  });

  it("is true for a text change, in a block or the profile, and for a live block's title or next date", () => {
    expect(hasUnpublished(site(page([link("a"), text("b", "Hallo!"), live("l")]), published))).toBe(true);
    expect(hasUnpublished(site(page(blocks, { bio: "Neu." }), published))).toBe(true);
    expect(hasUnpublished(site(page([link("a"), text("b", "Hallo"), live("l", { title: "Samstag live" })]), published))).toBe(true);
    expect(hasUnpublished(site(page([link("a"), text("b", "Hallo"), live("l", { startsAt: "2026-12-06T20:00:00+01:00" })]), published))).toBe(true);
  });

  it("is true for an unhide (showing a block the release hides waits for a publish)", () => {
    const hidden = release(page([link("a", { visible: false }), text("b", "Hallo")]));
    expect(hasUnpublished(site(page([link("a", { visible: false }), text("b", "Hallo")]), hidden))).toBe(false);
    expect(hasUnpublished(site(page([link("a"), text("b", "Hallo")]), hidden))).toBe(true);
  });

  it("is true for a theme change", () => {
    expect(hasUnpublished(site(page(blocks), published, { template: "daylight" }))).toBe(true);
  });

  it("answers each working copy for itself against the same release (its memo follows the hides)", () => {
    const hide = page([link("a", { visible: false }), text("b", "Hallo"), live("l")]);
    const hideAndEdit = page([link("a", { visible: false }), text("b", "Hallo, Welt"), live("l")]);
    const hideOther = page([link("a"), text("b", "Hallo", { visible: false }), live("l", { visible: false })]);
    for (let round = 0; round < 2; round += 1) {
      expect(hasUnpublished(site(hide, published))).toBe(false);
      expect(hasUnpublished(site(hideAndEdit, published))).toBe(true);
      expect(hasUnpublished(site(page(blocks), published))).toBe(false);
      expect(hasUnpublished(site(hideOther, published))).toBe(false);
      expect(hasUnpublished(site(hide, published, { template: "daylight" }))).toBe(true);
    }
  });
});

describe("hiddenReleased", () => {
  it("lists only the published ids the working copy switched off, in the release's order", () => {
    const published = release(page([link("a"), link("b"), link("c", { visible: false }), link("d")]));
    const working = page([link("d", { visible: false }), link("a", { visible: false }), link("b"), link("c", { visible: false }), link("new", { visible: false })]);
    expect(hiddenReleased({ page: working, release: published })).toEqual(["a", "d"]);
  });

  it("is empty without a release, and when a hidden block was only removed", () => {
    expect(hiddenReleased({ page: page([link("a", { visible: false })]), release: undefined })).toEqual([]);
    expect(hiddenReleased({ page: page([link("b")]), release: release(page([link("a"), link("b")])) })).toEqual([]);
  });
});

describe("discardDoc", () => {
  const published = release(page([link("a"), live("l", { title: "Freitag live" }), text("b", "Alt")], { bio: "Alter Text." }), { template: "daylight" });

  it("is what visitors see now: the release's content and theme, with the hides, the live status and the live settings kept", () => {
    const current: SiteDoc = {
      profile: { ...profile, bio: "Neuer Text.", visibility: { paused: true }, username: "lio" },
      blocks: [link("new"), live("l", { isLive: true, viewers: 40, title: "Neuer Titel" }), link("a", { visible: false, title: "Geändert" })],
      sizes: { a: "w" },
      theme,
    };
    const doc = discardDoc({ release: published }, current);
    expect(doc.theme).toEqual({ template: "daylight" });
    expect(doc.sizes).toEqual({});
    expect(doc.profile).toMatchObject({ bio: "Alter Text.", visibility: { paused: true }, mediaKit: kit, username: "lio" });
    expect(doc.blocks.map((block) => block.id)).toEqual(["a", "l", "b"]);
    expect(blockOf({ profile: doc.profile, blocks: doc.blocks }, "a")).toMatchObject({ visible: false, title: "Link a" });
    expect(blockOf({ profile: doc.profile, blocks: doc.blocks }, "l")).toMatchObject({ isLive: true, viewers: 40, title: "Freitag live" });
    // Afterwards nothing is left to publish.
    expect(hasUnpublished({ page: { profile: doc.profile, blocks: doc.blocks }, theme: doc.theme, release: published })).toBe(false);
  });

  it("is the current document itself without a release", () => {
    const current: SiteDoc = { profile, blocks: [link("a")], sizes: {}, theme };
    expect(discardDoc({ release: undefined }, current)).toBe(current);
  });

  it("changes nothing once everything is published (sameContent): the sheet's discard then has nothing to do", () => {
    const current: SiteDoc = { profile: published.page.profile, blocks: published.page.blocks, sizes: { a: "w" }, theme: published.theme };
    expect(sameContent(discardDoc({ release: published }, current), current)).toBe(true);
    expect(sameContent(reversed(current), current)).toBe(true);
    const edited: SiteDoc = { ...current, blocks: [...current.blocks, link("new")] };
    expect(sameContent(discardDoc({ release: published }, edited), edited)).toBe(false);
    expect(sameContent({ ...current, theme }, current)).toBe(false);
  });
});

// ADR 0101: the switch for the QR code on computers lives in profile.visibility, a live setting (LIVE_PROFILE_KEYS):
// it applies at once and is never part of what a publish takes.
describe("the desktop QR switch, a live setting", () => {
  const blocks = [link("a"), text("b", "Hallo")];
  const off = page(blocks, { visibility: { search: false, desktopQr: false } });
  const on = page(blocks, { visibility: { search: false } });

  it("is part of the live settings and never of a release (releaseCopy drops the whole visibility)", () => {
    expect(LIVE_PROFILE_KEYS).toContain("visibility");
    const copy = releaseCopy(off);
    expect("visibility" in copy.profile).toBe(false);
    expect(JSON.stringify(copy)).not.toContain("desktopQr");
    expect(off.profile.visibility).toEqual({ search: false, desktopQr: false });
  });

  it("reaches visitors at once: shownPage takes the working copy's switch, whatever the release was taken with", () => {
    expect(shownPage(off, release(on)).profile.visibility).toEqual({ search: false, desktopQr: false });
    // Switched on again (storedVisibility then drops the key): the code shows at once, even over an old release that had it off.
    expect(shownPage(on, { page: off }).profile.visibility).toEqual({ search: false });
    const { visibility: _visibility, ...bare } = profile;
    expect("visibility" in shownPage({ profile: bare, blocks }, { page: off }).profile).toBe(false);
  });

  it("never shows as an unpublished change, off or on again, while content next to it still does", () => {
    expect(hasUnpublished(site(on, release(on)))).toBe(false);
    expect(hasUnpublished(site(off, release(on)))).toBe(false);
    expect(hasUnpublished(site(on, release(off)))).toBe(false);
    expect(releaseKey(off, theme)).toBe(releaseKey(on, theme));
    const edited = page([link("a"), text("b", "Hallo, Welt")], { visibility: { search: false, desktopQr: false } });
    expect(hasUnpublished(site(edited, release(on)))).toBe(true);
  });

  it("stays as the working copy has it when unpublished changes are discarded", () => {
    const current: SiteDoc = { profile: { ...off.profile, bio: "Neu." }, blocks: [link("new")], sizes: {}, theme };
    const doc = discardDoc({ release: release(on) }, current);
    expect(doc.profile).toMatchObject({ bio: profile.bio, visibility: { search: false, desktopQr: false } });
    expect(doc.blocks.map((block) => block.id)).toEqual(["a", "b"]);
  });
});

describe("Arabic pages", () => {
  const arabic = (blocks: Block[], patch: Partial<Profile> = {}) => page(blocks, { locale: "ar", displayName: "ليو فانس", bio: "منسّق موسيقى ومنتج من برلين.", ...patch });
  const blocks = [link("a", { title: "احجز موعدًا" }), text("b", "أهلًا بكم في صفحتي"), live("l", { title: "بث مباشر يوم الجمعة" })];
  const published = release(arabic(blocks));

  it("keeps the published Arabic text for visitors while the working copy changes it", () => {
    const working = arabic([link("a", { title: "احجز الآن" }), text("b", "أهلًا بكم في صفحتي"), live("l", { title: "بث مباشر يوم الجمعة" })]);
    expect(blockOf(shownPage(working, published), "a")?.title).toBe("احجز موعدًا");
    expect(hasUnpublished(site(working, published))).toBe(true);
  });

  it("counts a change of one vowel mark as a change, and the same text in another key order as none", () => {
    expect(hasUnpublished(site(arabic([link("a", { title: "احجز موعدا" }), ...blocks.slice(1)]), published))).toBe(true);
    expect(hasUnpublished(site(reversed(arabic(blocks)), published))).toBe(false);
    expect(hasUnpublished(site(arabic(blocks, { bio: "منسق موسيقى ومنتج من برلين." }), published))).toBe(true);
  });

  it("applies hides and live status to Arabic blocks as to any other, and a discard brings the Arabic text back exactly", () => {
    const working = arabic([link("a", { title: "احجز الآن", visible: false }), text("b", "نص جديد"), live("l", { isLive: true, title: "عنوان جديد" })]);
    const shown = shownPage(working, published);
    expect(blockOf(shown, "a")).toMatchObject({ title: "احجز موعدًا", visible: false });
    expect(blockOf(shown, "l")).toMatchObject({ title: "بث مباشر يوم الجمعة", isLive: true });
    expect(hiddenReleased({ page: working, release: published })).toEqual(["a"]);
    const doc = discardDoc({ release: published }, { profile: working.profile, blocks: working.blocks, sizes: {}, theme });
    expect(doc.blocks.map((block) => (block as { title?: string; text?: string }).title ?? (block as { text?: string }).text)).toEqual([
      "احجز موعدًا",
      "أهلًا بكم في صفحتي",
      "بث مباشر يوم الجمعة",
    ]);
    expect(doc.profile.bio).toBe("منسّق موسيقى ومنتج من برلين.");
  });
});
