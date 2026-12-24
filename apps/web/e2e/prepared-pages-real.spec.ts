import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Page as BlocksPage } from "@linkyo/blocks";
import { devices, type Browser, type BrowserContext, type Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };
import { toJson } from "../src/lib/supabase/json";

import { literal } from "./db";
import { mail } from "./mailpit";
import { axe } from "./matrix";
import { createTeamMember, expect, realEnabled, seedMedia, seedPage, service, setMfaRequired, signInTeam, SUPABASE_URL, teamClientAs, test, totp, type RealAccount, type TeamMember } from "./real";
import { storageGone } from "./storage";
import { codeBox, MFA, plain, sideways, sql } from "./team-mfa";

/**
 * Prepared pages for the whole team (H3.4, supabase/migrations/20261231110000_prepared_pages.sql) against the local
 * stack: what one member types is stored and never goes over a colleague's change, drafts of a browser move to the team,
 * and a page goes online with one press, is taken over by the address it was made for, goes offline and is deleted.
 *
 * Publishing, going offline and deleting go through `POST /api/admin/prepared`, and `GET` there names the links of the
 * examples; a build without them fails the tests that say so in their comments. Each test makes its own people and pages
 * and removes them. Deleting asks for a fresh code while the second step is a must for the team: that switch is one for
 * everybody, so its test stands apart and runs alone (`--grep @global --workers=1`, desktop).
 */
const LIST = de.admin.creators;
const PAGE = de.admin.creator;
const PROFILE = de.app.profile;

const PHONE = devices["Pixel 7"];
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: PHONE.viewport, deviceScaleFactor: PHONE.deviceScaleFactor, isMobile: PHONE.isMobile, hasTouch: PHONE.hasTouch, userAgent: PHONE.userAgent },
} as const;
type Size = keyof typeof SIZES;

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

// ── What a test makes, and takes away again ─────────────────────────────────────────────────

const accounts = new Set<string>();
const slugs = new Set<string>();
const contexts: BrowserContext[] = [];

async function member(prefix: string, role: "owner" | "admin" | "editor"): Promise<TeamMember> {
  const made = await createTeamMember(prefix, role);
  accounts.add(made.id);
  return made;
}
/** A link of this test alone; `prepared/<link>/` and the row go with it. */
function own(slug: string): string {
  slugs.add(slug);
  return slug;
}

/** Every file below a folder of the bucket, two levels down (`<owner>/<year>/<file>`). */
async function filesOf(folder: string): Promise<string[]> {
  const bucket = service().storage.from("media");
  const { data: years } = await bucket.list(folder);
  const found = await Promise.all((years ?? []).map(async (year) => ((await bucket.list(`${folder}/${year.name}`)).data ?? []).map((file) => `${folder}/${year.name}/${file.name}`)));
  return found.flat();
}

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close();
  const files = (await Promise.all([...[...slugs].map((slug) => `prepared/${slug}`), ...accounts].map(filesOf))).flat();
  if (files.length > 0) await service().storage.from("media").remove(files);
  const listed = (values: ReadonlySet<string>) => [...values, ""].map(literal).join(", ");
  await sql(`delete from public.prepared_pages where slug in (${listed(slugs)});
delete from public.audit_log where target in (${listed(slugs)});
delete from auth.users where id::text in (${listed(accounts)});`);
  accounts.clear();
  slugs.clear();
});

/** Another person's browser, of the same size, from an address of its own (the limits count per address). */
async function another(browser: Browser, size: Size, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ ...SIZES[size], ...(baseURL ? { baseURL } : {}) });
  contexts.push(context);
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  const place = `10.77.${String(Math.floor(Math.random() * 250))}.${String(1 + Math.floor(Math.random() * 250))}`;
  await context.route((url) => url.origin === origin, (route) => route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": place } }));
  return context.newPage();
}

// ── What the database has ───────────────────────────────────────────────────────────────────

