import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { tokens } from "@linkyo/tokens";
import type { Locator, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import { SAMPLE_EP_URL, SAMPLE_SONG_URL } from "../src/features/app/music-lookup/sample-links";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { expect, realEnabled, test } from "./real";

/**
 * The smart music link in the music block's sheet (ADR 0123), demo build, desktop (1440) and mobile (Pixel 7), with axe.
 * The demo answers from its sample resolver in the browser (features/app/music-lookup/sample.ts): two made-up links by
 * the fictional "Mila Aurel", no request to our route and none to a store.
 *
 * 1. de and ar: a music block made from the sample song's link (its title still the placeholder). The panel says it is
 *    a sample, offers the link in its field, names the stores in the field's description; "Find links" lists five rows:
 *    the pasted Spotify link ("Your link", already in the links, not tickable), Apple Music, Deezer and TIDAL (codes,
 *    ticked) and YouTube Music (by name: "Please check", not ticked). The status line counts four stores; the button
 *    says "Add 3 links"; the fill line names the title and the release date; Anghami is to be pasted by hand. axe in
 *    light and dark with the results open; nothing past the window's edges. Ticking YouTube Music makes it "Add 4
 *    links"; unticked again, 3. Add: the status says so, focus moves to Undo, nothing is stored before Save; Undo puts
 *    the block back in one step and focus goes to the field; Add again and Save: four links (the pasted one first) and
 *    the title and date filled. `MUSIC_SHOTS=<dir>` saves the sheet with its results, per locale and size.
 * 2. de and ar: the field's errors are its description (aria-invalid, aria-describedby): a SoundCloud link, a short
 *    link, an artist link, and a song the demo does not know; Enter searches and never saves the sheet. A pasted
 *    release link searches at once (the sample EP): four rows, TIDAL said as not found. "Add a row for Anghami" adds the
 *    row and goes away. axe on the error state. `MUSIC_SHOTS` saves the error and the EP's results.
 * Every test: nothing leaves the app's origin, and the demo never asks /api/music-links.
 *
 * Run: `pnpm --filter web exec playwright test e2e/music-link-app.spec.ts` on a demo build (no Supabase settings);
 * `MUSIC_SHOTS=<dir>` for the screenshots.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const STORAGE_KEY = "linkyo.demo.v1";
const SHOTS = process.env.MUSIC_SHOTS ?? "";
const ARTIST = "Mila Aurel";
/** The stores the demo reads links from, in MUSIC_STORES order (sample.ts: every store but Anghami). */
const SOURCES = ["Spotify", "Apple Music", "YouTube Music", "Deezer", "TIDAL"];

const consoleColor = { light: tokens.semantic.primary.console.light.toLowerCase(), dark: tokens.semantic.primary.console.dark.toLowerCase() };

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
const lookup = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.musicLookup" });
type LookupKey = Parameters<ReturnType<typeof lookup>["markup"]>[0];
/** A lookup message as it reads on screen, without the isolates around names (`strip` removes them on screen too). */
const said = (locale: Locale, key: LookupKey, values: Record<string, string | number> = {}) => lookup(locale).markup(key, { ...values, bdi: (chunks) => chunks });
/** A list as the browser writes it in `locale` (the panel's own Intl.ListFormat; ICU may differ from Node's). */
const listIn = (page: Page, locale: Locale, names: readonly string[]) =>
  page.evaluate(([language, items]) => new Intl.ListFormat(language, { type: "conjunction" }).format(items), [locale, [...names]] as const);
/** The panel's words as one line, without the isolates around names. */
const panelText = (panel: Locator) => panel.evaluate((root) => root.textContent.replace(/[\u2068\u2069]/g, "").replace(/\s+/g, " "));
/** Names in a translated sentence sit between U+2068 and U+2069 (the panel's `isolated`): compared without them. */
const strip = (text: string) => text.replace(/[⁨⁩]/g, "").replace(/\s+/g, " ").trim();

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

// Every request the page makes, by test: none may leave the app's origin, and the demo never asks our route.
const requests = new WeakMap<Page, URL[]>();
test.beforeEach(({ page }) => {
  const seen: URL[] = [];
  requests.set(page, seen);
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) seen.push(new URL(request.url()));
  });
});
test.afterEach(({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  const seen = requests.get(page) ?? [];
  expect(seen.filter((url) => url.origin !== origin).map((url) => url.href)).toEqual([]);
  expect(seen.filter((url) => url.pathname.startsWith("/api/music-links")).map((url) => url.href)).toEqual([]);
});

async function signedIn(page: Page, locale: Locale) {
  const name = `music-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Pasted links ask our server for a title; these tests need none.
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

interface StoredMusic {
  id: string;
  type: string;
  title: string;
  artist: string;
  kind: string;
  releaseDate?: string;
  links: { platform: string; url: string }[];
}

const storedBlock = (page: Page, id: string) =>
  page.evaluate(
    ([key, wanted]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session?: { accountId: string }; sites?: Record<string, { page: { blocks: StoredMusic[] } }> };
      const blocks = db.session && db.sites ? (db.sites[db.session.accountId]?.page.blocks ?? []) : [];
      return blocks.find((block) => block.id === wanted) ?? null;
    },
    [STORAGE_KEY, id] as const,
  );

/** A music block as a pasted link leaves it: the placeholder title, one link, no picture. */
const musicBlock = (id: string, locale: Locale, link: string) => ({
  id,
  type: "music",
  visible: true,
  highlight: false,
  title: MESSAGES[locale].dashboard.types.music,
  artist: ARTIST,
  kind: "single",
  cover: { src: "none:", alt: "" },
  links: [{ platform: link.includes("deezer") ? "deezer" : "spotify", url: link }],
});

/** The music sheet of a block, opened by its address (`?edit=`, ADR 0087), and its lookup panel (lazy). */
async function editSheet(page: Page, locale: Locale, id: string) {
  await page.goto(`/${locale}/app/editor?edit=${id}`);
  const form = page.getByRole("dialog", { name: fill(MESSAGES[locale].app.edit.editTitle, { type: MESSAGES[locale].dashboard.types.music }) });
  await expect(form).toBeVisible();
  const panel = form.locator("[data-music-lookup]");
  await expect(panel).toBeVisible();
  return { form, panel };
}

const fieldOf = (panel: Locator, locale: Locale) => panel.getByRole("textbox", { name: MESSAGES[locale].app.musicLookup.field, exact: true });
const rowOf = (panel: Locator, name: string) => panel.getByRole("listitem").filter({ hasText: name });
const boxOf = (row: Locator) => row.getByRole("checkbox");
const addButton = (panel: Locator, locale: Locale, count: number) => panel.getByRole("button", { name: lookup(locale)("add", { count }), exact: true });

/** The text the field's aria-describedby points at. */
const describedBy = (field: Locator) =>
  field.evaluate((input) =>
    (input.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" "),
  );

async function expectError(field: Locator, text: string) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect.poll(async () => strip(await describedBy(field))).toContain(strip(text));
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id} (${violation.impact ?? ""}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

/** axe in light and in dark, the dashboard's grey switched over in place (ADR 0062). */
async function axeBoth(page: Page, label: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await expect
      .poll(() => page.locator("html").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim().toLowerCase()), `${label} ${scheme}`)
      .toBe(consoleColor[scheme]);
    expect(await axe(page), `${label} ${scheme}`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  // Back in light before anything else looks: a screenshot right after the switch caught colours half way.
  await expect
    .poll(() => page.locator("html").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim().toLowerCase()), `${label} light again`)
    .toBe(consoleColor.light);
}

/** Nothing in the sheet reaches past the window's edges, and the page scrolls nowhere sideways (WCAG 1.4.10). */
async function noSidewaysScroll(dialog: Locator, label: string) {
  const found = await dialog.evaluate((sheet) => {
    const width = window.innerWidth;
    const outside = [...sheet.querySelectorAll("*")]
      .filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !element.closest("[aria-hidden=true]"))
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && (box.left < -1 || box.right > width + 1))
      .map(({ element, box }) => `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}": ${String(Math.round(box.left))}..${String(Math.round(box.right))}`);
    return { page: document.documentElement.scrollWidth, width, outside };
  });
  expect(found.outside, `${label}: past the window's edges`).toEqual([]);
  expect(found.page, `${label}: page`).toBeLessThanOrEqual(found.width);
}

