import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { pageWith, rowOf, START } from "../src/features/admin/prepared/team.fixtures";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { misfits } from "./admin-bookings";
import { axe, heightFor } from "./matrix";
import { comeBack, later, preparedTeam, type PreparedWorld } from "./stub-prepared";
import { fillPlain, stubEnabled } from "./stub-team";

/**
 * How the prepared pages of the team look when something did not go as it should (H3.4), with names as long as people's
 * are: a colleague was faster, a change is not stored, somebody signs out over it, the list is from before, a draft moved
 * to another link, the form did not load, an answer was lost, the 500 pages are full. On a phone in German, English and
 * Arabic and on a laptop in English, light and dark: nothing is cut or leaves the screen, every button is as tall as a
 * thumb needs, and a Latin name keeps its direction in Arabic. What happens in these states is in
 * admin-prepared-app.spec.ts. Opt-in, with the stub build (E2E_STUB=1); `ADMIN_SHOTS=<dir>` also saves the pictures.
 */
const FILES = { de, en, ar } as const;
type Lang = keyof typeof FILES;
const NAME = "Maximiliane-Sophie Freifrau von Hohenstein-Wintersberg";
const MEMBER = "Bartholomäus-Alexander Schwarzenbach-Lindenhofer";
const SLUG = "maximiliane-hohenstein-wintersberg-k7q2x9";
const USERNAME = "maximiliane-hohenstein-winters";
const LONG_WORD = "Donaudampfschifffahrtsgesellschaftskapitänin";

const page_ = (bio: string, username = USERNAME) => {
  const made = pageWith(bio, username);
  return { ...made, profile: { ...made.profile, displayName: NAME } };
};
const ROWS = [
  rowOf(SLUG, { username: USERNAME, name: { de: NAME, en: NAME, ar: NAME }, pages: { de: page_("Keramik"), en: page_("Ceramics"), ar: page_("خزف") }, updatedBy: "bartholomaeus.schwarzenbach-lindenhofer@example.com" }),
  rowOf("donaudampfschifffahrt-9x2k7q", { username: "donaudampfschifffahrt", name: { de: LONG_WORD }, status: "ready" }),
  rowOf("nour-7q2x9k", { username: "nour-alhuda", name: { ar: "نور الهدى عبد الرحمن الشرقاوي" } }),
];

/** The cells the states are looked at in. */
const CELLS = (["light", "dark"] as const).flatMap((scheme) => [
  ...(["de", "en", "ar"] as const).map((lang) => ({ lang, width: 390, scheme })),
  { lang: "en" as const, width: 1366, scheme },
]);
type Cell = (typeof CELLS)[number];

const main = (page: Page) => page.locator("#main");
const problem = (page: Page, which: "conflict" | "failed") => page.locator(`[data-save-problem='${which}']`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).locator("visible=true").first();

/** What a finger cannot hit well: controls of the state lower than 44 px, with the room a control adds around itself. */
const small = (page: Page) =>
  page.evaluate(() => {
    if (!matchMedia("(pointer: coarse)").matches) return [];
    const places = ["[data-save-problem]", "[role=dialog]", "[role=alertdialog]", "[role=menu]", "[data-editor-header]", "li[data-state=open]"];
    const controls = document.querySelectorAll(places.map((place) => `${place} :is(button, a, [role^=menuitem])`).join(", "));
    return [...controls].flatMap((control) => {
      const box = control.getBoundingClientRect();
      const height = Math.max(box.height, Number.parseFloat(getComputedStyle(control, "::before").height) || 0);
      if (!control.checkVisibility() || box.width <= 1 || height >= 43.5) return [];
      return [`"${(control.getAttribute("aria-label") ?? control.textContent).trim().slice(0, 40)}" is ${String(Math.round(height))} px tall`];
    });
  });

/** Arabic: Latin names, addresses and links in a line from right to left without a direction of their own. */
const loose = (page: Page) =>
  page.evaluate(() => {
    if (document.documentElement.dir !== "rtl") return [];
    const found: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const own = node.parentElement;
      const text = (node.textContent ?? "").replace(/[\u2066-\u2068][^\u2069]*\u2069/g, "").trim();
      if (!own?.checkVisibility() || own.closest("script, style, svg, [data-preview-aside]") || !/[A-Za-z]{2,}.*[-@.\s]/.test(text)) continue;
      if (!own.closest("bdi, [dir=ltr], [dir=auto], input, textarea")) found.push(text.slice(0, 60));
    }
    return [...new Set(found)];
  });

/**
 * What ends in "…" because its line is meant to stay one: its words, and whether they lose their end. In a box that reads
 * the other way they would lose their beginning, so nobody could tell who it is.
 */