interface Row {
  version: number;
  status: string;
  username: string;
  verified: boolean;
  online: boolean;
  invites: number;
  pages: Partial<Record<"de" | "en" | "ar", BlocksPage>>;
}
async function rowOf(slug: string): Promise<Row | null> {
  const { rows } = await sql(`select jsonb_build_object('version', p.version, 'status', p.status, 'username', p.username, 'verified', p.verified, 'online', p.published is not null, 'pages', p.pages,
  'invites', (select count(*) from public.prepared_invites i where i.slug = p.slug)) from public.prepared_pages p where p.slug = ${literal(slug)};`);
  return rows[0] === undefined ? null : (JSON.parse(rows[0]) as Row);
}
const bioOf = async (slug: string) => (await rowOf(slug))?.pages.de?.profile.bio;
const avatarOf = (page: BlocksPage | undefined) => page?.profile.avatar.src ?? "";

/** A page of the team as somebody there has made it, without the sheet. */
async function prepare(by: TeamMember, name: string, { ready = false }: { ready?: boolean } = {}): Promise<string> {
  const username = `pp-${randomUUID().slice(0, 8)}`;
  const slug = own(`${username}-abc123`);
  const db = await teamClientAs(by);
  const made = await db.rpc("admin_prepared_create", {
    draft: toJson({ slug, username, name: { de: name }, theme: { template: "nocturne" }, pages: { de: seedPage(username, "de", { displayName: name, bio: "Vom Team." }) } }),
  });
  if (made.error) throw new Error(`prepare: ${made.error.message}`);
  if (ready) {
    // Through the console's own segment it would be a second person's work: the database is told directly.
    await sql(`update public.prepared_pages set status = 'ready' where slug = ${literal(slug)};`);
  }
  return slug;
}

// ── The console ─────────────────────────────────────────────────────────────────────────────

const main = (page: Page) => page.locator("#main");
const button = (page: Page, name: string) => main(page).getByRole("button", { name, exact: true });
const part = (page: Page, title: string) => main(page).getByRole("region", { name: title, exact: true });
const row = (page: Page, slug: string) => main(page).locator(`a[href$="/admin/creators/${slug}"]`);
const saveLine = (page: Page) => page.locator("[data-editor-status]").getByRole("status");
const problem = (page: Page, which: "conflict" | "failed") => page.locator(`[data-save-problem='${which}']`);
const status = (page: Page, word: string) => page.locator("[data-editor-status]").getByText(word, { exact: true });
const toast = (page: Page, text: string) => page.getByText(text, { exact: true }).first();
const editor = (slug: string) => `/de/admin/creators/${slug}`;

async function openPage(page: Page, slug: string): Promise<void> {
  await row(page, slug).click();
  await page.waitForURL(`**${editor(slug)}`);
  await expect(page.getByRole("tab", { name: PAGE.tabs.settings, exact: true })).toBeVisible();
}
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click();

/** The database's answer to the next save of this browser. */
const nextSave = (page: Page) => page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/rpc/admin_prepared_save"));

/** The profile's sheet of the page's editor. */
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
/** … and waits until the console says that it is stored. */
async function storeBio(page: Page, bio: string): Promise<void> {
  const saved = nextSave(page);
  await writeBio(page, bio);
  expect((await saved).ok()).toBe(true);
  await expect(saveLine(page)).toHaveText(PAGE.save.saved);
}

/** "Seite löschen", and yes to the question. */
async function removePage(page: Page): Promise<void> {
  await button(page, PAGE.delete.button).click();
  await page.getByRole("alertdialog", { name: PAGE.delete.confirmTitle, exact: true }).getByRole("button", { name: PAGE.delete.button, exact: true }).click();
}

