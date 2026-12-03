import { gzipSync } from "node:zlib";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { createTranslator } from "next-intl";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * Long galleries and date lists (ADR 0096): a gallery holds 50 photos and an events block 100 dates. Demo build,
 * desktop and mobile.
 *
 * 1. The creator page sample with both blocks full (`/<locale>/directions/poster?chrome=0&page=long-lists`) in de, en
 *    and ar: 50 photos, lazy beyond the first two and loaded as the rail comes near; the date list shows ten and folds
 *    the rest into a native `<details>` (Enter opens it, a month tab shows that month whole, Home folds it again,
 *    without JavaScript it opens too); the document's weight; axe in light and dark; the Arabic summary on the right;
 *    the chevron still with reduced motion.
 * 2. The gallery's Edit sheet at 49 photos: two picked, one fits, what is said, the button keeps focus and says why it
 *    does nothing, every row folded, "Beschreibungen ergänzen", `aria-controls` only on an open row, Save; a picker
 *    dismissed without a word leaves "Fotos hinzufügen" working.
 * 3. The events Edit sheet at 100 shows: the counter and the full note, the show to fix opens after a failed save,
 *    focus after a removal and after Add, Sort by date, and 44 px targets on a phone.
 * 4. The Add sheet: 51 photos, a pick with one file that is no picture, 50 photo-like pictures that still fit the
 *    demo's storage, 101 and 20 pasted ticket links. A project's pictures (the Add sheet's "Als Projekt", the project
 *    form's "Bilder hinzufügen", Arbeiten's "Aus Fotos"): decoded three at a time, Save waiting, failures said, and
 *    closing the Add sheet stopping "Als Projekt".
 * 5. axe on the open Edit sheets, folded and unfolded, in en and ar, light and dark.
 * 6. `@measure` (only with MEASURE=1): the live preview's input delay while typing into show 87 (§3.6 of the spec).
 * 7. Edits while a batch runs (a description typed as the list folds), why a picked file failed, focus after a removal
 *    (never onto the next Remove), and folded rows at 320 px.
 *
 * Numbers the ADR records are printed as `[long-lists] …` lines.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const STORAGE_KEY = "linkyo.demo.v1";

const fields = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.fields" });
const addWords = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.add" });
const editWords = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.edit" });
const formWords = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.form" });
const creatorWords = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "creator" });

/** Numbers for the ADR: printed by the reporter and kept with the test's result. */
function record(testInfo: TestInfo, what: string, value: unknown) {
  const line = `${what} (${testInfo.project.name}): ${typeof value === "string" ? value : JSON.stringify(value)}`;
  testInfo.annotations.push({ type: "long-lists", description: line });
  console.warn(`[long-lists] ${line}`);
}

async function expectAccessible(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), label).toEqual([]);
}

// ─── 1. The creator page sample ─────────────────────────────────────────────────────────────────

const SAMPLE = (locale: Locale, query = "") => `/${locale}/directions/poster?chrome=0&page=long-lists${query}`;
const GALLERY_TITLE: Record<Locale, string> = { de: "Fotos von der Tour", en: "Photos from the tour", ar: "صور من الجولة" };

/** The sample's first date as authored (`FIRST_DAY` in features/directions/poster/sample-long-lists.ts): 3 January 2027. */
const SAMPLE_FIRST = { year: 2027, month: 0, day: 3 } as const;

/**
 * The whole months the route rolls the sample by at `now` (ADR 0097): the fewest that bring its first date to a day
 * that has not ended, as `rollShows(…, "month")` does (features/examples/rolling-dates.ts). A day ends 36 h after its UTC
 * midnight (`EVENT_END_HOURS`), so the first open day is the UTC date of now − 12 h. Day 3 never needs clamping.
 */
function sampleMonthsRolled(now = Date.now()): number {
  const open = new Date(now - 12 * 3_600_000).toISOString().slice(0, 10);
  const first = (months: number) => new Date(Date.UTC(SAMPLE_FIRST.year, SAMPLE_FIRST.month + months, SAMPLE_FIRST.day)).toISOString().slice(0, 10);
  let months = 0;
  while (first(months) < open) months += 1;
  return months;
}

/**
 * The month ("YYYY-MM") of each of the sample's 100 dates as the page shows them: every third day from its first date,
 * twice a second show on the day before it (sample-long-lists.ts), every date moved by the same whole months.
 */
const SAMPLE_MONTHS = (() => {
  const rolled = sampleMonthsRolled();
  return Array.from({ length: 100 }, (_, index) => {
    const step = [21, 61].includes(index) ? index - 1 : index;
    const authored = new Date(Date.UTC(SAMPLE_FIRST.year, SAMPLE_FIRST.month, SAMPLE_FIRST.day) + 3 * step * 86_400_000);
    return new Date(Date.UTC(authored.getUTCFullYear(), authored.getUTCMonth() + rolled, 1)).toISOString().slice(0, 7);
  });
})();
/** The sample's distinct months in order: one tab each after "All". */
const SAMPLE_TAB_MONTHS = [...new Set(SAMPLE_MONTHS)];

const galleryRegion = (page: Page, locale: Locale) => page.getByRole("region", { name: creatorWords(locale)("scroller", { title: GALLERY_TITLE[locale] }), exact: true });
const showsRegion = (page: Page, locale: Locale) => page.getByRole("region", { name: MESSAGES[locale].sampleContent.sectionShows, exact: true });
const showAll = (locale: Locale) => creatorWords(locale)("events.showAll", { count: 100 });

