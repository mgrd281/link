import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { eventEnded } from "@linkyo/blocks/events";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeStart } from "../directions/poster/live";
import { journalistDe } from "./journalist";
import { nextBerlinTime, PREVIEWS, previewPage } from "./registry";

import { libraryClip } from "@/features/creator/motion-library";

describe("nextBerlinTime", () => {
  it("is tonight before the hour and tomorrow after it, in winter and in summer", () => {
    // 18 Nov 2026, 10:00 Berlin (UTC+1) → 21:00 Berlin = 20:00 UTC the same day.
    expect(nextBerlinTime(21, new Date("2026-11-18T09:00:00Z"))).toBe("2026-11-18T20:00:00.000Z");
    // 18 Nov 2026, 22:30 Berlin → tomorrow.
    expect(nextBerlinTime(21, new Date("2026-11-18T21:30:00Z"))).toBe("2026-11-19T20:00:00.000Z");
    // 1 Jul 2026, 12:00 Berlin (UTC+2) → 19:00 UTC.
    expect(nextBerlinTime(21, new Date("2026-07-01T10:00:00Z"))).toBe("2026-07-01T19:00:00.000Z");
  });

  it("gives Nizar's YouTube live tonight's time; the TikTok live stays live", () => {
    const found = previewPage("nizar", "de", new Date("2026-11-18T09:00:00Z"));
    const lives = found?.page.blocks.filter((block): block is BlockOf<"live"> => block.type === "live") ?? [];
    expect(lives.map((block) => [block.platform, block.isLive, block.startsAt])).toEqual([
      ["tiktok", true, undefined],
      ["youtube", false, "2026-11-18T20:00:00.000Z"],
    ]);
    expect(previewPage("nizar", "en")).toBeNull();
  });
});

describe("describeStart", () => {
  const start = "2026-11-18T20:00:00.000Z";
  it("says today / tomorrow and how long until it starts", () => {
    const today = describeStart(start, new Date("2026-11-18T17:00:00Z").getTime(), "en");
    expect(today.state).toBe("upcoming");
    expect(today.label).toMatch(/^Today, /);
    expect(today.relative).toBe("in 3 hr.");
    expect(describeStart(start, new Date("2026-11-17T17:00:00Z").getTime(), "de").label).toMatch(/^Morgen, /);
    expect(describeStart(start, new Date("2026-11-18T20:30:00Z").getTime(), "en").state).toBe("started");
    expect(describeStart(start, new Date("2026-11-19T01:00:00Z").getTime(), "en").state).toBe("past");
  });

  it("shows the creator's time on the server", () => {
    expect(describeStart(start, null, "de").label).toMatch(/21:00$/);
  });
});

describe("renamed addresses", () => {
  it("sends the old Arabic perfume shop address to its new one, which exists", async () => {
    const { PREVIEW_ALIASES } = await import("./registry");
    const { EXAMPLES } = await import("../examples/catalog");
    expect(PREVIEW_ALIASES["rihana-store"]).toBe("oud-boutique");
    expect(EXAMPLES["oud-boutique"]).toBeDefined();
    expect(EXAMPLES["rihana-store"]).toBeUndefined();
  });
});

describe("Sevag's application page", () => {
  it("is valid, German only, labelled as made from his own details, and reserves no address", async () => {
    const { pageSchema } = await import("@linkyo/blocks");
    const { SEVAG_SLUG } = await import("./sevag");
    const found = previewPage(SEVAG_SLUG, "de");
    expect(found).not.toBeNull();
    expect(pageSchema.safeParse(found?.page).success).toBe(true);
    expect(previewPage(SEVAG_SLUG, "en")).toBeNull();
    expect(found?.preview.fromOwner).toBe(true);
    // No e-mail yet: nobody can take the page over, and his address stays free for him.
    expect(found?.preview.invite).toBeUndefined();
    expect(found?.page.profile.hero?.src).toBe("sample:ex-motion-palette-packen");
    // The motion graphic is served from our own origin, like every sample clip (no third party).
    expect(found?.page.profile.motion?.src).toBe("sample:motion-palette-packen");
    // The still and its description are the library clip's own, so they cannot drift apart.
    const clip = libraryClip(found?.page.profile.motion?.src);
    expect(found?.page.profile.hero).toMatchObject({ src: clip?.poster, alt: clip?.alt.de, w: clip?.w, h: clip?.h });
  });
});

