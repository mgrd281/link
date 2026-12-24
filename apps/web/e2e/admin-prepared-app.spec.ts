import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import type { Page as BlocksPage } from "@linkyo/blocks";

import { pageWith, rowOf, START, teamDatabase } from "../src/features/admin/prepared/team.fixtures";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { axe } from "./matrix";
import { database, fill, signInOwner, stubEnabled, type Answer, type Args } from "./stub-team";

/**
 * The team's prepared pages on the screen when a colleague is faster, or an answer does not come (H3.4): nothing that is
 * typed goes over somebody's words, nothing is lost without being asked, and the focus stays where the work is. The
 * database here is the stand-in of the unit tests, behind the real queue and the real editor; against the real one the
 * same is in prepared-pages-real.spec.ts. Opt-in, with the stub build (E2E_STUB=1).
 */
const LIST = de.admin.creators;
const PAGE = de.admin.creator;
const PROFILE = de.app.profile;
const SLUG = "mira-k7";
const EDITOR = `/de/admin/creators/${SLUG}`;

type Db = ReturnType<typeof teamDatabase>;
interface World {
  db: Db;
  /** What a function answers instead of doing its work, for as long as it stands here. */
  instead: Map<string, "down" | "away">;
  /** What a function waits for before it answers. */
  until: Map<string, Promise<void>>;
}

async function team(page: Page, context: BrowserContext, baseURL: string | undefined, lang: "de" | "ar" = "de"): Promise<World> {
  const world: World = { db: teamDatabase(), instead: new Map(), until: new Map() };
  world.db.put(rowOf(SLUG));
  const who = await signInOwner(context, baseURL, lang);
  const functions = ["pages", "page", "create", "save", "status", "verify", "invite", "uninvite"].map((name) => `admin_prepared_${name}`);
  const answer = async (name: string, args: Args): Promise<Answer> => {
    const instead = world.instead.get(name);
    if (instead) return instead;
    const { data, error } = await world.db.rpc(name, args);
    await world.until.get(name);
    return error ? { status: 400, error: { code: "P0001", details: null, hint: null, ...error } } : { value: data };
  };
  await database(page, who, Object.fromEntries(functions.map((name) => [name, (args: Args) => answer(name, args)])));
  await page.route("**/api/admin/prepared", (route) => route.fulfill({ json: { pages: [], taken: [] } }));
  return world;
}

const main = (page: Page) => page.locator("#main");
const problem = (page: Page, which: "conflict" | "failed") => page.locator(`[data-save-problem='${which}']`);
const saveLine = (page: Page) => page.locator("[data-editor-status]").getByRole("status");
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click();
const row = (page: Page, slug = SLUG) => main(page).locator(`a[href$="/admin/creators/${slug}"]`);
const storedBio = ({ db }: World) => db.rows.get(SLUG)?.pages.de?.profile.bio;
const writes = ({ db }: World) => db.asked("admin_prepared_save").length;

/** The page is on the screen, with its editor. */
async function open(page: Page, address = EDITOR): Promise<void> {
  await page.goto(address);
  await expect(page.getByRole("tab", { name: PAGE.tabs.settings, exact: true })).toBeVisible();
  await expect(main(page).getByRole("button", { name: new RegExp(`^${de.app.editor.editProfile}`) })).toBeEnabled();
}

/** Somebody comes back to this tab after a while: the list is read again. */
async function later(page: Page, world: World): Promise<void> {
  const before = world.db.asked("admin_prepared_pages").length;
  await page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 61_000;
    document.dispatchEvent(new Event("visibilitychange"));
    Date.now = real;
  });
  await expect.poll(() => world.db.asked("admin_prepared_pages").length).toBeGreaterThan(before);
  // The answer is on the screen, and with it whatever is read because of it.
  await page.waitForTimeout(400);
}

const byTom = (change: Partial<BlocksPage> = {}): BlocksPage => ({ ...pageWith("Von Tom", SLUG), ...change });

async function profileSheet(page: Page) {
  await main(page).getByRole("button", { name: new RegExp(`^${de.app.editor.editProfile}`) }).click();
  const sheet = page.getByRole("dialog", { name: PROFILE.title, exact: true });
  await expect(sheet).toBeVisible();
  return { sheet, save: () => sheet.getByRole("button", { name: PROFILE.save, exact: true }).locator("visible=true").first().click() };
}
async function writeBio(page: Page, bio: string): Promise<void> {
  const { sheet, save } = await profileSheet(page);
  await sheet.getByLabel(PROFILE.bio, { exact: true }).fill(bio);
  await save();
  await expect(sheet).toBeHidden();
}