test.describe("the sample page with a full gallery and a full date list", () => {
  for (const locale of ["de", "en", "ar"] as const) {
    test(`${locale}: 50 photos, lazy, loaded as the rail comes near`, async ({ page }, testInfo) => {
      await page.goto(SAMPLE(locale));
      const gallery = galleryRegion(page, locale);
      const pictures = gallery.locator("img");
      await expect(gallery.getByRole("listitem")).toHaveCount(50);
      await expect(pictures).toHaveCount(50);
      // Items 3–50 wait for the visitor (none of them is fetched first).
      const loading = await pictures.evaluateAll((images) => images.map((image) => [image.getAttribute("loading"), image.getAttribute("fetchpriority")]));
      expect(loading.slice(2).every(([lazy]) => lazy === "lazy")).toBe(true);
      expect(loading.some(([, priority]) => priority === "high")).toBe(false);
      // Measured on the pictures, not the network: the sample repeats about 14 files, which a browser fetches once.
      const withSource = () => pictures.evaluateAll((images) => images.filter((image) => (image as HTMLImageElement).currentSrc !== "").length);
      await gallery.scrollIntoViewIfNeeded();
      await expect.poll(withSource).toBeGreaterThan(0);
      // The load state was reached long before: wait instead until the count has held for a second.
      let started = await withSource();
      for (let held = 0; held < 4; ) {
        await page.waitForTimeout(250);
        const next = await withSource();
        held = next === started ? held + 1 : 0;
        started = next;
      }
      record(testInfo, `${locale} sample: pictures with a source after the gallery scrolled into view`, `${String(started)} of 50`);
      expect(started).toBeLessThan(50);
      // Along the rail to its inline end (scrollLeft runs negative in Arabic): every picture comes.
      const sign = locale === "ar" ? -1 : 1;
      const steps = await gallery.evaluate((rail) => Math.ceil(rail.scrollWidth / rail.clientWidth));
      for (let step = 1; step <= steps; step += 1) {
        await gallery.evaluate((rail, left) => rail.scrollTo({ left, behavior: "instant" }), sign * step * (await gallery.evaluate((rail) => rail.clientWidth)));
        await page.waitForTimeout(60);
      }
      await expect
        .poll(() => pictures.evaluateAll((images) => images.filter((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0).length), { timeout: 30_000 })
        .toBe(50);
    });

    test(`${locale}: ten dates, the rest behind "Show all 100 dates"`, async ({ page, isMobile }) => {
      await page.goto(SAMPLE(locale));
      const shows = showsRegion(page, locale);
      const panel = shows.getByRole("tabpanel");
      const tabs = shows.getByRole("tab");
      await expect(tabs).toHaveCount(11);
      await expect(panel.getByRole("list").first().getByRole("listitem")).toHaveCount(10);
      await expect(panel.getByRole("listitem")).toHaveCount(10);
      const summary = panel.locator("summary");
      await expect(summary).toBeVisible();
      await expect(summary).toHaveText(showAll(locale));
      // A summary keeps its own role: no role attribute (the page statistics never count it as a tap).
      await expect(summary).not.toHaveAttribute("role");
      if (isMobile) {
        const box = await summary.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(panel.getByRole("listitem")).toHaveCount(100);
      // A month shows every date of that month and no fold: three steps along the tabs is the sample's third month.
      await tabs.first().focus();
      for (let step = 0; step < 3; step += 1) await page.keyboard.press(locale === "ar" ? "ArrowLeft" : "ArrowRight");
      await expect(tabs.nth(3)).toHaveAttribute("aria-selected", "true");
      await expect(panel.getByRole("listitem")).toHaveCount(SAMPLE_MONTHS.filter((month) => month === SAMPLE_TAB_MONTHS[2]).length);
      await expect(panel.locator("summary")).toHaveCount(0);
      // Home: All again, folded again.
      await page.keyboard.press("Home");
      await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
      await expect(panel.getByRole("listitem")).toHaveCount(10);
      await expect(panel.locator("details")).not.toHaveAttribute("open");
      await expect(panel.locator("summary")).toHaveText(showAll(locale));
    });

    test(`${locale}: what the long lists add to the document`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "The same document for both projects: measured once.");
      const weigh = async (url: string) => {
        const response = await page.request.get(url);
        expect(response.status()).toBe(200);
        const html = await response.text();
        // The React Server Components payload inside the HTML: every self.__next_f.push(…) script.
        const flight = [...html.matchAll(/<script>(self\.__next_f\.push\([\s\S]*?\))<\/script>/g)].map((match) => match[1] ?? "").join("");
        const bytes = (text: string) => ({ raw: Buffer.byteLength(text), gzip: gzipSync(text).length });
        return { html: bytes(html), flight: bytes(flight) };
      };
      const full = await weigh(SAMPLE(locale));
      // The same sample with its usual six dates and no gallery: what the page weighed before.
      const plain = await weigh(`/${locale}/directions/poster?chrome=0`);
      const added = { raw: full.html.raw - plain.html.raw, gzip: full.html.gzip - plain.html.gzip };
      record(testInfo, `${locale} sample document`, { full, plain, added });
      expect(full.flight.raw).toBeGreaterThan(0);
      // The spec's 150 KB for the whole sample cannot hold: the Poster sample alone is 117–134 KB gzip (ADR 0096,
      // "Weight"). What this feature controls is what 100 dates and 50 photos add (about 26 KB); a real page with only
      // these two blocks is held to 150 KB in public-page-app.spec.ts (@real).
      expect(added.gzip).toBeLessThanOrEqual(45_000);
    });
  }

  test("without JavaScript the summary opens all 100 dates", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto(SAMPLE("de"));
      const panel = showsRegion(page, "de").getByRole("tabpanel");
      await expect(panel.getByRole("listitem")).toHaveCount(10);
      await panel.locator("summary").click();
      await expect(panel.getByRole("listitem")).toHaveCount(100);
    } finally {
      await context.close();
    }
  });

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: no axe violation, light and dark`, async ({ page }) => {
      test.setTimeout(120_000);
      for (const mode of ["light", "dark"] as const) {
        await page.goto(SAMPLE(locale, mode === "dark" ? "&mode=dark" : ""));
        await page.waitForLoadState("load");
        await expectAccessible(page, `${locale} ${mode}, folded`);
        await showsRegion(page, locale).getByRole("tabpanel").locator("summary").click();
        await expectAccessible(page, `${locale} ${mode}, all dates`);
      }
    });
  }

  test("ar: the page runs right to left and the summary starts on the right", async ({ page }) => {
    await page.goto(SAMPLE("ar"));
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const panel = showsRegion(page, "ar").getByRole("tabpanel");
    const sides = await panel.evaluate((element) => {
      const summary = element.querySelector("summary");
      if (!summary) throw new Error("no summary");
      const box = element.getBoundingClientRect();
      const words = summary.getBoundingClientRect();
      return { start: box.right - words.right, end: words.left - box.left };
    });
    // Flush with the panel's start (its right edge), far from its left one.
    expect(sides.start).toBeLessThanOrEqual(1);
    expect(sides.end).toBeGreaterThan(sides.start);
  });

  test("reduced motion: the chevron does not turn", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(SAMPLE("de"));
    const chevron = showsRegion(page, "de").getByRole("tabpanel").locator("summary svg");
    const transition = await chevron.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.transitionProperty === "none" ? "none" : `${style.transitionProperty} ${style.transitionDuration}`;
    });
    // No transition at all: `motion-reduce:transition-none` (the global rule only shortens the duration).
    expect(transition).toBe("none");
  });
});

// ─── The dashboard (demo account) ──────────────────────────────────────────────────────────────

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: Locale) {
  const name = `lists-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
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

