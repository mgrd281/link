import AxeBuilder from "@axe-core/playwright";

import { sitePath } from "../src/i18n/pathnames";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { expect, readCapturedMail, realEnabled, test, uniqueName } from "./real";

/**
 * The contact form where e-mails go out (D3.9, ADR 0131). The form is part of the page when the site was built with a
 * transport: the bookings job (EMAIL_TRANSPORT=capture for the build and the run); elsewhere these tests skip and
 * site-pages-app.spec.ts and production-shape.spec.ts hold that there is no form.
 */
const MESSAGES = { de, en, ar } as const;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** The field no person sees (contact-form.tsx). */
const HIDDEN = 'input[name="more"]';

test.skip(!realEnabled, "Needs the local stack (E2E_SUPABASE=1).");

for (const locale of ["de", "en", "ar"] as const) {
  test(`${locale}: what is missing is said at the field, then the message goes out once, with the sender to reply to @real`, async ({ page }) => {
    const words = MESSAGES[locale].contact;
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`/${locale}${sitePath(locale, "/kontakt")}`);
    const form = page.locator("[data-contact-form]");
    test.skip((await form.count()) === 0, "This build sends no e-mails, so the page has no form.");
    await page.waitForLoadState("networkidle");
    await expect(form.locator(HIDDEN)).toBeHidden();
    await form.getByRole("button", { name: words.form.submit }).click();
    const email = form.getByLabel(words.form.email);
    await expect(email).toBeFocused();
    await expect(form.getByText(words.errors.email)).toBeVisible();
    const found = await new AxeBuilder({ page }).include("main").withTags(WCAG).analyze();
    expect(found.violations.map((violation) => violation.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const sender = uniqueName(`contact-${locale}`).email;
    await email.fill(sender);
    await form.getByLabel(words.form.message).fill("Zeile eins mit <b>Zeichen</b>\nZeile zwei");
    await form.getByRole("button", { name: words.form.submit }).click();
    await expect(page.locator("[data-contact-done]")).toContainText(sender);
    await expect(page.getByRole("heading", { name: words.done.title })).toBeFocused();
    const mine = (await readCapturedMail({ tag: "contact-message" })).filter((mail) => mail.text.includes(sender));
    expect(mine).toHaveLength(1);
    expect(mine[0]?.text).toContain("Zeile eins mit <b>Zeichen</b>\nZeile zwei");
    expect(mine[0]?.html).not.toContain("<b>Zeichen");
    // Nobody can make Linkyo write to an address by typing it here.
    expect(await readCapturedMail({ to: sender })).toEqual([]);
    expect(await page.context().cookies()).toEqual([]);
  });
}

// The form is about as tall as a phone's window, so the field above the button is just partly in view when it is sent.
for (const locale of ["de", "en", "ar"] as const) {
  test(`${locale}: the field that is not right stands below the header, with its label @real`, async ({ page }) => {
    const words = MESSAGES[locale].contact;
    for (const size of [{ width: 320, height: 780 }, { width: 390, height: 664 }, { width: 390, height: 780 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await page.goto(`/${locale}${sitePath(locale, "/kontakt")}`);
      const form = page.locator("[data-contact-form]");
      test.skip((await form.count()) === 0, "This build sends no e-mails, so the page has no form.");
      await page.waitForLoadState("networkidle");
      await form.getByRole("button", { name: words.form.submit }).click();
      const email = form.getByLabel(words.form.email);
      await expect(email).toBeFocused();
      const where = `${size.width} x ${size.height}`;
      const header = await page.locator("header").first().evaluate((element) => element.getBoundingClientRect().bottom);
      const label = await form.locator("label", { hasText: words.form.email }).evaluate((element) => element.getBoundingClientRect().top);
      expect(label, `${where}: the label's top edge, below the header`).toBeGreaterThanOrEqual(header);
      expect((await email.boundingBox())?.y ?? Infinity, `${where}: in the window`).toBeLessThan(size.height);
    }
  });
}

// The tall form becomes a short box while the page keeps its scroll position: on a laptop its title would end up behind the header.
for (const locale of ["de", "en", "ar"] as const) {
  test(`${locale}: "Your message is sent" stands below the header when it takes the focus @real`, async ({ page }) => {
    const words = MESSAGES[locale].contact;
    // What the page does with the answer is looked at here, the route has tests of its own (and 5 messages an hour).
    await page.route("**/api/contact", (route) => route.fulfill({ status: 201, json: { ok: true } }));
    for (const size of [{ width: 1280, height: 720 }, { width: 1440, height: 800 }, { width: 1440, height: 900 }, { width: 360, height: 640 }, { width: 390, height: 664 }]) {
      await page.setViewportSize(size);
      await page.goto(`/${locale}${sitePath(locale, "/kontakt")}`);
      const form = page.locator("[data-contact-form]");
      test.skip((await form.count()) === 0, "This build sends no e-mails, so the page has no form.");
      await page.waitForLoadState("networkidle");
      await form.getByLabel(words.form.email).fill("nora@example.com");
      await form.getByLabel(words.form.message).fill("Eine Frage zu meiner Seite.");
      // As a mouse leaves it: the button at the window's lower edge.
      const send = form.getByRole("button", { name: words.form.submit });
      await send.evaluate((button) => button.scrollIntoView({ block: "end", behavior: "instant" }));
      await send.click();
      const title = page.getByRole("heading", { name: words.done.title });
      await expect(title).toBeFocused();
      const where = `${size.width} x ${size.height}`;
      const header = await page.locator("header").first().evaluate((element) => element.getBoundingClientRect().bottom);
      const box = await title.evaluate((element) => ({ top: element.getBoundingClientRect().top, bottom: element.getBoundingClientRect().bottom }));
      expect(box.top, `${where}: the title's top edge, below the header`).toBeGreaterThanOrEqual(header);
      expect(box.bottom, `${where}: in the window`).toBeLessThanOrEqual(size.height);
    }
  });
}

test("a second Enter while the message is on its way sends no second one @real", async ({ page }) => {
  await page.goto("/de/kontakt");
  const form = page.locator("[data-contact-form]");
  test.skip((await form.count()) === 0, "This build sends no e-mails, so the page has no form.");
  await page.waitForLoadState("networkidle");
  await page.route("**/api/contact", async (route) => {
    await page.waitForTimeout(800);
    await route.continue();
  });
  const sender = uniqueName("contact-twice").email;
  const email = form.getByLabel(de.contact.form.email);
  await form.getByLabel(de.contact.form.message).fill("Eine Frage, einmal gestellt.");
  await email.fill(sender);
  const first = page.waitForRequest("**/api/contact");
  await email.press("Enter");
  await first;
  await email.press("Enter");
  await expect(page.locator("[data-contact-done]")).toContainText(sender);
  await page.waitForTimeout(1_500);
  expect((await readCapturedMail({ tag: "contact-message" })).filter((mail) => mail.text.includes(sender))).toHaveLength(1);
});
