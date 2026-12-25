import { describe, expect, it } from "vitest";

import { SEARCH_DESCRIPTION_MAX, SEARCH_TITLE_MAX } from "../src/rules";
import { pageSchema, profileSchema, visibilitySchema } from "../src/schema";

const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "mila", displayName: "Mila", bio: "Hi", avatar, locale: "de" as const };

/** D-09: the visibility settings live in the page document, on the profile. */
describe("the page's visibility settings", () => {
  it("are optional: every page saved before keeps its meaning (on, shown to search engines, default texts)", () => {
    const parsed = pageSchema.parse({ profile, blocks: [] });
    expect(parsed.profile.visibility).toBeUndefined();
  });

  it("keep a pause, the search switch, a title and a description", () => {
    const visibility = { paused: true, search: false, title: "Mila – Fotografie in Köln", description: "Hochzeiten, Porträts und Reportagen." };
    expect(profileSchema.parse({ ...profile, visibility }).visibility).toEqual(visibility);
  });

  it("allow a search title of 60 and a description of 160 characters, not more", () => {
    expect(SEARCH_TITLE_MAX).toBe(60);
    expect(SEARCH_DESCRIPTION_MAX).toBe(160);
    expect(visibilitySchema.parse({ title: "t".repeat(60), description: "d".repeat(160) })).toEqual({ title: "t".repeat(60), description: "d".repeat(160) });
    // Too long: that field alone is dropped, the default text shows instead.
    expect(visibilitySchema.parse({ title: "t".repeat(61), description: "d".repeat(161), paused: true })).toEqual({ paused: true });
  });

  it("drop a bad field on its own and never fail the profile, so a page cannot go down over a setting", () => {
    const parsed = profileSchema.safeParse({ ...profile, visibility: { paused: "yes", search: 0, title: 12, description: null } });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.visibility).toEqual({});
    const odd = profileSchema.safeParse({ ...profile, visibility: "paused" });
    expect(odd.success).toBe(true);
    expect(odd.data?.visibility).toBeUndefined();
    expect(odd.data?.displayName).toBe("Mila");
  });
});

/** ADR 0101: the QR code of the page on computers shows unless the creator switched it off. */
describe("the desktop QR switch", () => {
  it("keeps desktopQr: false, alone and next to the other settings", () => {
    expect(profileSchema.parse({ ...profile, visibility: { desktopQr: false } }).visibility).toEqual({ desktopQr: false });
    const all = { paused: true, search: false, title: "Mila", description: "Fotografie.", desktopQr: false };
    expect(profileSchema.parse({ ...profile, visibility: all }).visibility).toEqual(all);
  });

  it("stays absent when it was never set (the code shows), and an explicit true is kept as true", () => {
    const parsed = visibilitySchema.parse({ search: false });
    expect(parsed).toEqual({ search: false });
    expect("desktopQr" in parsed).toBe(false);
    expect(visibilitySchema.parse({ desktopQr: true })).toEqual({ desktopQr: true });
  });

  it.each([
    ["the word no", "no"],
    ["a zero", 0],
    ["null", null],
  ])("drops %s on its own, and the profile still parses", (_name, value) => {
    const parsed = profileSchema.safeParse({ ...profile, visibility: { paused: true, desktopQr: value } });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.visibility).toEqual({ paused: true });
    expect(parsed.data?.visibility?.desktopQr).toBeUndefined();
    expect(JSON.stringify(parsed.data?.visibility)).toBe('{"paused":true}');
    expect(parsed.data?.displayName).toBe("Mila");
  });
});

/** ADR 0121: "Made with Linkyo" shows unless the creator switched it off (and only Pro hides it, decided by the server). */
describe("the credit switch", () => {
  it("keeps credit: false, alone and next to the other settings, so the iPhone app's writes never drop it", () => {
    expect(profileSchema.parse({ ...profile, visibility: { credit: false } }).visibility).toEqual({ credit: false });
    const all = { paused: false, desktopQr: false, credit: false };
    expect(pageSchema.parse({ profile: { ...profile, visibility: all }, blocks: [] }).profile.visibility).toEqual(all);
  });

  it("stays absent when it was never set (the credit shows)", () => {
    const parsed = visibilitySchema.parse({ desktopQr: false });
    expect("credit" in parsed).toBe(false);
  });

  it.each([
    ["the word false", "false"],
    ["a zero", 0],
    ["null", null],
  ])("drops %s on its own, and the profile still parses", (_name, value) => {
    const parsed = profileSchema.safeParse({ ...profile, visibility: { search: false, credit: value } });
    expect(parsed.success).toBe(true);
    expect(JSON.stringify(parsed.data?.visibility)).toBe('{"search":false}');
  });
});
