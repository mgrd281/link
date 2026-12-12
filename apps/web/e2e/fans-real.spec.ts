import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import type { Block } from "@linkyo/blocks";
import type { Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { createRealAccount, expect, readCapturedMail, realEnabled, seedPage, service, signIn, test, uniqueName, type CapturedMail, type RealAccount } from "./real";

/**
 * The fan list with real accounts (ADR 0122): the local stack, the app's own routes and the capture mailbox. Run with
 * the real-mode environment and e-mail written to files:
 *
 *   E2E_SUPABASE=1 E2E_MOCKS=1 EMAIL_TRANSPORT=capture EMAIL_CAPTURE_DIR=$PWD/.mail \
 *     npx playwright test e2e/fans-real.spec.ts --grep @real --project desktop
 *
 * (LINKYO_FANS is "on" in tests, playwright.config.ts; the build and `next start` need the same EMAIL_TRANSPORT.)
 *
 * 1. The whole way: a visitor signs up on a real page (with JavaScript), the captured e-mail's link opens the
 *    confirmation page, one click confirms; the owner sees the address on the Fans screen and exports it as CSV; the
 *    e-mail's unsubscribe link removes the address at once (the row keeps none), and the owner's numbers follow.
 * 2. Without JavaScript: the plain form answers with the "check your inbox" page and the same e-mail.
 * 3. No enumeration and no bots: the same address again answers "sent" without a second e-mail; a filled-in trap field
 *    answers "sent" and stores nothing.
 * 4. An Arabic page: the form, its consent sentence and the creator page's privacy section in Arabic, the e-mail in
 *    Arabic, the confirmation page mirrored, axe on both.
 * 5. A page whose legal notice is incomplete shows no form, and its sign-ups are refused.
 */

const FANS = (process.env.LINKYO_FANS ?? "on") === "on" && (process.env.EMAIL_TRANSPORT ?? "").trim() === "capture";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const LEGAL = { name: "Mira Okafor", address: "Musterstraße 1, 10115 Berlin", email: "", phone: "" };
const BLOCK_TITLE = "Als Erste wissen";

const news = (title = BLOCK_TITLE): Block => ({
  id: "news",
  type: "newsletter",
  title,
  description: "Neue Songs zuerst, einmal im Monat.",
  button: "Dabei sein",
  visible: true,
  highlight: false,
});

/** A real creator with a complete legal notice and a sign-up block. */
async function creator(prefix: string, locale: "de" | "ar", legal = true): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({
    email,
    username,
    locale,
    onboarded: true,
    page: seedPage(username, locale, { displayName: "Mira Okafor" }, [news(locale === "ar" ? "كن أول من يعرف" : BLOCK_TITLE)]),
    legal: legal ? { ...LEGAL, email } : { name: "", address: "", email, phone: "" },
  });
}