/**
 * On a phone every checkbox row and button of the panel takes a touch of at least 44 CSS px in height: its own box, or
 * the hit area its `::before` adds below the desk pointer (the buttons of @linkyo/ui).
 */
async function touchTargets(panel: Locator, label: string) {
  const small = await panel.evaluate((root) =>
    [...root.querySelectorAll("button, label:has(input[type=checkbox])")]
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const box = element.getBoundingClientRect();
        const before = getComputedStyle(element, "::before");
        const extends_ = before.content !== "none" && before.display !== "none" && before.position === "absolute";
        const grow = (value: string) => (extends_ ? Math.max(0, -Number.parseFloat(value) || 0) : 0);
        return { text: element.textContent.trim().slice(0, 30), height: box.height + grow(before.top) + grow(before.bottom) };
      })
      .filter(({ height }) => height < 44 - 0.5)
      .map(({ text, height }) => `${text}: ${String(Math.round(height))}px`),
  );
  expect(small, `${label}: under 44 px`).toEqual([]);
}

async function shot(page: Page, name: string, locale: Locale, isMobile: boolean, show?: Locator) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // The part the picture is about (the results on a phone sit below the field), scrolled into the sheet's view.
  await show?.scrollIntoViewIfNeeded();
  // Colour transitions (a field's frame, a button's fill) settle before the picture is taken.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  await page.screenshot({ path: path.join(SHOTS, `${name}-${locale}-${isMobile ? "phone" : "desktop"}.png`) });
}