/** The page's blocks in the demo store, replaced by these. */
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
  images?: { src: string; alt: string }[];
  items?: unknown[];
}

/** The blocks of the demo account's page, as stored. */
const storedBlocks = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session?: { accountId: string }; sites?: Record<string, { page: { blocks: StoredBlock[] } }> };
    return db.session && db.sites ? (db.sites[db.session.accountId]?.page.blocks ?? []) : [];
  }, STORAGE_KEY);

/** Tiny pictures for a seeded gallery (1 × 1 GIFs in four greys). */
const TINY = ["R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "R0lGODlhAQABAPAAAICAgP///yH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "R0lGODlhAQABAPAAAMDAwP///yH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="].map(
  (gif) => `data:image/gif;base64,${gif}`,
);
/** The sample's own pictures (the preview draws them as on a creator page). */
const SAMPLE_PICTURES = ["sample:gallery-1", "sample:event-berlin", "sample:event-hamburg", "sample:mix-01", "sample:mix-02", "sample:mix-03", "sample:mix-04", "sample:short-1"];

const galleryBlock = (count: number, pictures: readonly string[] = TINY) => ({
  id: "g-1",
  type: "gallery",
  visible: true,
  highlight: false,
  title: "Tour",
  images: Array.from({ length: count }, (_, index) => ({ src: pictures[index % pictures.length] ?? TINY[0], alt: `Foto ${String(index + 1)}` })),
});

/** A day `days` from the test's own clock (YYYY-MM-DD, UTC): 30 days ahead never ends while the test runs (ADR 0097). */
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** `count` dated shows, three days apart from 30 days ahead (so none ever ends under the test), each named "Termin n". */
const eventsBlock = (count: number, order: (index: number) => number = (index) => index) => ({
  id: "ev-1",
  type: "events",
  visible: true,
  highlight: false,
  items: Array.from({ length: count }, (_, index) => ({
    date: dayFromNow(30 + 3 * order(index)),
    time: "20:00",
    name: `Termin ${String(index + 1)}`,
    city: "Leipzig",
    venue: "Halle am Fluss",
    url: `https://tickets.example.com/tour/${String(index + 1)}`,
    status: "onsale",
  })),
});

/** The Edit sheet of a seeded block, opened by its address (`?edit=`, ADR 0087). */
async function editSheet(page: Page, locale: Locale, id: string, type: "gallery" | "events") {
  await page.goto(`/${locale}/app/editor?edit=${id}`);
  const form = page.getByRole("dialog", { name: editWords(locale)("editTitle", { type: MESSAGES[locale].dashboard.types[type] }) });
  await expect(form).toBeVisible();
  return form;
}

const rowsOf = (form: Locator) => form.locator("ol > li");
const togglesOf = (form: Locator) => rowsOf(form).locator(":scope > div > button[aria-expanded]");
const expanded = (form: Locator) => togglesOf(form).evaluateAll((buttons) => buttons.flatMap((button, index) => (button.getAttribute("aria-expanded") === "true" ? [index] : [])));
const visibleButton = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();
const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");

/**
 * JPEGs drawn in the page: `photo` makes photo-like pictures (gradients and seeded light noise, so they weigh what a
 * phone photo scaled to 1080 px does), otherwise flat colours.
 */
