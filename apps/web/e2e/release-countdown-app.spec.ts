import AxeBuilder from "@axe-core/playwright";
import type { Block } from "@linkyo/blocks";
import type { Locator, Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { createRealAccount, expect, realEnabled, seedPage, service, test, uniqueName } from "./real";

/**
 * A release counts down on its music card (ADR 0099). Demo build, desktop and mobile, with axe. The dashboard and its
 * preview run in the browser, so the browser's clock is set to 2 February 2027, 10:00 in Berlin, before the first
 * navigation (it runs on from there; `runFor` jumps it ahead and fires every timer on the way):
 *
 * 1. de at 1440 and 390: a pasted Spotify album, then its sheet. Without a date the date's hint says what a future
 *    date does and there is no pre-save switch; with 5 February the hint says what happens until then and the switch
 *    appears, off. Before Save, the page (the live preview beside the sheet on a laptop, the sheet's own full-screen
 *    preview on a phone, opened and closed with a tap) reads "Erscheint am 5. Feb. · noch 3 Tage" and names its Spotify
 *    button for listening, then, with the switch on, for pre-saving, with "Wo möchtest du vorab speichern?" over the
 *    buttons. The row's badge reads "In 3 Tagen" and describes the row as "Erscheint in 3 Tagen". Then 3 February
 *    (tomorrow), 2 February (today: the switch hides, the button is for listening again), 1 June (the date with its
 *    year) and no date ("Jetzt erhältlich", no badge).
 * 2. No ticking: 25 hours later (past the next midnight in Berlin) the preview still says what it said, and its status
 *    has no animation, with and without reduced motion. Only a new render counts again.
 * 3. ar (mirrored, Latin digits) and en: the preview's words and the badge's.
 * 4. The row at 320 × 700 and 390 × 844 in de and ar, for a release that is highlighted, hidden and upcoming at once
 *    and for one with a date far ahead: the meta line keeps every mark inside it and ends before the row's switch; the
 *    badge's words are never cut.
 * 5. axe on the open sheet (upcoming hint and switch), on the Page screen with the badge and on "View my page", in en
 *    and ar, light and dark.
 * 6. The music sheet's own full-screen preview (a phone at 390 px with taps; a laptop window below the desk width with
 *    the mouse and the keyboard), opened for the first time on a fresh load, while its renderer is still loading: it
 *    lies over the sheet and takes the pointer, its X closes it back to the open sheet, and Escape closes the preview
 *    only (then the tooltip its button shows on focus, then the sheet).
 *
 * `@real` (a build with Supabase, the local stack and CRON_SECRET as a local dummy): a page with three releases (three
 * days ahead, highlighted, with pre-save; tomorrow; three days ago), its dates computed from Berlin's calendar now.
 * Without JavaScript it shows the countdown in the highlighted caption, the pre-save names, "Erscheint morgen" in the
 * first row and nothing in the third; it sets no cookie and loads nothing from another origin. With JavaScript, 25 hours
 * on the browser's clock change none of the words. The daily refresh answers 200 to Vercel Cron's secret, and
 * pages_due_refresh lists the page for a window around Berlin's last midnight. The account has no published copy
 * (drafts × release is held by pgTAP, PLAN §9.3).
 *
 * Screenshots for review (spec §10.3 case 7) are taken on the demo build by hand and listed in ADR 0099.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const STORAGE_KEY = "linkyo.demo.v1";
/** 2 February 2027, 10:00 in Berlin: the browser's clock in every demo test. */
const NOW = new Date("2027-02-02T10:00:00+01:00");
/** An album address the Add sheet knows (it adds a music block at once). */
const SPOTIFY = "https://open.spotify.com/album/0abcdefghijklmnopqrstu";
const TITLE = "Mitternachtsblau";
const ARTIST = "Nela Voss";
const HOUR = 3_600_000;
/** Arabic-Indic digits: the page and the dashboard write Latin digits in Arabic. */
const ARABIC_DIGITS = /[٠-٩]/;
const PHONE = { width: 390, height: 844 } as const;

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
const visibleButton = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();
const rowOf = (page: Page, id: string) => page.locator(`li[data-row="${id}"]`);
const badgeOf = (row: Locator) => row.locator("[data-release-badge]");
/** The badge's visible words (the full sentence is in its `sr-only` span). */
const badgeWords = (row: Locator) => badgeOf(row).locator("span[aria-hidden]");

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: Locale = "de") {
  const name = `rc-${unique()}`;
  // Before the first navigation: every page of the run shares this clock.
  await page.clock.install({ time: NOW });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Pasted links ask our server for a title; these tests need none (and no request leaves the machine).
  await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(page.locator("#main h1").first()).toBeVisible();
}

