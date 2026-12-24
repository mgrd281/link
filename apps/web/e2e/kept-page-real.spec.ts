import type { Block, Page as BlocksPage } from "@linkyo/blocks";
import type { APIRequestContext, Page } from "@playwright/test";

import en from "../src/messages/en.json" with { type: "json" };
import { toJson } from "../src/lib/supabase/json";

import { clientAs, createRealAccount, expect, realEnabled, seedMedia, seedPage, seedRelease, service, signIn, test, tokenOf, uniqueName, type RealAccount } from "./real";

/**
 * What a visitor gets on the FIRST visit after the dashboard saved a change, on a production build against the local
 * stack. The page, its projects, its media kit and their share cards are kept for a minute and served stale once more,
 * however late the next visit comes; the browser writes the page itself. So every case asks first (a copy is kept),
 * changes the page as its owner does, and looks at one answer only: whoever asks twice always gets the new one.
 */

/** Longer than the minute a copy is kept: from here on Next.js answers with the old one once and draws the new one behind it. */
const PAST_THE_MINUTE = 65_000;

const project = (extra: Partial<Block> = {}): Block =>
  ({ id: "p1", type: "project", slug: "werkhalle", title: "Werkhalle", summary: "Ein Satz.", story: { problem: "Warum es sie braucht." }, visible: true, highlight: false, ...extra }) as Block;
const link = (id: string, title: string): Block => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });

async function owner(prefix: string, profile: Partial<BlocksPage["profile"]> = {}, blocks: Block[] = [project()], onboarded = true): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale: "en", onboarded, page: seedPage(username, "en", { displayName: "Mira Okafor", mediaKit: { on: true, intro: "Mira works with brands." }, ...profile }, blocks) });
}

const stored = async (account: RealAccount): Promise<BlocksPage> => {
  const { data, error } = await service().from("sites").select("page").eq("profile_id", account.id).single();
  if (error) throw new Error(error.message);
  return data.page as unknown as BlocksPage;
};
/** Writes the page behind the app's back: nobody is told. */
async function write(account: RealAccount, page: BlocksPage): Promise<void> {
  const { error } = await service().from("sites").update({ page: toJson(page) }).eq("profile_id", account.id);
  if (error) throw new Error(error.message);
}

const text = async (request: APIRequestContext, path: string) => {
  const response = await request.get(path, { maxRedirects: 0 });
  return { status: response.status(), html: await response.text() };
};
/** A share card: its answer, whether it was the kept one, and the picture. */
const card = async (request: APIRequestContext, path: string) => {
  const response = await request.get(`${path}/opengraph-image`);
  return { status: response.status(), from: response.headers()["x-nextjs-cache"], picture: (await response.body()).toString("base64") };
};

/** The page, its project, its kit and the three cards, as one visitor gets them, each asked for once. */
async function visit(request: APIRequestContext, name: string) {
  const [page, work, kit, pageCard, workCard, kitCard] = await Promise.all([
    text(request, `/${name}`),
    text(request, `/${name}/werkhalle`),
    text(request, `/${name}/media-kit`),
    card(request, `/u/${name}`),
    card(request, `/u/${name}/werkhalle`),
    card(request, `/u/${name}/media-kit`),
  ]);
  return { page, work, kit, cards: [pageCard, workCard, kitCard] };
}

/** Where a picture of our Storage stands in the HTML: inside the image optimizer's address. */
const inHtml = (src: string) => encodeURIComponent(src);

/** Edit profile, `change` in its form, Save profile. */
async function editProfile(page: Page, change: (sheet: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.getByRole("button", { name: en.app.editor.editProfile }).first().click();
  const sheet = page.getByRole("dialog", { name: "Profile" });
  await change(sheet);
  await sheet.getByRole("button", { name: "Save profile" }).locator("visible=true").first().click();
}

const WORD = "/api/account/revalidate";
/** Counts what the dashboard tells the server about its public page; `after`: ms from the last confirmed save to the last word. */
function told(page: Page): { bodies: string[]; after: () => number } {
  const bodies: string[] = [];
  let saved = 0;
  let said = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname !== WORD) return;
    bodies.push(request.postData() ?? "");
    said = Date.now();
  });
  page.on("response", (response) => {
    if (response.request().method() === "PATCH" && new URL(response.url()).pathname === "/rest/v1/sites") saved = Date.now();
  });
  return { bodies, after: () => said - saved };
}