async function jpegs(page: Page, count: number, { width, height, photo = false }: { width: number; height: number; photo?: boolean }) {
  const encoded = await page.evaluate(
    async ({ count, width, height, photo }) => {
      const out: string[] = [];
      let seed = 7;
      const random = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
      };
      for (let index = 0; index < count; index += 1) {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no 2d context");
        const hue = (index * 37) % 360;
        const gradient = context.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, `hsl(${String(hue)} 60% 35%)`);
        gradient.addColorStop(1, `hsl(${String((hue + 80) % 360)} 70% 70%)`);
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
        if (photo) {
          const glow = context.createRadialGradient(width * 0.3, height * 0.4, 10, width * 0.3, height * 0.4, width * 0.8);
          glow.addColorStop(0, "rgb(255 240 200 / 0.6)");
          glow.addColorStop(1, "rgb(0 0 0 / 0)");
          context.fillStyle = glow;
          context.fillRect(0, 0, width, height);
          const pixels = context.getImageData(0, 0, width, height);
          for (let at = 0; at < pixels.data.length; at += 4) {
            const noise = (random() - 0.5) * 18;
            pixels.data[at] = (pixels.data[at] ?? 0) + noise;
            pixels.data[at + 1] = (pixels.data[at + 1] ?? 0) + noise;
            pixels.data[at + 2] = (pixels.data[at + 2] ?? 0) + noise;
          }
          context.putImageData(pixels, 0, 0);
        }
        const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let text = "";
        for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
        out.push(btoa(text));
      }
      return out;
    },
    { count, width, height, photo },
  );
  return encoded.map((base64, index) => ({ name: `foto-${String(index + 1)}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(base64, "base64") }));
}

type Upload = Awaited<ReturnType<typeof jpegs>>[number];

// ─── 2. The gallery's Edit sheet ───────────────────────────────────────────────────────────────

test.describe("the gallery's Edit sheet at 49 photos", () => {
  test("two picked: one fits, the rest is said, the button keeps focus and says why", async ({ page }) => {
    test.setTimeout(120_000);
    const f = fields("de");
    await signedIn(page, "de");
    const files = await jpegs(page, 2, { width: 8, height: 8 });
    await seed(page, [galleryBlock(49)]);
    const form = await editSheet(page, "de", "g-1", "gallery");
    await expect(form.getByText(f("photoCount", { count: 49, max: 50 }))).toBeVisible();
    await expect(form.getByText(MESSAGES.de.app.portfolio.rights)).toBeVisible();
    await expect(togglesOf(form)).toHaveCount(49);
    expect(await expanded(form)).toEqual([]);

    // With the keyboard: focus "Fotos hinzufügen", Enter, two files.
    const add = form.getByRole("button", { name: f("addPhotos"), exact: true });
    await add.focus();
    await expect(add).toBeFocused();
    const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
    await add.press("Enter");
    await (await chooser).setFiles(files);
    await expect(form.getByText(f("photoCount", { count: 50, max: 50 }))).toBeVisible();
    await expect(form.getByRole("status").filter({ hasText: /\S/ })).toHaveText("1 Foto hinzugefügt");
    await expect(form.getByRole("alert")).toHaveText("1 Foto passte nicht mehr in die Galerie (höchstens 50).");
    await expect(add).toHaveAttribute("aria-disabled", "true");
    await expect(add).toBeFocused();
    await expect(add).toHaveAccessibleDescription(f("photosFull"));
    // The batch opened no row.
    await expect(togglesOf(form)).toHaveCount(50);
    expect(await expanded(form)).toEqual([]);

    // The photo without a description: "Beschreibungen ergänzen" opens Foto 50 at its description.
    await expect(form.locator("[data-alt-missing]")).toHaveText("Einem Foto fehlt noch die Beschreibung: Screenreader überspringen es.");
    await form.getByRole("button", { name: f("describePhotos"), exact: true }).click();
    const last = rowsOf(form).nth(49);
    await expect(last.locator(":scope > div > button[aria-expanded]")).toHaveAttribute("aria-expanded", "true");
    await expect(last.locator(":scope > div > button[aria-expanded]")).toContainText(f("photoN", { n: 50 }));
    await expect(last.getByRole("textbox", { name: MESSAGES.de.app.form.alt })).toBeFocused();

    // Foto 37 open: its fields are there and its toggle names them; a closed toggle names nothing.
    const toggle = rowsOf(form).nth(36).locator(":scope > div > button[aria-expanded]");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const controls = await toggle.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    await expect(form.locator(`[id="${controls ?? ""}"]`).getByRole("textbox", { name: MESSAGES.de.app.form.alt })).toHaveValue("Foto 37");
    for (const index of [0, 10, 48]) await expect(rowsOf(form).nth(index).locator(":scope > div > button[aria-expanded]")).not.toHaveAttribute("aria-controls");

    await visibleButton(form, MESSAGES.de.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.id === "g-1")?.images?.length).toBe(50);
  });

  test("a picker dismissed without a word leaves Fotos hinzufügen working", async ({ page }) => {
    const f = fields("de");
    await signedIn(page, "de");
    const files = await jpegs(page, 1, { width: 8, height: 8 });
    await seed(page, [galleryBlock(3)]);
    const form = await editSheet(page, "de", "g-1", "gallery");
    const add = form.getByRole("button", { name: f("addPhotos"), exact: true });
    await ignoredPick(page, add);
    const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
    await add.click();
    await (await chooser).setFiles(files);
    await expect(form.getByText(f("photoCount", { count: 4, max: 50 }))).toBeVisible();
  });
});

/**
 * A pick that never answers: the file chooser opens and gets neither files nor a `cancel` event, as when a browser
 * without that event (Safari before 16.4) has its picker dismissed. Playwright takes the chooser, so nothing fires.
 */
async function ignoredPick(page: Page, button: Locator) {
  const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
  await button.click();
  await chooser;
}

// ─── 3. The events Edit sheet ──────────────────────────────────────────────────────────────────

test.describe("the events Edit sheet with long lists", () => {
  test("100 shows: full, the show to fix opens, focus after a removal and after Add", async ({ page }) => {
    test.setTimeout(120_000);
    const f = fields("de");
    const date = (row: Locator) => row.getByLabel(f("date"), { exact: true });
    await signedIn(page, "de");
    await seed(page, [eventsBlock(100)]);
    const form = await editSheet(page, "de", "ev-1", "events");
    await expect(form.getByText(f("showCount", { count: 100, max: 100 }))).toBeVisible();
    await expect(form.getByRole("button", { name: f("addShow") })).toHaveCount(0);
    await expect(form.getByText(f("showsFull"))).toBeVisible();
    await expect(togglesOf(form)).toHaveCount(100);
    expect(await expanded(form)).toEqual([]);

    // Show 87 without a date, then show 5 open (87 folds), then Save.
    await togglesOf(form).nth(86).click();
    await date(rowsOf(form).nth(86)).fill("");
    await togglesOf(form).nth(4).click();
    expect(await expanded(form)).toEqual([4]);
    await visibleButton(form, MESSAGES.de.app.edit.save).click();
    await expect(form).toBeVisible();
    await expect.poll(() => expanded(form)).toEqual([4, 86]);
    await expect(date(rowsOf(form).nth(86))).toBeFocused();
    await expect(date(rowsOf(form).nth(86))).toHaveAttribute("aria-invalid", "true");

    // Show 50 removed with the keyboard: focus on the toggle that now holds show 51.
    const remove = rowsOf(form).nth(49).getByRole("button", { name: formWords("de")("removeItem", { name: "Termin 50" }), exact: true });
    await remove.focus();
    await page.keyboard.press("Enter");
    await expect(togglesOf(form)).toHaveCount(99);
    await expect(togglesOf(form).nth(49)).toBeFocused();
    await expect(togglesOf(form).nth(49)).toContainText("Termin 51");

    // 99 shows: Add show with the keyboard opens the new show at its date, and the note takes the button's place.
    const addShow = form.getByRole("button", { name: f("addShow"), exact: true });
    await expect(form.getByText(f("showCount", { count: 99, max: 100 }))).toBeVisible();
    await addShow.focus();
    await page.keyboard.press("Enter");
    await expect(togglesOf(form)).toHaveCount(100);
    await expect(togglesOf(form).nth(99)).toHaveAttribute("aria-expanded", "true");
    await expect(date(rowsOf(form).nth(99))).toBeFocused();
    await expect(addShow).toHaveCount(0);
    await expect(form.getByText(f("showsFull"))).toBeVisible();
  });

  test("12 shows out of order: Sort by date keeps the open show open", async ({ page }) => {
    const f = fields("de");
    // Show n takes the date of position order[n] (a fixed shuffle).
    const order = [7, 2, 11, 0, 5, 9, 1, 10, 3, 8, 6, 4];
    await signedIn(page, "de");
    await seed(page, [eventsBlock(12, (index) => order[index] ?? index)]);
    const form = await editSheet(page, "de", "ev-1", "events");
    await togglesOf(form).nth(2).click();
    await expect(togglesOf(form).nth(2)).toContainText("Termin 3");
    await form.getByRole("button", { name: f("sortByDate"), exact: true }).click();
    await expect(form.getByRole("status").filter({ hasText: f("showsSorted") })).toHaveCount(1);
    const names = await togglesOf(form).evaluateAll((buttons) => buttons.map((button) => /Termin \d+/.exec(button.textContent)?.[0] ?? ""));
    const byDate = order.map((position, index) => ({ position, name: `Termin ${String(index + 1)}` })).sort((a, b) => a.position - b.position);
    expect(names).toEqual(byDate.map((show) => show.name));
    // The open show followed: Termin 3 (position 11) is now last, and still the only open row.
    expect(await expanded(form)).toEqual([11]);
    await expect(togglesOf(form).nth(11)).toContainText("Termin 3");
  });
});

// ─── Edits while a batch runs, and focus after a removal (the lane review) ───────────────────────

test.describe("the rows while photos land, and after a removal", () => {
  test("typing a description while a batch folds the list keeps the field, its text and its focus", async ({ page }) => {
    test.setTimeout(120_000);
    const f = fields("de");
    const alt = MESSAGES.de.app.form.alt;
    await countDecodes(page);
    await signedIn(page, "de");
    const files = await jpegs(page, 5, { width: 8, height: 8 });
    await seed(page, [galleryBlock(3)]);
    const form = await editSheet(page, "de", "g-1", "gallery");
    await expect(togglesOf(form)).toHaveCount(0);
    await holdDecodes(page);
    const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
    await form.getByRole("button", { name: f("addPhotos"), exact: true }).click();
    await (await chooser).setFiles(files);
    const field = rowsOf(form).nth(1).getByRole("textbox", { name: alt });
    await field.fill("");
    await field.pressSequentially("Bühne");
    await releaseDecodes(page);
    await expect(form.getByText(f("photoCount", { count: 8, max: 50 }))).toBeVisible();
    // Folded now: Foto 2 stays open with its field, and the creator types on.
    await expect(togglesOf(form)).toHaveCount(8);
    expect(await expanded(form)).toEqual([1]);
    await expect(field).toBeFocused();
    await page.keyboard.type(" links");
    await expect(field).toHaveValue("Bühne links");
    await visibleButton(form, MESSAGES.de.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.id === "g-1")?.images?.map((image) => image.alt)).toEqual([
      "Foto 1",
      "Bühne links",
      "Foto 3",
      "",
      "",
      "",
      "",
      "",
    ]);
  });

  test("a file that is no picture: the alert says why, not to try again", async ({ page }) => {
    const f = fields("de");
    await signedIn(page, "de");
    await seed(page, [galleryBlock(3)]);
    const form = await editSheet(page, "de", "g-1", "gallery");
    const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
    await form.getByRole("button", { name: f("addPhotos"), exact: true }).click();
    await (await chooser).setFiles([{ name: "flyer.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") }]);
    await expect(form.getByRole("alert")).toHaveText(MESSAGES.de.app.form.imageErrors.type);
    await expect(form.getByText(f("photoCount", { count: 3, max: 50 }))).toBeVisible();
  });

  test("the last photo removed: focus goes to Fotos hinzufügen", async ({ page }) => {
    const f = fields("de");
    await signedIn(page, "de");
    await seed(page, [galleryBlock(1)]);
    const form = await editSheet(page, "de", "g-1", "gallery");
    await rowsOf(form).nth(0).getByRole("button", { name: formWords("de")("removeItem", { name: f("photoN", { n: 1 }) }), exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(rowsOf(form)).toHaveCount(0);
    await expect(form.getByRole("button", { name: f("addPhotos"), exact: true })).toBeFocused();
  });

  test("three shows: after a removal focus is on the next show's name, and a second Enter removes nothing", async ({ page }) => {
    await signedIn(page, "de");
    await seed(page, [eventsBlock(3)]);
    const form = await editSheet(page, "de", "ev-1", "events");
    await rowsOf(form).nth(0).getByRole("button", { name: formWords("de")("removeItem", { name: "Termin 1" }), exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(rowsOf(form)).toHaveCount(2);
    const name = rowsOf(form).nth(0).locator("[data-row-name]");
    await expect(name).toBeFocused();
    await expect(name).toContainText("Termin 2");
    await page.keyboard.press("Enter");
    await expect(rowsOf(form)).toHaveCount(2);
  });

  test("at 320 px a folded row keeps its name readable: the buttons go under it", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await signedIn(page, "de");
    await seed(page, [eventsBlock(8)]);
    const form = await editSheet(page, "de", "ev-1", "events");
    await expect(togglesOf(form)).toHaveCount(8);
    const widths = await togglesOf(form).evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
    for (const width of widths) expect(width).toBeGreaterThanOrEqual(200);
    // Nothing on the page scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});

// ─── The 44 px hit test of e2e/dashboard-polish.spec.ts ─────────────────────────────────────────

interface Target {
  tag: string;
  name: string;
  toggle: boolean;
  drawn: [number, number];
  hit: [number, number];
}

/** Every control in `scope` with its drawn size and the run of points around its centre that land on it (a `::before` counts). */
function probeTargets(scopeSelector: string): Target[] {
  const scope = document.querySelector(scopeSelector);
  if (!scope) throw new Error(`no ${scopeSelector}`);
  const interactive = "a[href], button, summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab], [role=switch], [role=radio], [role=checkbox], [role=menuitem], [role=link], label:has(input), [tabindex]:not([tabindex='-1'])";
  const reach = 40;
  const found: Target[] = [];
  const hits = (element: Element, x: number, y: number) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === element || element.contains(hit) || (element.tagName === "LABEL" && hit.closest("label") === element));
  };
  const run = (element: Element, cx: number, cy: number, horizontal: boolean, limit: number): number => {
    const at = (d: number) => (horizontal ? hits(element, cx + d, cy) : hits(element, cx, cy + d));
    if (!at(0)) return 0;
    let low = 0;
    let high = 0;
    while (low > -limit && at(low - 1)) low--;
    while (high < limit && at(high + 1)) high++;
    return high - low + 1;
  };
  for (const element of scope.querySelectorAll(interactive)) {
    if (element.closest("[inert], [aria-hidden=true], [data-sticky-preview], [data-preview-aside]")) continue;
    if (element.matches(":disabled, [aria-disabled=true]")) continue;
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none" || style.pointerEvents === "none") continue;
    if (element.getBoundingClientRect().width <= 2 || element.getBoundingClientRect().height <= 2) continue;
    if (element.tagName === "INPUT" && element.closest("label") && !element.matches("[type=text],[type=email],[type=url],[type=tel],[type=search],[type=password],[type=number]")) continue;
    element.scrollIntoView({ block: "center", inline: "nearest" });
    const box = element.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (cy < 0 || cy > innerHeight || cx < 0 || cx > innerWidth) continue;
    found.push({
      tag: element.tagName.toLowerCase() + (element.getAttribute("role") ? `[${element.getAttribute("role") ?? ""}]` : ""),
      name: (element.getAttribute("aria-label") ?? element.textContent).replace(/\s+/g, " ").trim().slice(0, 40),
      toggle: element.hasAttribute("aria-expanded"),
      drawn: [Math.round(box.width), Math.round(box.height)],
      hit: [run(element, cx, cy, true, Math.ceil(box.width / 2 + reach)), run(element, cx, cy, false, Math.ceil(box.height / 2 + reach))],
    });
  }
  return found;
}

test.describe("folded rows on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test("every toggle and icon button of both sheets is reached at 44 × 44 px", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "A phone's targets: measured in the mobile project.");
    test.setTimeout(120_000);
    await signedIn(page, "de");
    await seed(page, [eventsBlock(100), galleryBlock(49)]);
    for (const [id, type] of [
      ["ev-1", "events"],
      ["g-1", "gallery"],
    ] as const) {
      const form = await editSheet(page, "de", id, type);
      await togglesOf(form).nth(1).click();
      const targets = await page.evaluate(probeTargets, "[role=dialog]");
      const rowControls = targets.filter((target) => target.toggle || (target.tag === "button" && /entfernen|nach (oben|unten)/.test(target.name)));
      expect(rowControls.length, `${type}: toggles and icon buttons measured`).toBeGreaterThan(140);
      const describe = (target: Target) => `${target.tag} "${target.name}" drawn ${target.drawn.join("×")}, reached at ${target.hit.join("×")}`;
      expect(rowControls.filter((target) => target.hit[0] < 44 || target.hit[1] < 44).map(describe), type).toEqual([]);
      // Anything else under 44 px in the open row (the fields' own controls) is noted for the ADR, not judged here.
      const others = targets.filter((target) => !rowControls.includes(target) && (target.hit[0] < 44 || target.hit[1] < 44));
      if (others.length > 0) record(testInfo, `${type} sheet, other controls under 44 px at 390`, others.map(describe));
    }
  });
});

// ─── 4. The Add sheet ──────────────────────────────────────────────────────────────────────────

async function openAdd(page: Page, locale: Locale) {
  await visibleButton(page.locator("body"), MESSAGES[locale].app.nav.add).click();
  const sheet = page.getByRole("dialog", { name: MESSAGES[locale].app.add.title });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** "Fotos hochladen" with these files; several are asked about (gallery or project). */
async function upload(page: Page, sheet: Locator, files: readonly Upload[]) {
  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: MESSAGES.de.app.add.photos, exact: true }).click();
  await (await chooser).setFiles([...files]);
}

const newGalleries = async (page: Page, before: readonly string[]) => (await storedBlocks(page)).filter((block) => !before.includes(block.id));

test.describe("the Add sheet with many photos and ticket links", () => {
  test("51 photos make a gallery of 50 and say so; a file that is no picture is counted, the gallery stays", async ({ page }) => {
    test.setTimeout(120_000);
    const add = addWords("de");
    await signedIn(page, "de");
    const files = await jpegs(page, 51, { width: 8, height: 8 });
    let before = (await storedBlocks(page)).map((block) => block.id);
    let sheet = await openAdd(page, "de");
    await upload(page, sheet, files);
    await sheet.getByRole("button", { name: add("photosAsGallery"), exact: true }).click();
    await expect(sheet).toBeHidden({ timeout: 60_000 });
    await expect(toasts(page).filter({ hasText: "50 von 51 Fotos sind in der Galerie. Eine Galerie fasst 50." })).toHaveCount(1);
    await expect.poll(async () => (await newGalleries(page, before)).map((block) => [block.type, block.images?.length])).toEqual([["gallery", 50]]);

    // Two files, one of them no picture: still a gallery (of one), and the failure is said.
    before = (await storedBlocks(page)).map((block) => block.id);
    sheet = await openAdd(page, "de");
    await upload(page, sheet, [files[0]!, { name: "notiz.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not a picture") }]);
    await sheet.getByRole("button", { name: add("photosAsGallery"), exact: true }).click();
    await expect(sheet).toBeHidden({ timeout: 60_000 });
    await expect(toasts(page).filter({ hasText: "Ein Foto ließ sich nicht hinzufügen. Versuch es noch einmal." })).toHaveCount(1);
    await expect.poll(async () => (await newGalleries(page, before)).map((block) => [block.type, block.images?.length])).toEqual([["gallery", 1]]);
  });

  test("50 photo-like pictures fit the demo's storage and are still there after a reload", async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await signedIn(page, "de");
    const files = await jpegs(page, 50, { width: 1080, height: 1350, photo: true });
    const sizes = files.map((file) => file.buffer.length).sort((a, b) => a - b);
    record(testInfo, "photo-like JPEGs (1080 × 1350, q 0.9)", { smallest: sizes[0], largest: sizes.at(-1), total: sizes.reduce((sum, size) => sum + size, 0) });
    const before = (await storedBlocks(page)).map((block) => block.id);
    const sheet = await openAdd(page, "de");
    await upload(page, sheet, files);
    await sheet.getByRole("button", { name: addWords("de")("photosAsGallery"), exact: true }).click();
    await expect(sheet).toBeHidden({ timeout: 180_000 });
    await expect.poll(async () => (await newGalleries(page, before)).map((block) => [block.type, block.images?.length])).toEqual([["gallery", 50]]);
    await expect(toasts(page).filter({ hasText: MESSAGES.de.app.errors.storageFull })).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#main h1").first()).toBeVisible();
    expect((await newGalleries(page, before)).map((block) => [block.type, block.images?.length])).toEqual([["gallery", 50]]);
    const stored = await page.evaluate((key) => window.localStorage.getItem(key)?.length ?? 0, STORAGE_KEY);
    record(testInfo, "linkyo.demo.v1 length with a gallery of 50 photo-like pictures (characters)", stored);
  });

  test("101 ticket links: 100 shows and the sentence that says so", async ({ page }) => {
    const add = addWords("de");
    await signedIn(page, "de");
    const sheet = await openAdd(page, "de");
    await sheet.getByLabel(add("pasteLabel")).fill(Array.from({ length: 101 }, (_, index) => `https://www.eventim.de/event/x-${String(index + 1)}/`).join(" "));
    await sheet.getByRole("button", { name: add("addButton"), exact: true }).click();
    const form = page.getByRole("dialog", { name: editWords("de")("addTitle", { type: MESSAGES.de.dashboard.types.events }) });
    await expect(form).toBeVisible();
    await expect(rowsOf(form)).toHaveCount(100);
    await expect(form.getByText(add("ticketsCapped", { max: 100 }))).toBeVisible();
  });

  test("20 ticket links: Add is refused, show 1 opens at its date, the others say what they miss", async ({ page }) => {
    const add = addWords("de");
    const f = fields("de");
    await signedIn(page, "de");
    const sheet = await openAdd(page, "de");
    await sheet.getByLabel(add("pasteLabel")).fill(Array.from({ length: 20 }, (_, index) => `https://www.eventim.de/event/x-${String(index + 1)}/`).join(" "));
    await sheet.getByRole("button", { name: add("addButton"), exact: true }).click();
    const form = page.getByRole("dialog", { name: editWords("de")("addTitle", { type: MESSAGES.de.dashboard.types.events }) });
    await expect(togglesOf(form)).toHaveCount(20);
    await visibleButton(form, MESSAGES.de.app.edit.add).click();
    await expect(form).toBeVisible();
    await expect.poll(() => expanded(form)).toEqual([0]);
    await expect(rowsOf(form).first().getByLabel(f("date"), { exact: true })).toBeFocused();
    for (let index = 1; index < 20; index += 1) {
      const toggle = togglesOf(form).nth(index);
      await expect(toggle).toContainText(f("showProblem", { missing: "both" }));
      await expect(toggle).toContainText(`eventim.de/event/x-${String(index + 1)}`);
    }
    // On a 390 px phone the problem line wraps beside the row's buttons; it never ends in "…" (merge gate).
    await page.setViewportSize({ width: 390, height: 844 });
    const problem = f("showProblem", { missing: "both" });
    await expect(togglesOf(form).nth(1)).toContainText(problem);
    const clipped = await togglesOf(form).evaluateAll(
      (buttons, text) =>
        buttons.flatMap((button, index) =>
          [...button.querySelectorAll("span")].some((span) => span.childElementCount === 0 && span.textContent === text && span.scrollWidth > span.clientWidth + 1) ? [index] : [],
        ),
      problem,
    );
    expect(clipped).toEqual([]);
  });
});