/** The page's blocks in the demo store, replaced by these (read at the next navigation). */
async function seed(page: Page, blocks: readonly Record<string, unknown>[]) {
  await page.evaluate(
    ([key, next]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] } }> };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      site.page.blocks = [...next];
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, blocks] as const,
  );
}

interface StoredBlock {
  id: string;
  type: string;
  title?: string;
  releaseDate?: string;
  presave?: boolean;
  highlight?: boolean;
}

/** The blocks of the demo account's page, as stored. */
const storedBlocks = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session?: { accountId: string }; sites?: Record<string, { page: { blocks: StoredBlock[] } }> };
    return db.session && db.sites ? (db.sites[db.session.accountId]?.page.blocks ?? []) : [];
  }, STORAGE_KEY);

/** A music block as the demo store keeps it (one Spotify link, no picture). */
const music = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  type: "music",
  visible: true,
  highlight: false,
  title: TITLE,
  artist: ARTIST,
  kind: "single",
  cover: { src: "none:", alt: "" },
  links: [{ platform: "spotify", url: SPOTIFY }],
  ...patch,
});

/** The music sheet of a block, opened by its address (`?edit=`, ADR 0087). */
async function editSheet(page: Page, locale: Locale, id: string) {
  await page.goto(`/${locale}/app/editor?edit=${id}`);
  const form = musicSheet(page, locale);
  await expect(form).toBeVisible();
  return form;
}
const musicSheet = (page: Page, locale: Locale) => page.getByRole("dialog", { name: fill(MESSAGES[locale].app.edit.editTitle, { type: MESSAGES[locale].dashboard.types.music }) });

/**
 * The page as visitors get it, outside a sheet: the live preview beside the list on a laptop; on a phone, "View my
 * page" (the dashboard's own full page, through the same renderer).
 */
async function visitorView(page: Page, isMobile: boolean, locale: Locale): Promise<Locator> {
  if (!isMobile) {
    await page.goto(`/${locale}/app/editor`);
    const aside = page.locator("[data-preview-aside] [role=region]");
    await expect(aside.locator(".poster-scope").first()).toBeVisible();
    return aside;
  }
  await page.goto(`/${locale}/app/preview`);
  const view = page.locator(".poster-scope").first();
  await expect(view).toBeVisible();
  return view;
}

/**
 * The full-screen preview a sheet opens below the desk width ("Vorschau"): the dialog that holds the preview's close
 * button (its title is the preview's label, which manual publishing changes).
 */
const previewDialog = (page: Page, locale: Locale) => page.getByRole("dialog").filter({ has: page.getByRole("button", { name: MESSAGES[locale].app.preview.close, exact: true }) });