for (const size of ["desktop", "phone"] as const) {
  test.describe(`prepared pages of the team, ${size} @real`, () => {
    test.use(SIZES[size]);

    test("what one member types is stored, a colleague's change is never lost, and pictures go into the page's folder @real", async ({ page, browser, baseURL }) => {
      test.setTimeout(120_000);
      const [owner, admin] = [await member("pp-owner", "owner"), await member("pp-admin", "admin")];
      await signInTeam(page, owner, "/de/admin/creators");
      await expect(part(page, LIST.publishedTitle).locator("[aria-busy='true']")).toHaveCount(0);

      // The sheet gives the page a link nobody guesses.
      const username = `pp-${randomUUID().slice(0, 8)}`;
      await button(page, LIST.new).first().click();
      const sheet = page.getByRole("dialog", { name: LIST.create.title, exact: true });
      await sheet.getByLabel(LIST.create.name, { exact: true }).fill("Nova Stern");
      await sheet.getByLabel(LIST.create.username, { exact: true }).fill(username);
      const link = sheet.getByLabel(LIST.create.slug, { exact: true });
      await expect(link).toHaveValue(new RegExp(`^${username}-[a-z0-9]{6}$`));
      await expect(sheet).toContainText(LIST.create.slugHintTeam);
      const slug = own(await link.inputValue());
      await sheet.getByLabel(LIST.create.email, { exact: true }).fill(`${username}@example.com`);
      await sheet.getByRole("button", { name: LIST.create.submit, exact: true }).locator("visible=true").first().click();
      await page.waitForURL(`**${editor(slug)}`);
      expect(await rowOf(slug)).toMatchObject({ username, status: "draft", online: false, invites: 1 });
      expect((await page.request.get(`/de/p/${slug}`)).status()).toBe(404);

      await storeBio(page, "Erste Fassung.");
      expect(await bioOf(slug)).toBe("Erste Fassung.");

      const { sheet: profile, save } = await profileSheet(page);
      const chooser = page.waitForEvent("filechooser");
      await profile.getByRole("button", { name: de.app.form.uploadNamed.replace("{label}", PROFILE.avatar), exact: true }).click();
      await (await chooser).setFiles("src/assets/samples/mila-avatar.jpg");
      await expect(profile.getByRole("button", { name: de.app.form.replaceNamed.replace("{label}", PROFILE.avatar), exact: true })).toBeEnabled({ timeout: 20_000 });
      const saved = nextSave(page);
      await save();
      expect((await saved).ok()).toBe(true);
      expect(avatarOf((await rowOf(slug))?.pages.de)).toContain(`/public/media/prepared/${slug}/`);
      expect(await sideways(page)).toEqual([]);

      // A colleague sees the page and changes it while it is open here.
      const other = await another(browser, size, baseURL);
      await signInTeam(other, admin, "/de/admin/creators");
      await expect(part(other, LIST.teamTitle).locator(`a[href$="${slug}"]`)).toBeVisible();
      await openPage(other, slug);
      await storeBio(other, "Vom Kollegen.");
      expect(await bioOf(slug)).toBe("Vom Kollegen.");

      // Here the old version is still open: the next change is refused, and says so.
      const refused = nextSave(page);
      await writeBio(page, "Von mir, zu spät.");
      expect((await refused).ok()).toBe(false);
      await expect(problem(page, "conflict")).toContainText(PAGE.save.conflict);
      await expect(saveLine(page)).toBeEmpty();
      expect(await axe(page)).toEqual([]);
      expect(await sideways(page)).toEqual([]);
      await writeBio(page, "Und noch weiter getippt.");
      await expect(problem(page, "conflict")).toBeVisible();
      await expect(main(page)).toContainText("Und noch weiter getippt.");
      expect(await bioOf(slug)).toBe("Vom Kollegen.");

      // One more change and the newest version in the same moment, well before the change would have been handed over.
      let sends = 0;
      page.on("request", (request) => (sends += request.url().endsWith("/rpc/admin_prepared_save") ? 1 : 0));
      const undo = main(page).getByRole("button", { name: de.app.undo, exact: true }).locator("visible=true").first();
      await expect(undo).toBeEnabled();
      await undo.evaluate((element: HTMLElement) => {
        element.click();
        document.querySelector<HTMLElement>("[data-save-problem='conflict'] button")?.click();
      });
      await expect(problem(page, "conflict")).toHaveCount(0);
      await expect(main(page)).toContainText("Vom Kollegen.");
      await page.waitForTimeout(1500);
      expect(sends).toBe(0);
      expect(await bioOf(slug)).toBe("Vom Kollegen.");
      // From there it goes on as if nothing had been.
      await storeBio(page, "Zusammen fertig.");
      expect(await bioOf(slug)).toBe("Zusammen fertig.");
    });

    test("an editor's change ends the approval and says so; invites and publishing are not theirs @real", async ({ page }) => {
      const [owner, hand] = [await member("pp-owner", "owner"), await member("pp-editor", "editor")];
      const slug = await prepare(owner, "Nova Stern", { ready: true });
      await signInTeam(page, hand, "/de/admin/creators");
      await expect(row(page, slug)).toContainText(de.admin.status.ready);
      await openPage(page, slug);
      await expect(status(page, de.admin.status.ready)).toBeVisible();

      await storeBio(page, "Vom Editor.");
      await expect(page.locator("[data-draft-again]")).toHaveText(PAGE.save.draftAgain);
      await expect(status(page, de.admin.status.draft)).toBeVisible();
      expect(await rowOf(slug)).toMatchObject({ status: "draft" });

      await tab(page, PAGE.tabs.settings);
      const publish = part(page, PAGE.publish.title);
      await expect(publish).toContainText(PAGE.publish.locked);
      await expect(publish.getByRole("button")).toHaveCount(0);
      await expect(publish.getByRole("radio")).toHaveCount(0);
      await expect(part(page, PAGE.invites.title)).toContainText(PAGE.invites.locked);
      await expect(page.locator("#invite-email")).toHaveCount(0);
      expect(await axe(page)).toEqual([]);
      expect(await sideways(page)).toEqual([]);
    });

    test("invites are told by when they came, never by their address @real", async ({ page }) => {
      const owner = await member("pp-owner", "owner");
      const slug = await prepare(owner, "Nova Stern");
      await signInTeam(page, owner, editor(slug));
      await tab(page, PAGE.tabs.settings);
      const invites = part(page, PAGE.invites.title);
      await expect(invites).toContainText(PAGE.invites.none);
      const field = page.locator("#invite-email");
      const add = invites.getByRole("button", { name: PAGE.invites.addButton, exact: true });
      await field.fill("Nova@Example.com ");
      await add.click();
      await expect(invites.getByRole("listitem")).toHaveCount(1);
      await expect(field).toHaveValue("");
      await expect(main(page)).not.toContainText("nova@example.com");
      await field.fill("nova@example.com");
      await add.click();
      await expect(invites).toContainText(PAGE.invites.errors.duplicate);
      await expect(field).toBeFocused();
      expect(await axe(page)).toEqual([]);
      await invites.getByRole("listitem").getByRole("button").click();
      await expect(invites).toContainText(PAGE.invites.none);
      expect(await rowOf(slug)).toMatchObject({ invites: 0 });
    });

    /** Drafts as this browser kept them before the database had prepared pages. */
    const keep = (page: Page, by: RealAccount, drafts: { slug: string; username: string; avatar?: string }[]) =>
      page.addInitScript(
        ({ stored }) => {
          if (window.sessionStorage.getItem("seeded")) return;
          window.sessionStorage.setItem("seeded", "1");
          window.localStorage.setItem("linkyo.admin.v1", stored);
        },
        {
          stored: JSON.stringify({
            version: 1,
            members: [],
            activity: [],
            drafts: Object.fromEntries(
              drafts.map(({ slug, username, avatar = "none:" }) => [
                slug,
                {
                  slug,
                  username,
                  name: { de: `Entwurf ${username}` },
                  pages: { de: seedPage(username, "de", { displayName: `Entwurf ${username}`, avatar: { src: avatar, alt: "" } }) },
                  theme: { template: "nocturne" },
                  invites: [`${username}@example.com`],
                  verified: false,
                  status: "draft",
                  createdBy: by.email,
                  updatedAt: new Date().toISOString(),
                },
              ]),
            ),
          }),
        },
      );
    const draftsLeft = (page: Page) => page.evaluate(() => Object.keys((JSON.parse(window.localStorage.getItem("linkyo.admin.v1") ?? "{}") as { drafts?: object }).drafts ?? {}));
    /** The team's page with this address; its link may have got an ending. */
    async function imported(username: string): Promise<{ slug: string; avatar: string }> {
      const { rows } = await sql(`select slug from public.prepared_pages where username = ${literal(username)};`);
      expect(rows).toHaveLength(1);
      const slug = own(rows[0] ?? "");
      return { slug, avatar: avatarOf((await rowOf(slug))?.pages.de) };
    }

    test("drafts of this browser move to the team with their pictures, also when their link is taken @real", async ({ page }) => {
      test.setTimeout(120_000);
      const owner = await member("pp-owner", "owner");
      const taken = await prepare(owner, "Schon da");
      const [first, second] = [`pp-${randomUUID().slice(0, 8)}`, `pp-${randomUUID().slice(0, 8)}`];
      const inline = `data:image/jpeg;base64,${(await readFile("src/assets/samples/mila-avatar.jpg")).toString("base64")}`;
      const { url: uploaded } = await seedMedia(owner.id);
      await keep(page, owner, [
        { slug: own(first), username: first, avatar: inline },
        { slug: taken, username: second, avatar: uploaded },
      ]);
      await signInTeam(page, owner, "/de/admin/creators");
      const drafts = part(page, LIST.draftsTitle);
      await expect(drafts.getByRole("listitem")).toHaveCount(2);
      // Both are there: the one with the team's link got one of its own.
      await expect(part(page, LIST.teamTitle).locator(`a[href$="${taken}"]`)).toBeVisible();
      expect(await axe(page)).toEqual([]);
      expect(await sideways(page)).toEqual([]);

      await drafts.getByRole("button", { name: LIST.toTeam, exact: true }).click();
      await expect(toast(page, "2 Entwürfe liegen jetzt beim Team.")).toBeVisible({ timeout: 30_000 });
      await expect(drafts).toHaveCount(0);
      const [one, two] = [await imported(first), await imported(second)];
      // By their names: the tests beside this one have pages of their own in the same list.
      await expect(part(page, LIST.teamTitle).getByText(new RegExp(`^Entwurf (${first}|${second})$`))).toHaveCount(2);
      expect(await draftsLeft(page)).toEqual([]);

      expect(one.slug).toBe(first);
      expect(two.slug).toMatch(new RegExp(`^${taken.slice(0, 57)}-[a-z0-9]{6}$`));
      for (const { slug, avatar } of [one, two]) {
        expect(avatar).toContain(`/public/media/prepared/${slug}/`);
        expect((await page.request.get(avatar.startsWith("http") ? avatar : `${SUPABASE_URL}${avatar}`)).status()).toBe(200);
        expect(await rowOf(slug)).toMatchObject({ invites: 1, online: false });
      }
      // The copy is what counts now: the original in the member's own folder is gone.
      await expect.poll(() => storageGone(page, uploaded)).toBe(true);
      expect((await rowOf(taken))?.pages.de?.profile.displayName).toBe("Schon da");
    });

    // Waits for `taken` in the answer of `GET /api/admin/prepared`: the examples are in no list of the console.
    test("a draft with the link of an example gets a link of its own @real", async ({ page }) => {
      const owner = await member("pp-owner", "owner");
      const username = `pp-${randomUUID().slice(0, 8)}`;
      await keep(page, owner, [{ slug: "merve-aksoy", username }]);
      await signInTeam(page, owner, "/de/admin/creators");
      await part(page, LIST.draftsTitle).getByRole("button", { name: LIST.toTeam, exact: true }).click();
      await expect(toast(page, "1 Entwurf liegt jetzt beim Team.")).toBeVisible({ timeout: 30_000 });
      expect((await imported(username)).slug).toMatch(/^merve-aksoy-[a-z0-9]{6}$/);
    });

    // Waits for `POST /api/admin/prepared` and for `/p`, the sign-up and the takeover that read the database.
    test("one press puts a page online, its creator takes it over, and it goes offline and away @real", async ({ page, browser, baseURL }) => {
      test.setTimeout(240_000);
      const owner = await member("pp-owner", "owner");
      const slug = await prepare(owner, "Nova Stern");
      const username = `pp-${randomUUID().slice(0, 8)}`;
      const invited = `${username}@example.com`;
      const address = `/de/p/${slug}`;
      const online = async () => {
        const response = await page.request.get(address);
        return { status: response.status(), html: await response.text() };
      };
      // A picture as the editor stores it: in the page's own folder.
      const { url: picture } = await seedMedia("prepared", { folder: `${slug}/2026` });
      await sql(`update public.prepared_pages set pages = jsonb_set(pages, '{de,profile,avatar}', ${literal(JSON.stringify({ src: picture, alt: "Nova Stern" }))}::jsonb) where slug = ${literal(slug)};`);

      await signInTeam(page, owner, editor(slug));
      await tab(page, PAGE.tabs.settings);
      await page.locator("#invite-email").fill(invited);
      await part(page, PAGE.invites.title).getByRole("button", { name: PAGE.invites.addButton, exact: true }).click();
      await expect(part(page, PAGE.invites.title).getByRole("listitem")).toHaveCount(1);
      // Its name goes on with what the badge promises.
      const badge = main(page).getByRole("switch", { name: PAGE.verify.label });
      await badge.click();
      await expect.poll(async () => (await rowOf(slug))?.verified).toBe(true);

      const publish = part(page, PAGE.publish.title);
      const now = publish.getByRole("button", { name: PAGE.publish.now, exact: true });
      await expect(now).toBeDisabled();
      await expect(publish).toContainText(PAGE.publish.readyFirst);
      await publish.getByRole("radio", { name: de.admin.status.ready, exact: true }).click();
      await expect.poll(async () => (await rowOf(slug))?.status).toBe("ready");

      // Typed and pressed at once: what goes online is what was typed.
      await tab(page, PAGE.tabs.page);
      await writeBio(page, "Mit dem letzten Wort.");
      await tab(page, PAGE.tabs.settings);
      await now.click();
      await expect(toast(page, PAGE.publish.done)).toBeVisible({ timeout: 30_000 });
      await expect(publish).toContainText(PAGE.publish.current);
      await expect(page.locator("[data-editor-status]")).toContainText(de.admin.status.published);
      expect(await axe(page)).toEqual([]);
      expect(await sideways(page)).toEqual([]);
      const first = await online();
      expect(first.status).toBe(200);
      expect(first.html).toMatch(/<meta name="robots" content="noindex/);
      expect(first.html).toContain("Mit dem letzten Wort.");
      expect(first.html).toContain(de.preview.verifiedNote.replace("{name}", "Nova Stern"));
      expect(first.html).toContain(encodeURIComponent(`/media/prepared/${slug}/`));
      const card = /<meta property="og:image" content="([^"]+)"/.exec(first.html)?.[1]?.replaceAll("&amp;", "&") ?? "";
      expect((await page.request.get(new URL(card).pathname + new URL(card).search)).status()).toBe(200);

      // The address the creator will get, changed and approved again.
      const identity = part(page, PAGE.identity.title);
      await page.locator("#identity-username").fill(username);
      await identity.getByRole("button", { name: PAGE.identity.save, exact: true }).click();
      await expect(toast(page, PAGE.identity.saved)).toBeVisible();
      expect(await rowOf(slug)).toMatchObject({ username, status: "draft", online: true });
      await expect(publish).toContainText(PAGE.publish.pending);
      await publish.getByRole("radio", { name: de.admin.status.ready, exact: true }).click();
      await publish.getByRole("button", { name: PAGE.publish.again, exact: true }).click();
      await expect(publish).toContainText(PAGE.publish.current, { timeout: 30_000 });
      await expect.poll(async () => (await online()).html).toContain(username);

      // What is changed after that is the team's alone.
      await tab(page, PAGE.tabs.page);
      await storeBio(page, "Noch nicht für alle.");
      const later = await online();
      expect(later.html).not.toContain("Noch nicht für alle.");
      expect(later.html).toContain("Mit dem letzten Wort.");

      // The invite link: not for another address, and the page as it is online for the one it was made for.
      const visitor = await another(browser, size, baseURL);
      const signUp = `/de/signup?name=${username}&invite=${slug}`;
      await visitor.goto(signUp);
      await visitor.waitForLoadState("networkidle");
      await visitor.locator("#signup-email").fill(`other-${username}@example.com`);
      await visitor.locator("form button[type=submit]").click();
      await expect(visitor.getByText(plain(de.auth.errors.inviteMismatch)).first()).toBeVisible();
      await visitor.locator("#signup-email").fill(invited);
      await visitor.locator("form button[type=submit]").click();
      await expect(visitor.getByRole("heading", { name: "Gib deinen Code ein" })).toBeVisible();
      await visitor.getByLabel("Anmeldecode").fill((await mail(visitor, invited)).code);
      await visitor.waitForURL(/\/de\/app/);
      const { rows } = await sql(`select jsonb_build_object('id', p.id, 'verified', p.verified, 'page', s.page) from public.profiles p join public.sites s on s.profile_id = p.id where p.username::text = ${literal(username)};`);
      const creator = JSON.parse(rows[0] ?? "{}") as { id: string; verified: boolean; page: BlocksPage };
      accounts.add(creator.id);
      expect(creator.verified).toBe(true);
      expect(creator.page.profile).toMatchObject({ username, bio: "Mit dem letzten Wort." });
      const theirs = avatarOf(creator.page);
      expect(theirs).toContain(`/public/media/${creator.id}/`);

      await tab(page, PAGE.tabs.settings);
      await publish.getByRole("button", { name: PAGE.publish.offline, exact: true }).click();
      await page.getByRole("alertdialog", { name: PAGE.publish.offlineTitle, exact: true }).getByRole("button", { name: PAGE.publish.offline, exact: true }).click();
      await expect(toast(page, PAGE.publish.offlineDone)).toBeVisible();
      await expect.poll(async () => (await online()).status).toBe(404);
      expect(await rowOf(slug)).toMatchObject({ online: false, invites: 1 });

      // One question, and it is gone for everybody.
      await removePage(page);
      await page.waitForURL("**/de/admin/creators");
      expect(await rowOf(slug)).toBeNull();
      expect((await sql(`select 'invites', count(*) from public.prepared_invites where slug = ${literal(slug)};`)).rows).toEqual(["invites|0"]);
      await expect.poll(() => storageGone(page, picture), { timeout: 15_000 }).toBe(true);
      expect(await filesOf(`prepared/${slug}`)).toEqual([]);
      // The creator keeps the page they took over, pictures and all.
      expect((await page.request.get(theirs.startsWith("http") ? theirs : `${SUPABASE_URL}${theirs}`)).status()).toBe(200);
    });
  });
}