// ─── 4b. A project's pictures, three at a time ─────────────────────────────────────────────────

interface Decodes {
  started: number;
  running: number;
  peak: number;
  held: boolean;
  waiting: (() => void)[];
}
type DecodeWindow = Window & { __decodes: Decodes };

/**
 * Counts the pictures decoded (`createImageBitmap`, the first step of preparing one), how many at once, and can hold
 * them: while held, each decode waits until `releaseDecodes`. Set before the first navigation.
 */
async function countDecodes(page: Page) {
  await page.addInitScript(() => {
    const original = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    const state: Decodes = { started: 0, running: 0, peak: 0, held: false, waiting: [] };
    (window as unknown as DecodeWindow).__decodes = state;
    window.createImageBitmap = async (...args: unknown[]) => {
      state.started += 1;
      state.running += 1;
      state.peak = Math.max(state.peak, state.running);
      try {
        if (state.held) await new Promise<void>((resolve) => state.waiting.push(resolve));
        return await original(...args);
      } finally {
        state.running -= 1;
      }
    };
  });
}
const decodes = (page: Page) =>
  page.evaluate(() => {
    const { started, running, peak } = (window as unknown as DecodeWindow).__decodes;
    return { started, running, peak };
  });
const holdDecodes = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as DecodeWindow).__decodes.held = true;
  });