/** The server hears each word a moment later than it left: what must wait for its answer is seen waiting. */
const slowWord = (page: Page, ms: number) =>
  page.route(`**${WORD}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fallback();
  });

test.describe("the first visit after a saved change @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack and NEXT_PUBLIC_MANUAL_PUBLISHING=1 (E2E_SUPABASE=1).");
  test.use({ reducedMotion: "reduce" });
  test.beforeEach(async ({ page }) => {
    // A pasted link asks for its title: answered here, so the server fetches nothing from example.com.
    await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  });

  test("a photo and a name changed, then the photo removed: page, project, kit and cards show it, however late the visit @real", async ({ page, request }) => {
    test.setTimeout(300_000);
    const mira = await owner("kept-photo");
    const first = await seedMedia(mira.id);
    await write(mira, { ...(await stored(mira)), profile: { ...(await stored(mira)).profile, avatar: { src: first.url, alt: "Mira" } } });
    const before = await visit(request, mira.username);
    expect(before.page.html).toContain(inHtml(first.url));
    expect(before.work.html).toContain("Mira Okafor");

    await signIn(page, mira.email, "/en/app/editor");
    await page.waitForURL("**/en/app/editor");
    await editProfile(page, async (sheet) => {
      // The name first: the photo takes its description from it.
      await sheet.getByLabel("Name", { exact: true }).first().fill("Mira Lind");
      const chooser = page.waitForEvent("filechooser");
      await sheet.getByRole("button", { name: "Replace Profile photo" }).click();
      await (await chooser).setFiles("src/assets/samples/nour-avatar.jpg");
      await expect.poll(async () => (await sheet.locator("img").first().getAttribute("src")) ?? "", { timeout: 15_000 }).not.toContain(first.path.split("/").at(-1) ?? "");
    });
    await expect.poll(async () => (await stored(mira)).profile.displayName, { timeout: 20_000 }).toBe("Mira Lind");
    const second = (await stored(mira)).profile.avatar.src;
    expect(second).not.toBe(first.url);

    await page.waitForTimeout(PAST_THE_MINUTE);
    const changed = await visit(request, mira.username);
    expect(changed.page.html).toContain(inHtml(second));
    expect(changed.page.html).not.toContain(inHtml(first.url));
    for (const seen of [changed.page, changed.work, changed.kit]) {
      expect(seen.status).toBe(200);
      expect(seen.html).toContain("Mira Lind");
      expect(seen.html).not.toContain("Mira Okafor");
    }
    changed.cards.forEach((drawn, index) => {
      expect(drawn.status).toBe(200);
      expect(drawn.picture === before.cards[index]?.picture, `card ${String(index)}`).toBe(false);
    });

    await editProfile(page, async (sheet) => {
      await sheet.getByRole("button", { name: en.app.form.removeImage, exact: true }).first().click();
    });
    await expect.poll(async () => (await stored(mira)).profile.avatar.src, { timeout: 20_000 }).toBe("none:");
    await page.waitForTimeout(PAST_THE_MINUTE);
    const removed = await visit(request, mira.username);
    expect(removed.page.html).not.toContain(inHtml(second));
    expect(removed.cards[0]?.picture === changed.cards[0]?.picture).toBe(false);
  });

  test("asked for before the welcome flow ends: the page is there the moment its address is offered @real", async ({ page, request }) => {
    const nora = await owner("kept-early", { displayName: "Nora Vale" }, [], false);
    const paths = [`/${nora.username}`, `/u/${nora.username}/opengraph-image`];
    const ask = () => Promise.all(paths.map(async (path) => (await request.get(path)).status()));
    // Twice: the "not found" is kept.
    expect(await ask()).toEqual([404, 404]);
    expect(await ask()).toEqual([404, 404]);

    await signIn(page, nora.email, "/en/app/welcome");
    await page.waitForURL("**/en/app/welcome");
    // The steps themselves, not the choice between them and the AI.
    await page.goto("/en/app/welcome?manual=1");
    await slowWord(page, 1_500);
    const footer = page.locator("footer");
    await page.getByRole("radio", { name: new RegExp(`^${en.app.welcome.kinds.other.label}`) }).check({ force: true });
    for (const step of ["you", "look", "links"] as const) {
      await footer.getByRole("button", { name: en.app.welcome.continue, exact: true }).click();
      await expect(page.locator("[aria-current=step]")).toHaveText(en.app.welcome.steps[step].short);
    }
    await page.locator("#welcome-links textarea").fill("https://example.com/first-song");
    await footer.getByRole("button", { name: en.app.welcome.finish, exact: true }).click();
    // The page is being made: Back would be undone a moment later, so it does nothing.
    await footer.getByRole("button", { name: en.app.welcome.back, exact: true }).click();
    await expect(page.locator("[aria-current=step]")).toHaveText(en.app.welcome.steps.links.short);
    await expect(page.locator("#main").getByRole("button", { name: en.app.share.copy, exact: true })).toBeVisible({ timeout: 15_000 });
    // The first visit, right now, with what the flow put on the page.
    const seen = await text(request, `/${nora.username}`);
    expect(seen.status).toBe(200);
    expect(seen.html).toContain("https://example.com/first-song");
    expect((await request.get(`/u/${nora.username}/opengraph-image`)).status()).toBe(200);
  });

  test("the welcome flow skipped: the page is there when the dashboard opens @real", async ({ page, request }) => {
    const nora = await owner("kept-skip", { displayName: "Nora Vale" }, [], false);
    expect((await request.get(`/${nora.username}`)).status()).toBe(404);
    expect((await request.get(`/${nora.username}`)).status()).toBe(404);
    await signIn(page, nora.email, "/en/app/welcome");
    await slowWord(page, 1_500);
    const skip = page.getByRole("button", { name: en.app.welcome.skip });
    await skip.click();
    // The button that was pressed waits for the server, not the one beside it.
    await expect(skip).toHaveAttribute("aria-busy", "true");
    await expect(page.locator("footer [aria-busy]")).toHaveCount(0);
    await page.waitForURL("**/en/app");
    expect((await request.get(`/${nora.username}`)).status()).toBe(200);
  });

  test("on the way to the own page and to the media kit, a change is told at once, not after a quiet moment @real", async ({ page, request }) => {
    test.setTimeout(120_000);
    const ida = await owner("kept-look");
    await visit(request, ida.username);
    await signIn(page, ida.email, "/en/app/editor");
    await page.waitForURL("**/en/app/editor");
    const seen = told(page);
    await editProfile(page, (sheet) => sheet.getByLabel("Name", { exact: true }).first().fill("Ida Now"));
    await page.locator('a[href$="/app/preview"]').locator("visible=true").first().click();
    await page.waitForURL("**/en/app/preview");
    await expect.poll(() => seen.bodies.length).toBe(1);
    // Three seconds after the save without this way.
    expect(seen.after()).toBeLessThan(2_500);
    await expect.poll(async () => (await text(request, `/${ida.username}`)).html).toContain("Ida Now");

    await page.goto("/en/app/media-kit");
    await page.getByLabel(en.app.mediaKit.intro.label, { exact: true }).fill("Ida writes for brands.");
    await page.locator('a[href$="/app/preview/media-kit"]').locator("visible=true").first().click();
    await page.waitForURL("**/en/app/preview/media-kit");
    await expect.poll(() => seen.bodies.length).toBe(2);
    expect(seen.after()).toBeLessThan(2_500);
    await expect.poll(async () => (await text(request, `/${ida.username}/media-kit`)).html).toContain("Ida writes for brands.");
  });

  test("the session was ended on another device: the open dashboard still saves, and visitors get it @real", async ({ page, request }) => {
    const tom = await owner("kept-ended", {}, [link("old", "The old link"), link("other", "The other link")]);
    expect((await text(request, `/${tom.username}`)).html).toContain("The old link");
    await signIn(page, tom.email, "/en/app/editor");
    await page.waitForURL("**/en/app/editor");
    const off = page.getByRole("switch", { name: en.app.editor.visible.replace("{title}", "The old link") });
    await expect(off).toBeVisible();
    expect((await (await clientAs(tom.email)).auth.signOut({ scope: "others" })).error).toBeNull();
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === WORD);
    await off.click();
    expect((await answered).status()).toBe(200);
    expect((await stored(tom)).blocks.find((block) => block.id === "old")?.visible).toBe(false);
    const shown = await text(request, `/${tom.username}`);
    expect(shown.html).toContain("The other link");
    expect(shown.html).not.toContain("The old link");
  });

  test("published by hand: a saved change shows nowhere and tells nobody, a published block switched off is gone @real", async ({ page, request }) => {
    test.setTimeout(180_000);
    const pia = await owner("kept-hand", {}, [project(), link("shop", "The old shop")]);
    await seedRelease(pia.id);
    const before = await visit(request, pia.username);
    expect(before.page.html).toContain("The old shop");
    await signIn(page, pia.email, "/en/app/editor");
    await page.waitForURL("**/en/app/editor");
    const seen = told(page);
    await editProfile(page, (sheet) => sheet.getByLabel("Name", { exact: true }).first().fill("Pia Private"));
    await expect.poll(async () => (await stored(pia)).profile.displayName, { timeout: 20_000 }).toBe("Pia Private");
    await page.waitForTimeout(8_000);
    expect(seen.bodies).toEqual([]);
    const after = await visit(request, pia.username);
    for (const shown of [after.page, after.work, after.kit]) expect(shown.html).not.toContain("Pia Private");
    expect(after.cards).toEqual(before.cards.map((drawn) => ({ ...drawn, from: "HIT" })));

    // ADR 0098: a hide wins at once, also over the kept copy.
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === WORD);
    await page.getByRole("switch", { name: en.app.editor.visible.replace("{title}", "The old shop") }).click();
    expect((await answered).status()).toBe(200);
    const hidden = await text(request, `/${pia.username}`);
    expect(hidden.html).not.toContain("The old shop");
    expect(hidden.html).not.toContain("Pia Private");
  });

  test("a tab left right after the change: the server is told as the tab goes @real", async ({ browser, baseURL, request }) => {
    const lou = await owner("kept-left", {}, [link("old", "The old link"), link("other", "The other link")]);
    expect((await text(request, `/${lou.username}`)).html).toContain("The old link");
    // A context of its own: what `test` puts on every request (./real.ts) would end with the page.
    const context = await browser.newContext({ baseURL: baseURL ?? "", locale: "en-US", reducedMotion: "reduce" });
    const page = await context.newPage();
    await signIn(page, lou.email, "/en/app/editor");
    await page.waitForURL("**/en/app/editor");
    await page.getByRole("switch", { name: en.app.editor.visible.replace("{title}", "The old link") }).click();
    await page.goto("about:blank");
    await expect.poll(async () => (await stored(lou)).blocks.find((block) => block.id === "old")?.visible, { timeout: 20_000 }).toBe(false);
    // The save and the word of it left side by side: the server drops the copies again a moment later.
    await page.waitForTimeout(8_000);
    const seen = await text(request, `/${lou.username}`);
    expect(seen.html).toContain("The other link");
    expect(seen.html).not.toContain("The old link");
    await context.close();
  });

  test("the word drops a removed project's address, a renamed one's and the kit, and never somebody else's page @real", async ({ request }) => {
    const mira = await owner("kept-word", {}, [project(), project({ id: "p2", slug: "turm", title: "Turm" })]);
    const other = await owner("kept-other");
    const at = (path: string) => text(request, `/${mira.username}/${path}`);
    expect([(await at("werkhalle")).status, (await at("turm")).status, (await at("media-kit")).status, (await at("neu")).status]).toEqual([200, 200, 200, 404]);
    const theirs = await card(request, `/u/${other.username}`);
    // Renamed, removed, and the kit switched off: written past the app, then told as the dashboard tells it.
    await write(mira, seedPage(mira.username, "en", { displayName: "Mira Okafor" }, [project({ slug: "neu", was: ["werkhalle"] })]));
    const headers = { Authorization: `Bearer ${await tokenOf(await clientAs(mira.email))}` };
    const answer = await request.post(WORD, { headers, data: { previous: other.username } });
    expect(answer.status()).toBe(200);
    expect([(await at("werkhalle")).status, (await at("turm")).status, (await at("media-kit")).status, (await at("neu")).status]).toEqual([307, 404, 404, 200]);
    // Somebody else's address goes with nobody's word but their own.
    expect(await card(request, `/u/${other.username}`)).toEqual({ ...theirs, from: "HIT" });
  });
});