/** The e-mails to `to` of this kind, once at least `count` arrived. */
async function mails(to: string, count = 1): Promise<CapturedMail[]> {
  await expect.poll(async () => (await readCapturedMail({ to, tag: "fan-confirm" })).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(count);
  return readCapturedMail({ to, tag: "fan-confirm" });
}

/** A link of the e-mail as a path on the app (the e-mail carries the site's origin). */
function linkIn(mail: CapturedMail, kind: "confirm" | "unsubscribe"): string {
  const found = new RegExp(String.raw`https?://[^\s"]+/(?:de|en|ar)/fans/${kind}\?t=[A-Za-z0-9_-]{43}`).exec(mail.text)?.[0];
  if (!found) throw new Error(`no ${kind} link in ${mail.file}`);
  const url = new URL(found);
  return `${url.pathname}${url.search}`;
}

async function rows(profileId: string) {
  const { data, error } = await service()
    .from("fan_subscribers")
    .select("email, status, source_block, locale, consent_version, consent_hash, confirm_hash, unsubscribe_hash, confirmed_at")
    .eq("profile_id", profileId);
  if (error) throw new Error(error.message);
  return data;
}

async function axe(page: Page, label: string) {
  // A transition still running (the dock fading in after a scroll) is measured mid-fade as low contrast: wait for the
  // finite ones to end first. Endless animations never do and are left out.
  await expect
    .poll(() =>
      page.evaluate(
        () => document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0);
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`),
    label,
  ).toEqual([]);
}

/** Signs up on the page with JavaScript and waits for the form's answer. */
async function signUp(page: Page, username: string, email: string) {
  await page.goto(`/${username}`);
  await page.waitForLoadState("networkidle");
  const form = page.locator("form[data-fan-form]");
  await form.scrollIntoViewIfNeeded();
  await form.locator('input[name="email"]').fill(email);
  await form.locator('button[type="submit"]').click();
  return page.locator("[data-newsletter-sent]");
}

test.describe("the fan list @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
  test.skip(!FANS, "Needs the fan list on: LINKYO_FANS=on (the tests' default) and EMAIL_TRANSPORT=capture.");

  test("a visitor signs up, confirms from the e-mail, the owner sees and exports the address, and the e-mail's link removes it @real", async ({ page, context, browser, baseURL, tag }) => {
    const owner = await creator("fans-way", "de");
    const fan = `fan-${tag}@example.com`;

    // The form: the block's words, the consent sentence naming the creator, the privacy section it links to; no cookie.
    await page.goto(`/${owner.username}`);
    const form = page.locator("form[data-fan-form]");
    await expect(form.locator('button[type="submit"]')).toContainText("Dabei sein");
    await expect(form).toContainText("Deine Adresse geht an Mira Okafor, für Neuigkeiten per E-Mail");
    await expect(form.getByRole("link", { name: de.creator.fans.privacyLink })).toHaveAttribute("href", "#fan-privacy");
    const privacy = page.locator("#fan-privacy");
    await expect(privacy).toContainText(de.creator.fans.privacy.title);
    await expect(privacy).toContainText("Verantwortlich für die Fan-Liste ist Mira Okafor");
    await expect(privacy.getByRole("link", { name: de.creator.fans.privacy.more })).toHaveAttribute("href", /\/de\/datenschutz#fan-list$/);

    const sent = await signUp(page, owner.username, fan.toUpperCase());
    await expect(sent).toHaveAttribute("role", "status");
    await expect(sent).toContainText(de.creator.fans.sentTitle);
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => window.localStorage.length + window.sessionStorage.length)).toBe(0);

    // A pending row: the address in lower case, the consent's version and hash, the links only as hashes.
    const [mail] = await mails(fan);
    if (!mail) throw new Error("no e-mail");
    expect(mail.locale).toBe("de");
    expect(mail.subject).toBe("Bitte bestätigen: Neuigkeiten von Mira Okafor");
    // From Linkyo's address, under the creator's name (the capture file holds the whole message).
    expect((mail as CapturedMail & { fromName?: string }).fromName).toBe("Mira Okafor über Linkyo");
    const confirmPath = linkIn(mail, "confirm");
    const unsubscribePath = linkIn(mail, "unsubscribe");
    const token = new URL(confirmPath, "http://x").searchParams.get("t") ?? "";
    const [pending] = await rows(owner.id);
    expect(pending).toMatchObject({ email: fan, status: "pending", source_block: "news", locale: "de", confirmed_at: null });
    expect(pending?.consent_version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(pending?.consent_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(pending)).not.toContain(token);

    // The e-mail's link only opens the page (a mail scanner confirms nothing); the button confirms.
    await page.goto(confirmPath);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.fans.confirm.pending.title);
    expect((await rows(owner.id))[0]?.status).toBe("pending");
    await axe(page, "confirmation page");
    await page.getByRole("button", { name: de.fans.confirm.pending.action }).click();
    await expect(page.locator('[data-fan-state="confirmed"]')).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.fans.confirm.confirmed.title);
    expect((await rows(owner.id))[0]?.status).toBe("confirmed");

    // The owner: the address on the Fans screen, the CSV with it and the block's title.
    const ownerContext = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3100" });
    const ownerPage = await ownerContext.newPage();
    await signIn(ownerPage, owner.email, "/de/app/fans");
    await ownerPage.waitForURL("**/de/app/fans");
    await expect(ownerPage.getByText(fan)).toBeVisible();
    await expect(ownerPage.locator("[data-fans-sample]")).toHaveCount(0);
    const [download] = await Promise.all([ownerPage.waitForEvent("download"), ownerPage.getByRole("button", { name: de.app.fans.csv.action }).click()]);
    const csv = await readFile(await download.path(), "utf8");
    expect(csv).toContain(`"${fan}"`);
    expect(csv).toContain(`"${BLOCK_TITLE}"`);
    await axe(ownerPage, "Fans screen");

    // Unsubscribing from the e-mail: a page that asks once, then the address is gone from the row.
    await page.goto(unsubscribePath);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.fans.unsubscribe.listed.title);
    await page.getByRole("button", { name: de.fans.unsubscribe.listed.action }).click();
    await expect(page.locator('[data-fan-state="unsubscribed"]')).toBeVisible();
    const [left] = await rows(owner.id);
    expect(left).toMatchObject({ email: null, status: "unsubscribed", confirm_hash: null });

    await ownerPage.reload();
    await expect(ownerPage.getByText(fan)).toHaveCount(0);
    await expect(ownerPage.getByText(de.app.fans.empty.title)).toBeVisible();
    await ownerContext.close();
  });

  test("the plain form without JavaScript answers with the inbox page and sends the same e-mail @real", async ({ browser, baseURL, ip, tag }) => {
    const owner = await creator("fans-nojs", "de");
    const fan = `nojs-${tag}@example.com`;
    const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3100", javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": ip } });
    const page = await context.newPage();
    await page.goto(`/${owner.username}`);
    const form = page.locator("form[data-fan-form]");
    await form.locator('input[name="email"]').fill(fan);
    await form.locator('button[type="submit"]').click();
    await page.waitForURL("**/de/fans/sent?state=sent**");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.fans.sent.sent.title);
    await expect(page.getByRole("link", { name: de.fans.back })).toHaveAttribute("href", `/${owner.username}`);
    expect(await context.cookies()).toEqual([]);
    // axe is a script: it checks the same page in a context with JavaScript (with scripts off it never finishes).
    const checking = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3100", javaScriptEnabled: true });
    const checked = await checking.newPage();
    await checked.goto(page.url());
    await axe(checked, "inbox page");
    await checking.close();
    expect(await mails(fan)).toHaveLength(1);
    await context.close();
  });

  test("the same address again answers 'sent' without a second e-mail, and a filled-in trap stores nothing @real", async ({ page, tag }) => {
    const owner = await creator("fans-again", "de");
    const fan = `again-${tag}@example.com`;
    await expect(await signUp(page, owner.username, fan)).toBeVisible();
    await mails(fan);
    await expect(await signUp(page, owner.username, fan)).toBeVisible();
    // Give a second e-mail time to arrive if one were sent.
    await page.waitForTimeout(1500);
    expect(await readCapturedMail({ to: fan, tag: "fan-confirm" })).toHaveLength(1);

    const bot = `bot-${tag}@example.com`;
    const answer = await page.request.post("/api/fans/subscribe", { data: { page: owner.username, block: "news", email: bot, locale: "de", website: "https://spam.example" } });
    expect(answer.status()).toBe(200);
    expect(await answer.json()).toEqual({ state: "sent" });
    expect((await rows(owner.id)).map((row) => row.email)).toEqual([fan]);
    expect(await readCapturedMail({ to: bot })).toEqual([]);
  });

  test("an Arabic page: the form, the consent and the privacy section in Arabic, the e-mail too, the confirmation mirrored @real", async ({ page, tag }) => {
    const owner = await creator("fans-ar", "ar");
    const fan = `ar-${tag}@example.com`;
    await page.goto(`/${owner.username}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const form = page.locator("form[data-fan-form]");
    await expect(form.getByRole("link", { name: ar.creator.fans.privacyLink })).toBeVisible();
    await expect(page.locator("#fan-privacy")).toContainText(ar.creator.fans.privacy.title);
    await expect(form.locator("bdi").filter({ hasText: "Mira Okafor" }).first()).toBeVisible();
    await page.locator("#fan-privacy").scrollIntoViewIfNeeded();
    await axe(page, "Arabic page with the form");
    await expect(await signUp(page, owner.username, fan)).toContainText(ar.creator.fans.sentTitle);
    const [mail] = await mails(fan);
    if (!mail) throw new Error("no e-mail");
    expect(mail.locale).toBe("ar");
    expect(mail.html).toContain('dir="rtl"');
    await page.goto(linkIn(mail, "confirm"));
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ar.fans.confirm.pending.title);
    await axe(page, "Arabic confirmation page");
  });

  test("a page whose legal notice is incomplete shows no form and refuses sign-ups @real", async ({ page, tag }) => {
    const owner = await creator("fans-nolegal", "de", false);
    await page.goto(`/${owner.username}`);
    await expect(page.locator("form[data-fan-form]")).toHaveCount(0);
    await expect(page.locator("#fan-privacy")).toHaveCount(0);
    const answer = await page.request.post("/api/fans/subscribe", { data: { page: owner.username, block: "news", email: `nolegal-${tag}@example.com`, locale: "de" } });
    expect(answer.status()).toBe(409);
    expect(await answer.json()).toEqual({ state: "unavailable" });
    expect(await rows(owner.id)).toEqual([]);
  });
});