const shortened = (page: Page) =>
  page.evaluate(() => {
    const LATIN = /^[^\p{L}]*\p{Script=Latin}/u;
    return [...document.querySelectorAll("*")].flatMap((box) => {
      const style = getComputedStyle(box);
      const text = box.textContent.trim();
      if (style.textOverflow !== "ellipsis" || box.scrollWidth <= box.clientWidth || text === "" || !box.checkVisibility()) return [];
      return [{ text, atItsEnd: (style.direction === "ltr") === LATIN.test(text) }];
    });
  });

/** Menus stay inside the screen, and so does every tab of the editor's strip. */
const outside = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[role=menu], [role=menu] *, [data-editor-header] [role=tab]")]
      .filter((element) => element.checkVisibility())
      .map((element) => ({ name: `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}"`, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5)
      .map(({ name }) => name),
  );

/** Arabic: a name or an address on several lines starts them where its row starts, on the right. */
const strayLines = (page: Page) =>
  page.evaluate(() => {
    if (document.documentElement.dir !== "rtl") return [];
    return [...document.querySelectorAll("#main li a bdi, #main li a [dir=ltr]")].flatMap((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const lines = [...text.getClientRects()];
      const right = Math.max(...lines.map((line) => line.right));
      return lines.some((line) => right - line.right > 4) ? [element.textContent.trim().slice(0, 60)] : [];
    });
  });

async function look(page: Page, state: string, { lang, width, scheme }: Cell): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  const shots = process.env.ADMIN_SHOTS;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, `state-${state}-${String(width)}-${lang}-${scheme}.png`) });
  }
  const short = await shortened(page);
  const meant = new Set(short.map(({ text }) => text.slice(0, 50)));
  const seen = {
    misfits: (await misfits(page)).filter((line) => !(/ (is cut|runs out of its \w+)$/.test(line) && meant.has(/"(.*)"/.exec(line)?.[1] ?? ""))),
    beginningLost: short.filter(({ atItsEnd }) => !atItsEnd).map(({ text }) => text),
    outside: await outside(page),
    small: await small(page),
    loose: await loose(page),
    strayLines: await strayLines(page),
    // An open menu hides the page behind it from a screen reader, not from the eye: axe takes its links for lost ones.
    axe: state === "menu" ? [] : await axe(page),
  };
  expect.soft(seen, `${state} ${lang} ${String(width)} ${scheme}`).toEqual({ misfits: [], beginningLost: [], outside: [], small: [], loose: [], strayLines: [], axe: [] });
}

/** A phone or a laptop with this language and scheme, and the team's pages. */
async function inCell(context: BrowserContext, baseURL: string | undefined, cell: Cell): Promise<{ page: Page; world: PreparedWorld }> {
  const page = await context.newPage();
  return { page, world: await preparedTeam(page, context, baseURL, cell.lang, { name: MEMBER, rows: ROWS.map((row) => structuredClone(row)) }) };
}
async function writeBio(page: Page, lang: Lang, bio: string): Promise<void> {
  const words = FILES[lang].app;
  await main(page).getByRole("button", { name: new RegExp(`^${words.editor.editProfile}`) }).click();
  const sheet = page.getByRole("dialog", { name: words.profile.title, exact: true });
  await sheet.getByLabel(words.profile.bio, { exact: true }).fill(bio);
  await sheet.getByRole("button", { name: words.profile.save, exact: true }).locator("visible=true").first().click();
  await expect(sheet).toBeHidden();
}