/** A paste of `text` into the field, as the browser fires it (the panel reads the clipboard's text). */
const paste = (field: Locator, text: string) =>
  field.evaluate((input, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    input.focus();
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

test.describe("the smart music link in the music sheet (demo)", () => {
  test.skip(realEnabled, "Demo build only (no Supabase settings).");

  for (const locale of ["de", "ar"] as const) {
    test(`1. ${locale}: the sample song: results, ticks, Add, Undo and Save in one step each`, async ({ page, isMobile }) => {
      test.setTimeout(120_000);
      const m = MESSAGES[locale];
      const t = lookup(locale);
      await signedIn(page, locale);
      const id = `music-${unique()}`;
      await seed(page, [musicBlock(id, locale, SAMPLE_SONG_URL)]);
      const { form, panel } = await editSheet(page, locale, id);
      if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

      // A sample, said so; the block's own release link is offered, not searched unasked.
      await expect(panel.getByText(m.app.musicLookup.sample, { exact: true })).toBeVisible();
      await expect(panel.getByText(m.app.musicLookup.sampleNote, { exact: true })).toBeVisible();
      // The two sample links, named in the page's language; a Latin word in a name is isolated, never its markup.
      for (const key of ["sampleSong", "sampleEp"] as const) {
        await expect(panel.getByRole("button", { name: `${m.app.musicLookup.trySample}: ${strip(said(locale, key))}`, exact: true })).toBeVisible();
      }
      expect(await panelText(panel)).not.toContain("<bdi>");
      const field = fieldOf(panel, locale);
      await expect(field).toHaveValue(SAMPLE_SONG_URL);
      // An address runs left to right on every page: TextField's `ltr` sets it on the box around the input.
      await expect(field.locator("xpath=..")).toHaveAttribute("dir", "ltr");
      await expect(panel.getByRole("list")).toHaveCount(0);
      expect(strip(await describedBy(field))).toContain(strip(said(locale, "fieldHint", { sources: await listIn(page, locale, SOURCES) })));

      await panel.getByRole("button", { name: m.app.musicLookup.find, exact: true }).click();
      await expect(panel.getByRole("status")).toHaveText(t("resultsCount", { count: 4 }));
      await expect(panel.getByRole("listitem")).toHaveCount(5);

      // The pasted link: "Your link", already there, not tickable.
      const spotify = rowOf(panel, "Spotify");
      await expect(spotify.getByText(m.app.musicLookup.yourLink, { exact: true })).toBeVisible();
      await expect(spotify.getByText(m.app.musicLookup.already, { exact: true })).toBeVisible();
      await expect(boxOf(spotify)).toBeDisabled();
      // Code matches ticked; the name match waits for the creator's check.
      for (const name of ["Apple Music", "Deezer", "TIDAL"]) {
        await expect(boxOf(rowOf(panel, name)), name).toBeChecked();
        await expect(rowOf(panel, name).getByText(m.app.musicLookup.check, { exact: true }), name).toHaveCount(0);
      }
      const youtube = rowOf(panel, "YouTube Music");
      await expect(boxOf(youtube)).not.toBeChecked();
      await expect(youtube.getByText(m.app.musicLookup.check, { exact: true })).toBeVisible();
      // Each address shortened, left to right.
      await expect(rowOf(panel, "Deezer").locator("bdi[dir=ltr]")).toHaveText("deezer.com/track/990000101");
      // The fill line, the Anghami note, the count on the button.
      const fields = await listIn(page, locale, [m.app.musicLookup.fieldNames.title, m.app.musicLookup.fieldNames.releaseDate]);
      await expect(panel.getByText(t("fills", { fields }), { exact: true })).toBeVisible();
      await expect(panel.getByText(strip(said(locale, "manual")))).toBeVisible();
      await expect(addButton(panel, locale, 3)).toBeEnabled();

      await axeBoth(page, `${locale} results`);
      await noSidewaysScroll(form, `${locale} results`);
      if (isMobile) await touchTargets(panel, `${locale} results`);
      await shot(page, "music-results", locale, isMobile, panel.getByRole("list").first());

      // Ticking the name match counts it; unticked again, back to three.
      await youtube.locator("label").click();
      await expect(boxOf(youtube)).toBeChecked();
      await expect(addButton(panel, locale, 4)).toBeVisible();
      await youtube.locator("label").click();
      await expect(addButton(panel, locale, 3)).toBeVisible();

      // Add: one change, said, focus on Undo; nothing is stored before Save.
      await addButton(panel, locale, 3).click();
      const undo = panel.getByRole("button", { name: m.app.musicLookup.undo, exact: true });
      await expect(undo).toBeFocused();
      await expect(panel.getByRole("status")).toHaveText(t("added", { count: 3 }));
      expect((await storedBlock(page, id))?.links).toHaveLength(1);
      for (const name of ["Apple Music", "Deezer", "TIDAL"]) await expect(rowOf(panel, name).getByText(m.app.musicLookup.already, { exact: true }), name).toBeVisible();

      // Undo: the block as before, in one step; focus back in the field.
      await undo.click();
      await expect(field).toBeFocused();
      await expect(panel.getByRole("status")).toHaveText(t("undone"));
      await expect(boxOf(rowOf(panel, "Apple Music"))).toBeEnabled();

      // Add again and Save: the pasted link first, then the three code matches; title and date filled.
      await addButton(panel, locale, 3).click();
      await form.getByRole("button", { name: m.app.edit.save, exact: true }).locator("visible=true").first().click();
      await expect(form).toBeHidden();
      await expect.poll(async () => (await storedBlock(page, id))?.links.map((link) => link.platform)).toEqual(["spotify", "applemusic", "deezer", "tidal"]);
      const saved = await storedBlock(page, id);
      expect(saved?.links.map((link) => link.platform)).toEqual(["spotify", "applemusic", "deezer", "tidal"]);
      expect(saved?.links[0]?.url).toBe(SAMPLE_SONG_URL);
      expect(saved?.title).toBe("Nachtstrom");
      expect(saved?.artist).toBe(ARTIST);
      expect(saved?.kind).toBe("single");
      expect(saved?.releaseDate).toBe("2026-03-06");
    });

    test(`2. ${locale}: errors as the field's description, Enter never saves, a pasted link searches at once, Anghami by hand`, async ({ page, isMobile }) => {
      test.setTimeout(120_000);
      const m = MESSAGES[locale];
      const t = lookup(locale);
      await signedIn(page, locale);
      const id = `music-${unique()}`;
      await seed(page, [musicBlock(id, locale, SAMPLE_SONG_URL)]);
      const { form, panel } = await editSheet(page, locale, id);
      const field = fieldOf(panel, locale);
      const sources = await listIn(page, locale, SOURCES);

      const cases: { link: string; text: string }[] = [
        { link: "https://soundcloud.com/mila-aurel/nachtstrom", text: said(locale, "errors.unsupportedStore", { store: "SoundCloud", sources }) },
        { link: "https://spoti.fi/3xYzAbC", text: said(locale, "errors.shortLink") },
        { link: "https://open.spotify.com/artist/0MilaAurelArtist000001", text: said(locale, "errors.notRelease") },
        { link: "https://open.spotify.com/track/0NachtstromTrack000001", text: said(locale, "errors.notFoundSample") },
      ];
      for (const [index, entry] of cases.entries()) {
        await field.fill(entry.link);
        // Enter searches; the sheet stays open.
        await field.press("Enter");
        await expectError(field, entry.text);
        await expect(form, entry.link).toBeVisible();
        if (index === 0) {
          await axeBoth(page, `${locale} error`);
          await shot(page, "music-error", locale, isMobile);
        }
      }
      expect((await storedBlock(page, id))?.links).toHaveLength(1);

      // A recognised release link pasted into the field replaces it and searches at once.
      await field.fill("");
      await paste(field, SAMPLE_EP_URL);
      await expect(field).toHaveValue(SAMPLE_EP_URL);
      await expect(field).not.toHaveAttribute("aria-invalid", "true");
      await expect(panel.getByRole("listitem")).toHaveCount(4);
      await expect.poll(() => panelText(panel)).toContain(strip(said(locale, "notFound", { stores: "TIDAL" })));
      await expect(boxOf(rowOf(panel, "Apple Music"))).toBeChecked();
      await expect(rowOf(panel, "YouTube Music").getByText(m.app.musicLookup.check, { exact: true })).toBeVisible();
      // The block already has Spotify, so its row is "already there"; the EP's own Deezer link is new for this block.
      await expect(rowOf(panel, "Spotify").getByText(m.app.musicLookup.already, { exact: true })).toBeVisible();
      await expect(addButton(panel, locale, 2)).toBeEnabled();
      await noSidewaysScroll(form, `${locale} EP`);
      await shot(page, "music-ep", locale, isMobile, panel.getByRole("list").first());

      // Anghami is never searched: a row to paste its link into, once.
      const addRow = panel.getByRole("button", { name: strip(said(locale, "addManual")), exact: true });
      await expect(addRow).toBeVisible();
      await addRow.click();
      await expect(addRow).toHaveCount(0);
      await expect(panel.getByText(t.markup("manual", { bdi: (chunks) => chunks }))).toBeVisible();
    });
  }
});