test.describe("prepared pages of the team, the second step a must @real @global", () => {
  test.beforeEach(async () => {
    await setMfaRequired(true);
  });
  test.afterEach(async () => {
    await setMfaRequired(false);
  });

  // Waits for `POST /api/admin/prepared`.
  test("deleting needs a fresh code, and without one nothing goes @real @global", async ({ page }) => {
    const owner = await member("pp-owner", "owner");
    const slug = await prepare(owner, "Nova Stern");
    const { url: picture } = await seedMedia("prepared", { folder: `${slug}/2026` });
    await signInTeam(page, owner, editor(slug), { minutesAgo: 11 });
    await tab(page, PAGE.tabs.settings);
    const code = page.getByRole("alertdialog", { name: MFA.stepUp.title, exact: true });
    await removePage(page);
    await expect(code).toBeVisible();
    await code.getByRole("button", { name: MFA.stepUp.cancel, exact: true }).click();
    await expect(code).toBeHidden();
    expect(await rowOf(slug)).not.toBeNull();
    // Nothing was given up for it: the page goes on.
    await tab(page, PAGE.tabs.page);
    await storeBio(page, "Doch noch nicht.");
    expect(await bioOf(slug)).toBe("Doch noch nicht.");

    await tab(page, PAGE.tabs.settings);
    await removePage(page);
    await expect(code).toBeVisible();
    await codeBox(code).fill(totp(owner.secret));
    await page.waitForURL("**/de/admin/creators");
    expect(await rowOf(slug)).toBeNull();
    await expect.poll(() => storageGone(page, picture), { timeout: 15_000 }).toBe(true);
  });
});