describe("show dates (ADR 0097)", () => {
  const LATE = new Date("2027-06-15T09:00:00Z");
  const showDates = (page: Page | undefined) =>
    (page?.blocks ?? []).flatMap((block) => (block.type === "events" ? block.items.map((item) => item.date) : []));
  const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

  it("rolls an example forward by whole weeks at a late `now`, leaving its data as it was", () => {
    const stored = PREVIEWS["rina-vex"]?.pages.en;
    const before = showDates(stored);
    expect(before).toEqual(["2026-12-01", "2026-12-03", "2026-12-05"]);
    const after = showDates(previewPage("rina-vex", "en", LATE)?.page);
    // 1 Dec 2026 + 28 weeks = 15 Jun 2027, the first Tuesday whose day is not over at 09:00 UTC that day.
    expect(after).toEqual(["2027-06-15", "2027-06-17", "2027-06-19"]);
    expect(after.map(weekday)).toEqual(before.map(weekday));
    expect(after.some((date) => eventEnded({ date }, LATE))).toBe(false);
    expect(showDates(stored)).toEqual(before);
    // The journalist and the Laufbahn applicants are examples too: the journalist's appearances roll alike.
    const journalist = showDates(previewPage("journalist", "ar", LATE)?.page);
    expect(journalist.map(weekday)).toEqual(showDates(PREVIEWS.journalist?.pages.ar).map(weekday));
    expect(journalist.some((date) => eventEnded({ date }, LATE))).toBe(false);
    // Before anything ended, the example is the very same object.
    expect(previewPage("rina-vex", "en", new Date("2026-11-30T12:00:00Z"))?.page).toBe(stored);
  });

  it("never moves a real person's dates: Elijah, the hand-made and concept pages are their data", () => {
    const elijah = previewPage("elijahbuchan", "en", LATE)?.page;
    expect(elijah).toBe(PREVIEWS.elijahbuchan?.pages.en);
    expect(JSON.stringify(elijah)).toBe(JSON.stringify(PREVIEWS.elijahbuchan?.pages.en));
    for (const [slug, preview] of Object.entries(PREVIEWS)) {
      if (preview.sample || preview.prepare) continue;
      for (const [locale, page] of Object.entries(preview.pages)) expect(previewPage(slug, locale, LATE)?.page, `${slug}/${locale}`).toBe(page);
    }
  });

  describe("a page the team prepared (scripts/prepare-page.mjs)", () => {
    afterEach(() => {
      vi.doUnmock("./prepared");
      vi.resetModules();
    });

    it("keeps its ended shows: the page is byte-equal to its data", async () => {
      const tour: Block = {
        id: "tour",
        type: "events",
        visible: true,
        highlight: false,
        title: "Tour",
        items: [
          { date: "2026-10-03", city: "Berlin", venue: "Halle am Fluss", url: "https://example.com/tour/1", status: "soldout" },
          { date: "2026-11-14", city: "Hamburg", venue: "Studio Nord", url: "https://example.com/tour/2", status: "onsale", time: "20:00" },
        ],
      };
      const data = { ...journalistDe, profile: { ...journalistDe.profile, username: "prepared-band" }, blocks: [tour] };
      vi.resetModules();
      vi.doMock("./prepared", () => ({
        PREPARED: [{ slug: "prepared-band", name: { de: "Prepared Band" }, username: "prepared-band", theme: { template: "nocturne" }, pages: { de: data }, invite: { emailSha256: ["0".repeat(64)] } }],
      }));
      const registry = await import("./registry");
      const found = registry.previewPage("prepared-band", "de", LATE);
      expect(found?.preview.sample).toBeUndefined();
      const stored = registry.PREVIEWS["prepared-band"]?.pages.de;
      expect(found?.page).toBe(stored);
      // The stored page is the file as the page schema read it (same values, the schema's key order).
      expect(JSON.stringify(found?.page)).toBe(JSON.stringify(stored));
      expect(found?.page).toEqual(data);
      expect(showDates(found?.page)).toEqual(["2026-10-03", "2026-11-14"]);
    });
  });
});