const releaseDecodes = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as DecodeWindow).__decodes;
    state.held = false;
    for (const resolve of state.waiting.splice(0)) resolve();
  });

/** A file that says it is a JPEG and is none: it fails at its decode. */
const NOT_A_PICTURE: Upload = { name: "notiz.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not a picture") };
const projectForm = (page: Page) => page.getByRole("dialog", { name: editWords("de")("addTitle", { type: MESSAGES.de.dashboard.types.project }) });
const pictureCount = (count: number) => createTranslator({ locale: "de", messages: MESSAGES.de, namespace: "app.portfolio" })("pictureCount", { count, max: 6 });

test.describe("a project's pictures, three at a time", () => {
  test("Als Projekt prepares three at a time, and closing the Add sheet stops the batch", async ({ page }) => {
    test.setTimeout(120_000);
    const add = addWords("de");
    await countDecodes(page);
    await signedIn(page, "de");
    const files = await jpegs(page, 9, { width: 8, height: 8 });
    const sheet = await openAdd(page, "de");
    await upload(page, sheet, files);
    await holdDecodes(page);
    const start = (await decodes(page)).started;
    await sheet.getByRole("button", { name: add("photosAsProject"), exact: true }).click();
    // The demo's project takes its cover and six pictures: 7 of the 9 are prepared, three at a time.
    await expect(sheet.getByText(add("photosProgress", { done: 0, total: 7 }))).toBeVisible();
    await expect.poll(async () => (await decodes(page)).running).toBe(3);
    expect((await decodes(page)).started - start).toBe(3);
    await expect(sheet.getByRole("button", { name: add("photosAsGallery"), exact: true })).toHaveAttribute("aria-disabled", "true");

    // The project's form was this sheet: closing it stops the pictures. The three in flight finish, none follows, and
    // no project form opens (ADR 0096, deviations).
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await releaseDecodes(page);
    await expect.poll(async () => (await decodes(page)).running).toBe(0);
    await page.waitForTimeout(1_000);
    expect((await decodes(page)).started - start).toBe(3);
    await expect(projectForm(page)).toHaveCount(0);
  });

  test("the project form adds pictures three at a time while Save waits, and says in Bilder what failed", async ({ page }) => {
    test.setTimeout(120_000);
    const add = addWords("de");
    const f = fields("de");
    await countDecodes(page);
    await signedIn(page, "de");
    const files = await jpegs(page, 6, { width: 8, height: 8 });
    const sheet = await openAdd(page, "de");
    await upload(page, sheet, files.slice(0, 3));
    await sheet.getByRole("button", { name: add("photosAsProject"), exact: true }).click();
    // The cover and two pictures.
    const form = projectForm(page);
    await expect(form).toBeVisible({ timeout: 30_000 });
    await form.locator('[data-group="pictures"]').first().click();
    await expect(form.getByText(pictureCount(2), { exact: true })).toBeVisible();

    // A picker dismissed without a word leaves "Bilder hinzufügen" working.
    const addPictures = form.getByRole("button", { name: MESSAGES.de.app.portfolio.addPictures, exact: true });
    await ignoredPick(page, addPictures);
    await holdDecodes(page);
    const start = (await decodes(page)).started;
    const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
    await addPictures.click();
    await (await chooser).setFiles([files[3]!, NOT_A_PICTURE, files[4]!, files[5]!]);
    await expect(form.getByText(f("photosProgress", { done: 0, total: 4 }))).toBeVisible();
    await expect.poll(async () => (await decodes(page)).running).toBe(3);
    expect((await decodes(page)).started - start).toBe(3);
    const save = visibleButton(form, MESSAGES.de.app.edit.add);
    await expect(save).toHaveAttribute("aria-disabled", "true");

    await releaseDecodes(page);
    await expect(form.getByRole("alert")).toHaveText(f("photosFailed", { count: 1 }));
    await expect(form.getByText(pictureCount(5), { exact: true })).toBeVisible();
    await expect(save).not.toHaveAttribute("aria-disabled");
    expect((await decodes(page)).started - start).toBe(4);
    expect((await decodes(page)).peak).toBeLessThanOrEqual(3);
  });

  test("Arbeiten's Aus Fotos prepares three at a time and says over the project's sheet what failed", async ({ page }) => {
    test.setTimeout(120_000);
    await countDecodes(page);
    await signedIn(page, "de");
    const files = await jpegs(page, 8, { width: 8, height: 8 });
    await page.goto("/de/app/work");
    const fromPhotos = page.getByRole("button", { name: new RegExp(`^${MESSAGES.de.app.work.add.photos}`) }).locator("visible=true").first();
    await expect(fromPhotos).toBeVisible();
    await holdDecodes(page);
    const start = (await decodes(page)).started;
    const chooser = page.waitForEvent("filechooser", { timeout: 15_000 });
    await fromPhotos.click();
    // Nine picked, the second no picture: the demo's project takes its cover and six pictures, so seven are prepared.
    await (await chooser).setFiles([files[0]!, NOT_A_PICTURE, ...files.slice(1, 8)]);
    await expect.poll(async () => (await decodes(page)).running).toBe(3);
    expect((await decodes(page)).started - start).toBe(3);

    await releaseDecodes(page);
    await expect(projectForm(page)).toBeVisible({ timeout: 30_000 });
    await expect(toasts(page).filter({ hasText: fields("de")("photosFailed", { count: 1 }) })).toHaveCount(1);
    await expect(toasts(page).filter({ hasText: MESSAGES.de.app.portfolio.demoPictures })).toHaveCount(1);
    expect((await decodes(page)).started - start).toBe(7);
    expect((await decodes(page)).peak).toBeLessThanOrEqual(3);
  });
});