/** The highlighted release in a view: the card with the caption above its title. */
const featured = (view: Locator) => view.locator("article").filter({ hasText: TITLE });
/** The Spotify button's name (its visible text is "Spotify"). */
const spotifyName = (card: Locator) => card.locator("a").filter({ hasText: "Spotify" }).first();

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id} (${violation.impact ?? ""}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test.describe("a release's countdown in the dashboard (demo)", () => {
  test.skip(realEnabled, "Demo build only (no Supabase settings).");

  test("1. de: the sheet's hint and switch, the preview's words and button names, the row's badge, from 3 days out to undated", async ({ page, isMobile }) => {
    test.setTimeout(180_000);
    if (isMobile) await page.setViewportSize(PHONE);
    const m = MESSAGES.de;
    const f = m.app.fields;
    await signedIn(page, "de");

    // A pasted album becomes a music block at once.
    await visibleButton(page, m.app.nav.add).click();
    const add = page.getByRole("dialog", { name: m.app.add.title });
    await add.getByLabel(m.app.add.pasteLabel).fill(SPOTIFY);
    await add.getByRole("button", { name: m.app.add.addButton, exact: true }).click();
    await expect.poll(async () => (await storedBlocks(page)).filter((block) => block.type === "music").length).toBe(1);
    const id = (await storedBlocks(page)).find((block) => block.type === "music")?.id ?? "";
    const row = rowOf(page, id);
    const form = musicSheet(page, "de");
    const presave = form.getByRole("switch", { name: f.presave });

    /**
     * The page with the sheet's change, before Save: on a laptop the live preview beside the open sheet; on a phone the
     * sheet's own full-screen preview, opened with a tap and closed with a tap on its X, back to the open sheet.
     */
    async function saved(check: (card: Locator) => Promise<void>) {
      if (isMobile) {
        const preview = previewDialog(page, "de");
        await form.getByRole("button", { name: m.app.preview.show, exact: true }).tap();
        await expect(preview).toBeVisible();
        await expect(preview.locator(".poster-scope").first()).toBeVisible();
        await check(featured(preview));
        await preview.getByRole("button", { name: m.app.preview.close, exact: true }).tap();
        await expect(preview).toBeHidden();
        await expect(form).toBeVisible();
      } else {
        const aside = page.locator("[data-preview-aside] [role=region]");
        await expect(aside.locator(".poster-scope").first()).toBeVisible();
        await check(featured(aside));
      }
      await visibleButton(form, m.app.edit.save).click();
      await expect(form).toBeHidden();
      await expect(row).toBeVisible();
    }
    async function reopen() {
      await row.locator("[data-row-edit]").click();
      await expect(form).toBeVisible();
    }

    await page.goto(`/de/app/editor?edit=${id}`);
    await expect(form).toBeVisible();
    const date = form.getByLabel(f.releaseDate, { exact: true });
    await form.getByLabel(f.releaseTitle, { exact: true }).fill(TITLE);
    await form.getByLabel(f.artist, { exact: true }).fill(ARTIST);
    // Highlighted, so the caption above the title carries the status ("Jetzt erhältlich" without one).
    await form.getByRole("switch", { name: f.highlight }).click();

    // No date: what a future date does, and no switch.
    await expect(date).toHaveValue("");
    await expect(form.getByText(f.releaseDateHint, { exact: true })).toBeVisible();
    await expect(form.getByText(f.releaseDateUpcomingHint, { exact: true })).toHaveCount(0);
    await expect(presave).toHaveCount(0);

    // Three days ahead: what happens until then, and the switch, off; the button is for listening.
    await date.fill("2027-02-05");
    await expect(form.getByText(f.releaseDateUpcomingHint, { exact: true })).toBeVisible();
    await expect(form.getByText(f.releaseDateHint, { exact: true })).toHaveCount(0);
    await expect(presave).toBeVisible();
    await expect(presave).not.toBeChecked();
    await saved(async (card) => {
      await expect(card.locator('time[data-release="soon"][datetime="2027-02-05"]')).toHaveText("Erscheint am 5. Feb. · noch 3 Tage");
      await expect(card.locator("p").first()).toHaveText("Single · Erscheint am 5. Feb. · noch 3 Tage");
      await expect(spotifyName(card)).toHaveAttribute("aria-label", "Auf Spotify anhören");
      await expect(card.getByText(m.creator.release.choosePresave, { exact: true })).toHaveCount(0);
    });
    // The row: compact words beside the hourglass, the whole sentence in its description.
    await expect(badgeOf(row)).toHaveAttribute("data-release-badge", "soon");
    await expect(badgeWords(row)).toHaveText("In 3 Tagen");
    await expect(row.locator("[data-row-edit]")).toHaveAccessibleDescription(/Erscheint in 3 Tagen/);

    // Pre-save on: the same button, named for pre-saving, and a line over the buttons that says so for everyone.
    await reopen();
    await presave.click();
    await expect(presave).toBeChecked();
    await saved(async (card) => {
      await expect(card.locator('time[data-release="soon"]')).toHaveText("Erscheint am 5. Feb. · noch 3 Tage");
      await expect(spotifyName(card)).toHaveAttribute("aria-label", "Auf Spotify vorab speichern");
      await expect(card.getByText(m.creator.release.choosePresave, { exact: true })).toBeVisible();
    });
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.id === id)).toMatchObject({ releaseDate: "2027-02-05", presave: true, highlight: true });
    await expect(badgeWords(row)).toHaveText("In 3 Tagen");

    const steps = [
      { day: "2027-02-03", phase: "tomorrow", text: "Erscheint morgen", upcoming: true, name: "Auf Spotify vorab speichern", badge: "Morgen", said: "Erscheint morgen" },
      { day: "2027-02-02", phase: "today", text: "Ab heute erhältlich", upcoming: false, name: "Auf Spotify anhören", badge: "Heute", said: "Erscheint heute" },
      { day: "2027-06-01", phase: "later", text: "Erscheint am 1. Juni 2027", upcoming: true, name: "Auf Spotify vorab speichern", badge: "1. Juni 2027", said: "Erscheint am 1. Juni 2027" },
    ] as const;
    for (const step of steps) {
      await reopen();
      await date.fill(step.day);
      // From tomorrow on the switch shows (still on); on release day it hides, and the stored switch does nothing.
      await expect(form.getByText(step.upcoming ? f.releaseDateUpcomingHint : f.releaseDateHint, { exact: true })).toBeVisible();
      if (step.upcoming) await expect(presave).toBeChecked();
      else await expect(presave).toHaveCount(0);
      await saved(async (card) => {
        await expect(card.locator(`time[data-release="${step.phase}"][datetime="${step.day}"]`), step.day).toHaveText(step.text);
        await expect(spotifyName(card), step.day).toHaveAttribute("aria-label", step.name);
      });
      await expect(badgeOf(row), step.day).toHaveAttribute("data-release-badge", step.phase);
      await expect(badgeWords(row), step.day).toHaveText(step.badge);
      await expect(row.locator("[data-row-edit]"), step.day).toHaveAccessibleDescription(new RegExp(step.said));
    }

    // No date: "Jetzt erhältlich" as before this feature, and no badge.
    await reopen();
    await date.fill("");
    await expect(form.getByText(f.releaseDateHint, { exact: true })).toBeVisible();
    await expect(presave).toHaveCount(0);
    await saved(async (card) => {
      await expect(card.locator("time")).toHaveCount(0);
      await expect(card.locator("p").first()).toHaveText(`${m.creator.kind.single} · ${m.creator.outNow}`);
      await expect(spotifyName(card)).toHaveAttribute("aria-label", "Auf Spotify anhören");
    });
    await expect(badgeOf(row)).toHaveCount(0);
    // Stored without a date; the switch stays stored and does nothing (the store is written a moment after Save).
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.id === id)?.releaseDate ?? "none").toBe("none");
    expect((await storedBlocks(page)).find((block) => block.id === id)?.presave).toBe(true);
  });

  test("2. no ticking: 25 hours later the words are the same and nothing moves, with and without reduced motion", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    await signedIn(page, "de");
    await seed(page, [music("m-soon", { highlight: true, releaseDate: "2027-02-05" })]);
    // Each round renders the page afresh, then lets a day and an hour go by: the first round counts 3 days, the second
    // (rendered a day later) 2. Only a new render counts again.
    for (const [motion, days] of [
      ["reduce", 3],
      ["no-preference", 2],
    ] as const) {
      await page.emulateMedia({ reducedMotion: motion });
      const view = await visitorView(page, isMobile, "de");
      const status = featured(view).locator('time[data-release="soon"][datetime="2027-02-05"]');
      await expect(status, motion).toHaveText(`Erscheint am 5. Feb. · noch ${String(days)} Tage`);
      const before = await status.textContent();
      await page.clock.runFor(25 * HOUR);
      await expect(status, motion).toHaveText(before ?? "");
      expect(await status.evaluate((element) => element.getAnimations().length), motion).toBe(0);
      expect(await status.evaluate((element) => element.closest("article")?.getAnimations({ subtree: true }).length), motion).toBe(0);
    }
  });

  for (const [locale, words] of [
    ["ar", { status: "الإصدار في 5 فبراير · بعد 3 أيام", badge: "بعد 3 أيام", said: "يصدر بعد 3 أيام" }],
    ["en", { status: "Out on Feb 5 · 3 days to go", badge: "In 3 days", said: "Out in 3 days" }],
  ] as const) {
    test(`3. ${locale}: the preview's words and the badge's`, async ({ page, isMobile }) => {
      await signedIn(page, locale);
      await seed(page, [music("m-soon", { highlight: true, releaseDate: "2027-02-05", presave: true })]);
      await page.goto(`/${locale}/app/editor`);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      const row = rowOf(page, "m-soon");
      await expect(badgeWords(row)).toHaveText(words.badge);
      await expect(row.locator("[data-row-edit]")).toHaveAccessibleDescription(new RegExp(words.said));
      expect(await badgeOf(row).textContent()).not.toMatch(ARABIC_DIGITS);

      const view = await visitorView(page, isMobile, locale);
      const card = featured(view);
      await expect(card.locator('time[data-release="soon"][datetime="2027-02-05"]')).toHaveText(words.status);
      expect(await card.textContent()).not.toMatch(ARABIC_DIGITS);
      await expect(spotifyName(card)).toHaveAttribute("aria-label", fill(MESSAGES[locale].creator.release.presaveOn, { platform: "Spotify" }));
    });
  }

  for (const locale of ["de", "ar"] as const) {
    test(`4. ${locale}: the row at 320 and 390 px keeps its marks inside its meta line, before the switch, the badge's words whole`, async ({ page }) => {
      test.setTimeout(120_000);
      const t = MESSAGES[locale].app.editor;
      await signedIn(page, locale);
      await seed(page, [music("m-soon", { highlight: true, visible: false, releaseDate: "2027-02-05" }), music("m-later", { title: "Nordlicht (Deluxe Edition)", releaseDate: "2027-08-21" })]);
      await page.goto(`/${locale}/app/editor`);
      const soon = rowOf(page, "m-soon");
      const later = rowOf(page, "m-later");
      await expect(soon.getByText(t.hidden, { exact: true })).toBeVisible();
      await expect(soon.getByText(t.featured, { exact: true })).toBeVisible();
      await expect(badgeOf(soon)).toHaveAttribute("data-release-badge", "soon");
      await expect(badgeOf(later)).toHaveAttribute("data-release-badge", "later");
      await expect(badgeWords(later)).toContainText("2027");

      for (const size of [
        { width: 320, height: 700 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(size);
        for (const row of [soon, later]) {
          await row.scrollIntoViewIfNeeded();
          const box = await row.evaluate((li) => {
            const edit = li.querySelector("[data-row-edit]");
            const meta = document.getElementById(edit?.getAttribute("aria-describedby") ?? "");
            const control = li.querySelector("[role=switch]");
            if (!meta || !control) throw new Error("no meta line or switch");
            const line = meta.getBoundingClientRect();
            const knob = control.getBoundingClientRect();
            const rtl = getComputedStyle(li).direction === "rtl";
            // The marks and what is inside them (the screen-reader words take no room of their own).
            const parts = [...meta.children, ...meta.querySelectorAll("[data-release-badge] > *:not(.sr-only)")];
            const outside = parts.flatMap((part) => {
              const r = part.getBoundingClientRect();
              return r.left < line.left - 0.5 || r.right > line.right + 0.5 || r.top < line.top - 0.5 || r.bottom > line.bottom + 0.5 ? [part.textContent] : [];
            });
            const words = li.querySelector("[data-release-badge] span[aria-hidden]");
            const split: string[] = [];
            const text = words?.firstChild;
            if (text?.nodeType === Node.TEXT_NODE) {
              for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(text, word.index);
                range.setEnd(text, word.index + word[0].length);
                if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) split.push(word[0]);
              }
            }
            return {
              overflow: meta.scrollWidth - meta.clientWidth,
              outside,
              // From the meta line's inline end to the switch's inline start (mirrored in Arabic).
              gap: rtl ? line.left - knob.right : knob.left - line.right,
              cut: words ? words.scrollWidth - words.clientWidth : Number.NaN,
              split,
            };
          });
          const where = `${locale} ${String(size.width)} ${await row.getAttribute("data-row")}`;
          expect(box.overflow, `${where}: the meta line overflows`).toBeLessThanOrEqual(1);
          expect(box.outside, `${where}: marks outside the meta line`).toEqual([]);
          expect(box.gap, `${where}: the meta line runs into the switch`).toBeGreaterThanOrEqual(0);
          expect(box.cut, `${where}: the badge's words are cut`).toBeLessThanOrEqual(1);
          if (size.width === 390) expect(box.split, `${where}: a word of the badge is broken`).toEqual([]);
        }
      }
    });
  }

  for (const locale of ["en", "ar"] as const) {
    test(`5. ${locale}: the open sheet, the Page screen with the badge and View my page pass axe, light and dark`, async ({ page }) => {
      test.setTimeout(180_000);
      const f = MESSAGES[locale].app.fields;
      await signedIn(page, locale);
      await seed(page, [music("m-soon", { highlight: true, releaseDate: "2027-02-05", presave: true }), music("m-later", { title: "Nordlicht", releaseDate: "2027-08-21" })]);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        const form = await editSheet(page, locale, "m-soon");
        await expect(form.getByText(f.releaseDateUpcomingHint, { exact: true })).toBeVisible();
        await expect(form.getByRole("switch", { name: f.presave })).toBeChecked();
        expect(await axe(page), `${locale} ${scheme} sheet`).toEqual([]);

        await page.goto(`/${locale}/app/editor`);
        await expect(badgeOf(rowOf(page, "m-soon"))).toBeVisible();
        await expect(badgeOf(rowOf(page, "m-later"))).toBeVisible();
        expect(await axe(page), `${locale} ${scheme} Page`).toEqual([]);

        await page.goto(`/${locale}/app/preview`);
        await expect(page.locator(".poster-scope").first().locator('time[data-release="soon"]')).toBeVisible();
        expect(await axe(page), `${locale} ${scheme} View my page`).toEqual([]);
      }
    });
  }

  test("6. the music sheet's own full-screen preview, opened first on a fresh load, takes the pointer; its X and Escape close it back to the sheet", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    // Below the desk width the sheet carries the button: a phone, or a laptop window narrower than 1200 px.
    await page.setViewportSize(isMobile ? PHONE : { width: 1024, height: 768 });
    const m = MESSAGES.de;
    await signedIn(page, "de");
    await seed(page, [music("m-soon", { highlight: true, releaseDate: "2027-02-05", presave: true })]);
    const preview = previewDialog(page, "de");
    const press = (target: Locator) => (isMobile ? target.tap() : target.click());

    /** A fresh load, so the page's renderer is fetched at this first open: the moment the dialog used to lose its taps. */
    async function open(): Promise<Locator> {
      const form = await editSheet(page, "de", "m-soon");
      await press(form.getByRole("button", { name: m.app.preview.show, exact: true }));
      await expect(preview).toBeVisible();
      const card = featured(preview);
      await expect(card.locator('time[data-release="soon"]')).toHaveText("Erscheint am 5. Feb. · noch 3 Tage");
      await expect(card.getByText(m.creator.release.choosePresave, { exact: true })).toBeVisible();
      return form;
    }

    // Its X: on top (nothing above it takes the pointer) and it closes the preview only.
    let form = await open();
    const close = preview.getByRole("button", { name: m.app.preview.close, exact: true });
    expect(await close.evaluate((button) => getComputedStyle(button).pointerEvents)).toBe("auto");
    expect(
      await close.evaluate((button) => {
        const box = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      }),
    ).toBe(true);
    await press(close);
    await expect(preview).toBeHidden();
    await expect(form).toBeVisible();

    // Escape: the preview only. Focus is back on its button, whose name shows as a tooltip on focus; the next Escape
    // closes that tooltip and nothing else (WCAG 1.4.13), and the one after it the sheet.
    form = await open();
    const show = form.getByRole("button", { name: m.app.preview.show, exact: true });
    const tooltip = page.getByRole("tooltip");
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await expect(form).toBeVisible();
    await expect(show).toBeFocused();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toHaveCount(0);
    await expect(form).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
  });
});