test.describe("the states of a prepared page, with long names", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");
  test.setTimeout(120_000);

  for (const cell of CELLS) {
    const { lang, width, scheme } = cell;
    const words = FILES[lang].admin;
    const phone = width < 600;
    const device = { viewport: { width, height: phone ? heightFor(width) : 768 }, colorScheme: scheme, reducedMotion: "reduce" as const, ...(phone ? { isMobile: true, hasTouch: true } : {}) };

    test(`${lang}, ${String(width)} px, ${scheme}: a colleague was faster, a change is not stored, and somebody signs out over it`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ ...device, ...(baseURL ? { baseURL } : {}) });
      const { page, world } = await inCell(context, baseURL, cell);
      await page.goto(`/${lang}/admin/creators/${SLUG}`);
      await expect(main(page).getByRole("button", { name: new RegExp(`^${FILES[lang].app.editor.editProfile}`) })).toBeEnabled();
      await look(page, "editor", cell);

      world.db.change(SLUG, { version: START + 1, pages: { de: page_("Von Tom"), en: page_("By Tom"), ar: page_("من توم") } });
      await writeBio(page, lang, "Keramik aus der Werkstatt am Fluss");
      await expect(problem(page, "conflict")).toBeVisible();
      await look(page, "conflict", cell);
      await problem(page, "conflict").getByRole("button").click();
      await expect(problem(page, "conflict")).toHaveCount(0);

      world.instead.set("admin_prepared_save", "away");
      await writeBio(page, lang, "Im Tunnel geschrieben");
      await expect(problem(page, "failed")).toBeVisible();
      await look(page, "failed", cell);

      await page.getByRole("button", { name: new RegExp(`^(${words.shell.account}|${words.shell.accountMenu})`) }).locator("visible=true").first().click();
      await expect(page.getByRole("menu")).toBeVisible();
      await look(page, "menu", cell);
      await page.getByRole("menuitem", { name: words.shell.logout, exact: true }).click();
      const question = page.getByRole("alertdialog", { name: words.shell.unsavedTitle, exact: true });
      await expect(question).toBeVisible();
      await look(page, "signout", cell);
      await question.getByRole("button", { name: words.shell.unsavedCancel, exact: true }).click();
      await expect(question).toBeHidden();

      await page.getByRole("link", { name: words.creator.back, exact: true }).click();
      await expect(main(page).getByText(words.creators.unsaved, { exact: true })).toBeVisible();
      await look(page, "list", cell);

      // The list cannot be read again: it stays, and says that it is from before.
      const old = main(page).locator("[data-load-failed]");
      await expect(old).toHaveCount(0);
      world.instead.set("admin_prepared_pages", "down");
      await comeBack(page);
      await expect(old).toContainText(words.team.stale);
      await expect(main(page).getByText(words.creators.unsaved, { exact: true })).toBeVisible();
      await look(page, "stale", cell);
      world.instead.delete("admin_prepared_pages");
      await old.getByRole("button").click();
      await expect(old).toHaveCount(0);
      await context.close();
    });

    test(`${lang}, ${String(width)} px, ${scheme}: the form does not load, its answer is lost, and the 500 pages are full`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ ...device, ...(baseURL ? { baseURL } : {}) });
      const { page, world } = await inCell(context, baseURL, cell);
      const form = words.creators.create;
      await page.goto(`/${lang}/admin/creators`);
      await expect(main(page).locator(`a[href$="/admin/creators/${SLUG}"]`)).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.route("**/_next/static/chunks/**", (route) => route.abort("connectionfailed"));
      await button(page, words.creators.new).click();
      await expect(page.getByText(form.notLoaded, { exact: true }).first()).toBeVisible();
      await look(page, "not-loaded", cell);
      await page.unroute("**/_next/static/chunks/**");
      await button(page, words.creators.new).click();
      const sheet = page.getByRole("dialog", { name: form.title, exact: true });
      await sheet.getByLabel(form.name, { exact: true }).fill(NAME);
      await sheet.getByLabel(form.username, { exact: true }).fill("maximiliane-von-hohenstein-wi");
      const submit = sheet.getByRole("button", { name: form.submit, exact: true }).locator("visible=true").first();

      world.instead.set("admin_prepared_create", "away");
      await submit.click();
      await expect(page.getByText(form.failed, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await look(page, "lost", cell);

      world.instead.clear();
      world.db.world.room = 0;
      await submit.click();
      await expect(page.getByText(fillPlain(form.limit, {}), { exact: true }).first()).toBeVisible();
      await look(page, "limit", cell);
      await context.close();
    });

    test(`${lang}, ${String(width)} px, ${scheme}: a draft of this browser moves to another link`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({ ...device, ...(baseURL ? { baseURL } : {}) });
      const { page, world } = await inCell(context, baseURL, cell);
      world.instead.set("admin_prepared_pages", "down");
      const draft = { slug: SLUG, username: "maximiliane-hier", name: { [lang]: NAME }, pages: { [lang]: { ...page_("Nur hier", "maximiliane-hier"), blocks: [] } }, theme: { template: "nocturne" }, invites: [], verified: false, status: "draft", createdBy: "mara@example.com", updatedAt: "2026-12-20T09:00:00Z" };
      await page.addInitScript((stored) => {
        if (window.localStorage.getItem("linkyo.admin.v1") === null) window.localStorage.setItem("linkyo.admin.v1", stored);
      }, JSON.stringify({ version: 1, members: [], activity: [], drafts: { [SLUG]: draft } }));
      await page.goto(`/${lang}/admin/creators/${SLUG}`);
      await expect(main(page)).toContainText("Nur hier");
      world.instead.clear();
      await later(page, world);
      await page.waitForURL(new RegExp(`/${lang}/admin/creators/${SLUG.slice(0, 20)}.*-[a-z0-9]{6}$`));
      await expect(page).not.toHaveURL(new RegExp(`${SLUG}$`));
      const link = new URL(page.url()).pathname.split("/").pop() ?? "";
      await expect(page.getByText(fillPlain(words.creator.moved, { link }), { exact: true }).first()).toBeVisible();
      await look(page, "moved", cell);
      await context.close();
    });
  }
});