// ─── 5. axe on the open Edit sheets ────────────────────────────────────────────────────────────

test.describe("the Edit sheets of long lists pass axe", () => {
  for (const locale of ["en", "ar"] as const) {
    test(`${locale}: folded and unfolded, light and dark`, async ({ page }) => {
      test.setTimeout(180_000);
      await signedIn(page, locale);
      await seed(page, [eventsBlock(100), galleryBlock(49)]);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        for (const [id, type] of [
          ["ev-1", "events"],
          ["g-1", "gallery"],
        ] as const) {
          const form = await editSheet(page, locale, id, type);
          await expect(togglesOf(form).first()).toBeVisible();
          await expectAccessible(page, `${locale} ${scheme} ${type}, folded`);
          await togglesOf(form).nth(2).click();
          await expect(togglesOf(form).nth(2)).toHaveAttribute("aria-expanded", "true");
          await expectAccessible(page, `${locale} ${scheme} ${type}, one row open`);
        }
      }
    });
  }
});

// ─── 6. @measure: the live preview's input delay ───────────────────────────────────────────────

interface Timing {
  name: string;
  duration: number;
  interaction: number;
}

const percentile = (sorted: readonly number[], share: number) => sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? 0;

test.describe("the live preview while typing @measure", () => {
  test.skip(process.env.MEASURE !== "1", "Measures only on request (MEASURE=1).");

  test("20 keystrokes into show 87's name with 100 shows and 50 photos on the page @measure", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "The preview stands beside the sheet on a laptop.");
    test.setTimeout(180_000);
    await signedIn(page, "de");
    await seed(page, [eventsBlock(100), galleryBlock(50, SAMPLE_PICTURES)]);
    const form = await editSheet(page, "de", "ev-1", "events");
    await expect(page.locator("[data-preview-aside]")).toBeVisible();
    await togglesOf(form).nth(86).click();
    const name = rowsOf(form).nth(86).getByLabel(fields("de")("showName"));
    await name.fill("");
    await name.click();
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const timings: Timing[] = [];
      (window as unknown as { __timings: Timing[] }).__timings = timings;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as PerformanceEventTiming[]) timings.push({ name: entry.name, duration: entry.duration, interaction: entry.interactionId });
      }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const text = "Abendshow in Leipzig";
    for (const character of text) {
      await page.keyboard.type(character);
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(1500);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await expect(name).toHaveValue(text);
    const timings = await page.evaluate(() => (window as unknown as { __timings: Timing[] }).__timings);
    // One number per keystroke: the longest entry of its interaction (keydown, keyup). A keystroke answered in under
    // 16 ms reports nothing (the smallest threshold Event Timing allows) and counts as 0.
    const byKey = new Map<number, number>();
    for (const timing of timings) if (timing.interaction > 0) byKey.set(timing.interaction, Math.max(byKey.get(timing.interaction) ?? 0, timing.duration));
    const durations = [...byKey.values(), ...Array.from({ length: Math.max(0, text.length - byKey.size) }, () => 0)].sort((a, b) => a - b);
    record(testInfo, `preview input delay (${process.env.MEASURE_LABEL ?? "this build"}), 4× CPU, ms`, {
      p50: percentile(durations, 0.5),
      p75: percentile(durations, 0.75),
      max: durations.at(-1),
      reported: byKey.size,
      keystrokes: text.length,
    });
    expect(byKey.size).toBeGreaterThan(0);
  });
});