/** Berlin's calendar day `offset` days from `now` (YYYY-MM-DD): the page's own rule for "today". */
function berlinDay(offset = 0, now = Date.now()): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
  return new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

/** The instant Berlin's day `day` began (its midnight is 23:00 or 22:00 UTC the day before). */
function berlinMidnight(day: string): number {
  const clock = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (const hours of [1, 2]) {
    const instant = Date.parse(`${day}T00:00:00Z`) - hours * HOUR;
    if (clock.format(instant) === `${day}, 00:00`) return instant;
  }
  throw new Error(`no midnight found for ${day}`);
}

/** Everything pages_due_refresh lists for the window (it answers 1000 names at a time). */
async function dueUsernames(since: Date, until: Date): Promise<string[]> {
  const names: string[] = [];
  for (let page = 0; page < 50; page += 1) {
    const { data, error } = await service().rpc("pages_due_refresh", { since: since.toISOString(), until: until.toISOString(), after: names.at(-1) ?? "" });
    if (error) throw new Error(`pages_due_refresh: ${error.message}`);
    names.push(...data.map((row) => row.username));
    if (data.length < 1000) break;
  }
  return names;
}

test.describe("a release's countdown on a real page @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

  /** A page with three releases: highlighted three days ahead with pre-save, then tomorrow, then three days ago. */
  async function releasePage(prefix: string) {
    const { username, email } = uniqueName(prefix);
    const links = [
      { platform: "spotify", url: SPOTIFY },
      { platform: "applemusic", url: "https://music.apple.com/de/album/mitternachtsblau/1" },
    ];
    const blocks = [
      music("m-soon", { highlight: true, presave: true, releaseDate: berlinDay(3), links }),
      music("m-tomorrow", { title: "Morgenrot", releaseDate: berlinDay(1) }),
      music("m-out", { title: "Altes Lied", releaseDate: berlinDay(-3) }),
    ] as unknown as Block[];
    await createRealAccount({ email, username, locale: "de", onboarded: true, page: seedPage(username, "de", { displayName: ARTIST }, blocks) });
    return username;
  }

  /** The highlighted release and the short list's two rows (released three days ago: the third release). */
  const shapes = (page: Page) => ({
    card: page.locator("article").filter({ hasText: TITLE }),
    first: page.locator("details").filter({ hasText: "Morgenrot" }),
    third: page.locator("details").filter({ hasText: "Altes Lied" }),
  });

  /** The three words a visitor reads: the highlighted caption and the two rows' summaries. */
  async function words(page: Page) {
    const { card, first, third } = shapes(page);
    return {
      caption: await card.locator("p").first().textContent(),
      first: await first.locator("summary").textContent(),
      third: await third.locator("summary").textContent(),
    };
  }

  test("without JavaScript: the countdown, the pre-save names, tomorrow and released, no cookie and nothing from another origin @real", async ({ browser, baseURL }) => {
    const username = await releasePage("release");
    const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
    const page = await context.newPage();
    const origins = new Set<string>();
    const cookieHeaders: string[] = [];
    page.on("request", (request) => {
      if (/^https?:/.test(request.url())) origins.add(new URL(request.url()).origin);
    });
    page.on("response", async (response) => {
      const header = (await response.allHeaders())["set-cookie"];
      if (header) cookieHeaders.push(`${response.url()}: ${header}`);
    });
    const response = await page.goto(`/${username}`);
    expect(response?.status()).toBe(200);
    await page.waitForLoadState("networkidle");

    // The highlighted release: the countdown in its caption, its buttons named for pre-saving.
    const { card, first, third } = shapes(page);
    await expect(card.locator(`time[data-release="soon"][datetime="${berlinDay(3)}"]`)).toContainText("noch 3 Tage");
    await expect(card.locator("p").first()).toContainText("noch 3 Tage");
    await expect(card.getByRole("link", { name: "Auf Spotify vorab speichern", exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "Auf Apple Music vorab speichern", exact: true })).toBeVisible();
    // The short list: tomorrow's release says so in its summary (visible while closed); the released one says nothing.
    await expect(first.locator(`summary time[data-release="tomorrow"][datetime="${berlinDay(1)}"]`)).toHaveText("Erscheint morgen");
    await expect(first.locator("summary time")).toBeVisible();
    await expect(third).toBeVisible();
    await expect(third.locator("time")).toHaveCount(0);

    expect([...origins]).toEqual([new URL(baseURL ?? "").origin]);
    expect(cookieHeaders).toEqual([]);
    expect(await context.cookies()).toEqual([]);
    await context.close();
  });

  test("with JavaScript: 25 hours on the browser's clock change none of the words @real", async ({ browser, baseURL }) => {
    const username = await releasePage("release-js");
    const context = await browser.newContext(baseURL ? { baseURL } : {});
    const page = await context.newPage();
    await page.clock.install({ time: new Date() });
    const response = await page.goto(`/${username}`);
    expect(response?.status()).toBe(200);
    const { card, third } = shapes(page);
    await expect(card.locator('time[data-release="soon"]')).toContainText("noch 3 Tage");
    const before = await words(page);
    expect(before.first).toContain("Erscheint morgen");
    // Past the next midnight in Berlin: nothing on the page counts by itself.
    await page.clock.runFor(25 * HOUR);
    expect(await words(page)).toEqual(before);
    await expect(card.locator('time[data-release="soon"]')).toContainText("noch 3 Tage");
    await expect(third.locator("time")).toHaveCount(0);
    await context.close();
  });

  test("the daily refresh: Vercel Cron's GET answers 200, and the page is due around Berlin's last midnight @real", async ({ request }) => {
    const secret = process.env.CRON_SECRET ?? "";
    test.skip(secret === "", "Needs CRON_SECRET (a local dummy).");
    const username = await releasePage("release-due");

    const response = await request.get("/api/maintenance/refresh-pages", { headers: { authorization: `Bearer ${secret}` } });
    expect(response.status()).toBe(200);
    const answer = (await response.json()) as { ok: boolean; pages: number };
    expect(answer.ok).toBe(true);
    expect(answer.pages).toBeGreaterThanOrEqual(1);

    // Berlin's last midnight lies in this window at any hour of the day, and the release three days ahead turns there.
    const now = new Date();
    const since = new Date(berlinMidnight(berlinDay(0, now.getTime())) - HOUR);
    expect(await dueUsernames(since, now)).toContain(username);
  });
});