test.describe("prepared pages of the team, when a colleague is faster or an answer does not come", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  test("a colleague's version never slips in under an open sheet: what is saved there is refused, not written over it", async ({ page, context, baseURL }) => {
    const world = await team(page, context, baseURL);
    await open(page);

    // The profile: once something is typed, its sheet holds the whole profile as it was then.
    const profile = await profileSheet(page);
    await profile.sheet.getByLabel(PROFILE.tagline, { exact: true }).fill("Von Mara");
    world.db.change(SLUG, { version: START + 1, pages: { de: byTom({ blocks: [] }) } });
    await later(page, world);
    await profile.save();
    await expect(problem(page, "conflict")).toContainText(PAGE.save.conflict);
    await expect(main(page)).toContainText("Von Mara");
    expect(storedBio(world)).toBe("Von Tom");
    expect(world.db.asked("admin_prepared_save").map((args) => args.expected)).toEqual([START]);

    // "Neueste Fassung laden": the colleague's page, and the focus stays on it.
    const newest = problem(page, "conflict").getByRole("button", { name: PAGE.save.newest, exact: true });
    await newest.focus();
    await page.keyboard.press("Enter");
    await expect(problem(page, "conflict")).toHaveCount(0);
    await expect(main(page)).toContainText("Von Tom");
    await expect(main(page)).toBeFocused();

    // A block somebody deletes while it is open here does not come back as an empty one.
    world.db.change(SLUG, { version: START + 2, pages: { de: pageWith("Mit Werkstatt", SLUG) } });
    await later(page, world);
    await main(page).locator("[data-row-edit]").first().click();
    const block = page.getByRole("dialog");
    await expect(block).toBeVisible();
    world.db.change(SLUG, { version: START + 3, pages: { de: byTom({ blocks: [] }) } });
    await later(page, world);
    await block.getByLabel(de.app.fields.title, { exact: true }).first().fill("Atelier");
    await block.getByRole("button", { name: de.app.edit.save, exact: true }).locator("visible=true").first().click();
    await expect(problem(page, "conflict")).toBeVisible();
    await expect(main(page).locator("[data-row-edit]")).toHaveCount(1);
    expect(world.db.rows.get(SLUG)?.pages.de?.blocks).toEqual([]);
  });

  test("a sheet nobody typed in makes room for the newer version", async ({ page, context, baseURL }) => {
    const world = await team(page, context, baseURL);
    await open(page);
    // A block's sheet holds the block from the moment it opens: the newer version comes when it is closed.
    await main(page).locator("[data-row-edit]").first().click();
    const block = page.getByRole("dialog");
    await expect(block).toBeVisible();
    world.db.change(SLUG, { version: START + 1, pages: { de: byTom() } });
    await later(page, world);
    await expect(main(page)).toContainText("Keramik");
    await page.keyboard.press("Escape");
    await expect(block).toBeHidden();
    await expect(main(page)).toContainText("Von Tom");

    // The profile's shows the page's own words until the first letter, so it goes along.
    const { sheet } = await profileSheet(page);
    world.db.change(SLUG, { version: START + 2, pages: { de: pageWith("Noch einmal Tom", SLUG) } });
    await later(page, world);
    await expect(sheet.getByLabel(PROFILE.bio, { exact: true })).toHaveValue("Noch einmal Tom");
    expect(writes(world)).toBe(0);
  });

  test("in the settings a typed name and an open question survive a colleague's change", async ({ page, context, baseURL }) => {
    const world = await team(page, context, baseURL);
    await open(page);
    await tab(page, PAGE.tabs.settings);
    const identity = main(page).getByRole("region", { name: PAGE.identity.title, exact: true });
    const name = identity.getByRole("textbox").first();
    await name.fill("Mira Sommer");
    world.db.change(SLUG, { version: START + 1, name: { de: "Mira von Tom" }, pages: { de: byTom() } });
    await later(page, world);
    await expect(name).toHaveValue("Mira Sommer");
    await identity.getByRole("button", { name: PAGE.identity.save, exact: true }).click();
    await expect(problem(page, "conflict")).toBeVisible();
    expect(world.db.rows.get(SLUG)?.name).toEqual({ de: "Mira von Tom" });
    await problem(page, "conflict").getByRole("button").click();
    await expect(name).toHaveValue("Mira von Tom");

    // The question stays open while the page is read anew behind it.
    await main(page).getByRole("button", { name: PAGE.delete.button, exact: true }).click();
    const question = page.getByRole("alertdialog", { name: PAGE.delete.confirmTitle, exact: true });
    await expect(question).toBeVisible();
    world.db.change(SLUG, { version: START + 2, name: { de: "Mira Winter" } });
    await later(page, world);
    await expect(question).toBeVisible();
    await question.getByRole("button", { name: PAGE.delete.cancel, exact: true }).click();
    await expect(name).toHaveValue("Mira Winter");
  });

  test("a change that did not arrive: the line keeps the focus, the list marks the page, and it goes out when the line is back", async ({ page, context, baseURL }) => {
    const world = await team(page, context, baseURL);
    await open(page);
    world.instead.set("admin_prepared_save", "away");
    await writeBio(page, "Im Tunnel geschrieben");
    const again = problem(page, "failed").getByRole("button", { name: PAGE.save.retry, exact: true });
    await expect(problem(page, "failed")).toContainText(PAGE.save.failed);
    expect(await axe(page)).toEqual([]);
    // Still away: the button stays, and the focus on it.
    await again.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => writes(world)).toBe(0);
    await expect(again).toBeFocused();
    world.instead.clear();
    await expect(again).not.toHaveAttribute("aria-busy", "true");
    await page.keyboard.press("Enter");
    await expect(problem(page, "failed")).toHaveCount(0);
    await expect(main(page)).toBeFocused();
    await expect(saveLine(page)).toHaveText(PAGE.save.saved);
    expect(storedBio(world)).toBe("Im Tunnel geschrieben");

    // Away from the page nothing else would say it.
    world.instead.set("admin_prepared_save", "away");
    await writeBio(page, "Und noch einer");
    await expect(problem(page, "failed")).toBeVisible();
    await page.getByRole("link", { name: PAGE.back, exact: true }).click();
    await expect(row(page)).toContainText(LIST.unsaved);
    expect(await axe(page)).toEqual([]);
    world.instead.clear();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(row(page)).not.toContainText(LIST.unsaved);
    expect(storedBio(world)).toBe("Und noch einer");
  });

  for (const lang of ["de", "ar"] as const) {
    test(`signing out asks before a change is lost, and stores what it can (${lang})`, async ({ page, context, baseURL }) => {
      const words = { de, ar }[lang].admin;
      const world = await team(page, context, baseURL, lang);
      await page.goto(`/${lang}/admin/creators/${SLUG}`);
      await tab(page, words.creator.tabs.settings);
      // The badge raises the version; the name is typed and saved without a line.
      world.instead.set("admin_prepared_save", "down");
      const identity = main(page).getByRole("region", { name: words.creator.identity.title, exact: true });
      await identity.getByRole("textbox").nth(1).fill("mira-neu");
      await identity.getByRole("button", { name: words.creator.identity.save, exact: true }).click();
      await expect(problem(page, "failed")).toBeVisible();

      const signedIn = async () => (await context.cookies()).some(({ name, value }) => name === "sb-127-auth-token" && value !== "");
      const signOut = async () => {
        await page.getByRole("button", { name: new RegExp(`^(${words.shell.account}|${words.shell.accountMenu})`) }).locator("visible=true").first().click();
        await page.getByRole("menuitem", { name: words.shell.logout, exact: true }).click();
      };
      const question = page.getByRole("alertdialog", { name: words.shell.unsavedTitle, exact: true });
      await signOut();
      await expect(question).toContainText(words.shell.unsavedBody);
      expect(await axe(page)).toEqual([]);
      await question.getByRole("button", { name: words.shell.unsavedCancel, exact: true }).click();
      await expect(question).toBeHidden();
      expect(await signedIn()).toBe(true);
      await expect(problem(page, "failed")).toBeVisible();

      // The database is back: the same press stores it, and nothing is asked.
      if (lang === "de") {
        world.instead.clear();
        await problem(page, "failed").getByRole("button").click();
        await expect(problem(page, "failed")).toHaveCount(0);
        await signOut();
        await expect.poll(signedIn).toBe(false);
        await expect(question).toHaveCount(0);
        expect(world.db.rows.get(SLUG)?.username).toBe("mira-neu");
        return;
      }
      await signOut();
      await question.getByRole("button", { name: words.shell.unsavedConfirm, exact: true }).click();
      await expect.poll(signedIn).toBe(false);
      expect(world.db.rows.get(SLUG)?.username).toBe(SLUG);
    });
  }

  test("with letters at twice their size the bar never covers more than half of a phone, and every field is reached", async ({ page, context, baseURL, isMobile }) => {
    const world = await team(page, context, baseURL);
    await open(page);
    const bar = page.locator("[data-editor-header]").locator("..");
    await expect(bar).toHaveCSS("position", "sticky");
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    world.instead.set("admin_prepared_save", "away");
    await tab(page, PAGE.tabs.settings);
    const address = page.locator("#identity-username");
    await address.fill("mira-neu");
    await main(page).getByRole("region", { name: PAGE.identity.title, exact: true }).getByRole("button", { name: PAGE.identity.save, exact: true }).click();
    await expect(problem(page, "failed")).toBeVisible();
    if (isMobile) await expect(bar).toHaveCSS("position", "static");
    // What stays at the top takes at most half of the window.
    await main(page).getByRole("button", { name: PAGE.delete.button, exact: true }).scrollIntoViewIfNeeded();
    const covered = await bar.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return (Math.min(bottom, window.innerHeight) - Math.max(top, 0)) / window.innerHeight;
    });
    expect(covered).toBeLessThanOrEqual(0.5);
    // A field that gets the focus is not below the bar.
    await address.focus();
    const seen = await address.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === element;
    });
    expect(seen).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("the form for a new page: one that does not load is said, and \"Abbrechen\" opens nothing any more", async ({ page, context, baseURL }) => {
    const world = await team(page, context, baseURL);
    await page.goto("/de/admin/creators");
    await expect(row(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.route("**/_next/static/chunks/**", (route) => route.abort("connectionfailed"));
    const add = main(page).getByRole("button", { name: LIST.new, exact: true });
    await add.click();
    await expect(page.getByText(LIST.create.notLoaded, { exact: true }).first()).toBeVisible();
    await expect(main(page)).toContainText("Mira Feld");
    await page.unroute("**/_next/static/chunks/**");
    await add.click();
    const sheet = page.getByRole("dialog", { name: LIST.create.title, exact: true });
    await expect(sheet).toBeVisible();

    let comes: () => void = () => undefined;
    world.until.set("admin_prepared_create", new Promise((resolve) => (comes = resolve)));
    await sheet.getByLabel(LIST.create.name, { exact: true }).fill("Nova Stern");
    await sheet.getByLabel(LIST.create.username, { exact: true }).fill("nova-stern");
    await sheet.getByRole("button", { name: LIST.create.submit, exact: true }).locator("visible=true").first().click();
    await expect.poll(() => world.db.asked("admin_prepared_create").length).toBe(1);
    await sheet.getByRole("button", { name: LIST.create.cancel, exact: true }).locator("visible=true").first().click();
    await expect(sheet).toBeHidden();
    comes();
    // The page is there, in the list; nobody is taken away from it.
    await expect(main(page).getByRole("link", { name: /Nova Stern/ })).toBeVisible();
    await page.waitForTimeout(500);
    expect(new URL(page.url()).pathname).toBe("/de/admin/creators");

    // No more than the team may have.
    world.db.world.room = 0;
    world.until.clear();
    await add.click();
    await sheet.getByLabel(LIST.create.name, { exact: true }).fill("Eine zu viel");
    await sheet.getByLabel(LIST.create.username, { exact: true }).fill("eine-zu-viel");
    await sheet.getByRole("button", { name: LIST.create.submit, exact: true }).locator("visible=true").first().click();
    await expect(page.getByText(LIST.create.limit, { exact: true }).first()).toBeVisible();
    await expect(sheet).toBeVisible();
  });

  test("an open draft of this browser goes along when a page of the team has its link", async ({ page, context, baseURL }) => {
    const world = await team(page, context, baseURL);
    world.instead.set("admin_prepared_pages", "down");
    await page.addInitScript(
      (stored) => {
        if (window.localStorage.getItem("linkyo.admin.v1") === null) window.localStorage.setItem("linkyo.admin.v1", stored);
      },
      JSON.stringify({
        version: 1,
        members: [],
        activity: [],
        drafts: {
          [SLUG]: { slug: SLUG, username: "mira-hier", name: { de: "Mira von hier" }, pages: { de: { ...pageWith("Nur hier", "mira-hier"), blocks: [] } }, theme: { template: "nocturne" }, invites: [], verified: false, status: "draft", createdBy: "mara@example.com", updatedAt: "2026-12-20T09:00:00Z" },
        },
      }),
    );
    // The list does not come: its owner works on all the same.
    await open(page);
    await expect(main(page)).toContainText("Nur hier");
    const { sheet, save } = await profileSheet(page);
    await sheet.getByLabel(PROFILE.bio, { exact: true }).fill("Hier weiter");
    world.instead.clear();
    await later(page, world);
    // Not while somebody types.
    expect(new URL(page.url()).pathname).toBe(EDITOR);
    await save();
    await page.waitForURL(new RegExp(`${EDITOR}-[a-z0-9]{6}$`));
    const link = new URL(page.url()).pathname.split("/").pop() ?? "";
    await expect(page.getByText(fill(PAGE.moved, { link }), { exact: true }).first()).toBeVisible();
    await expect(main(page)).toContainText("Hier weiter");
    expect(await axe(page)).toEqual([]);
    expect(storedBio(world)).toBe("Keramik");
    expect(writes(world)).toBe(0);
  });
});
