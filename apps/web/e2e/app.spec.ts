import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { enterDemoCode, loginStands } from "./auth";

/**
 * Accounts + dashboard, end to end (demo mode: everything lives in this browser's storage).
 * Runs on desktop and on a phone. Each test starts with an empty browser.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signUp(page: Page, locale = "en") {
  const name = `mila-${unique()}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(`linkyo.app/${name}`)).toBeVisible();
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  return { name, email: `${name}@example.com` };
}

/** Sign up and skip the welcome flow (for tests about the dashboard itself). */
async function signedIn(page: Page, locale = "en") {
  const account = await signUp(page, locale);
  await page.getByRole("button", { name: locale === "ar" ? "لاحقًا" : "Skip for now" }).click();
  await page.waitForURL(`**/${locale}/app`);
  return account;
}

const addButton = (page: Page) => page.getByRole("button", { name: "Add", exact: true }).first();

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length}× — ${v.nodes[0]?.target.join(" ")}`);
}

test.describe("accounts", () => {
  test("the homepage claim leads to sign-up with the address filled in", async ({ page }) => {
    await page.goto("/en");
    const field = page.getByRole("textbox", { name: "Choose your page address" }).first();
    await field.fill("mila-aurel");
    await field.press("Enter");
    await page.waitForURL("**/en/signup?name=mila-aurel");
    // The claimed address comes along as one line; only the email is asked.
    await expect(page.locator("#signup-username")).toHaveCount(0);
    const line = page.locator("[data-claimed-address]");
    await expect(line).toContainText("linkyo.app/mila-aurel");
    // The demo cannot know whether an address is free, so it says nothing about it (D3.5).
    await expect(line.getByRole("status")).toBeEmpty();
  });

  test("the homepage button works with an empty field: sign-up asks for the address later", async ({ page }) => {
    await page.goto("/en");
    await page.locator("#hero-cta").getByRole("button", { name: "Sign up for free" }).click();
    await page.waitForURL("**/en/signup");
    await expect(page.locator("[data-claimed-address]")).toHaveCount(0);
    await expect(page.locator("#signup-email")).toBeVisible();
  });

  test("sign-up asks only for the email; the page address follows the name in the welcome flow", async ({ page }) => {
    await page.goto("/en/signup");
    // Like the sign-up pages people know: the logo, one field, one button. Language and
    // light/dark live on the homepage.
    await expect(page.locator("#signup-username")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Language" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
    const id = unique();
    await page.locator("#signup-email").fill(`solo-${id}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    await page.getByText("Music", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    // The address is suggested from the name as it is typed, and can be changed.
    await page.getByLabel("Your artist name").fill(`Solo ${id}`);
    await expect(page.getByLabel("Your address")).toHaveValue(`solo-${id}`);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Pick a look" })).toBeFocused();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.waitForURL("**/en/app");
    await expect(page.getByText(`linkyo.app/solo-${id}`).filter({ visible: true }).first()).toBeVisible();
  });

  test("sign-up explains what is missing, field by field", async ({ page }) => {
    // A claimed address that cannot be used opens the address field with the reason.
    await page.goto("/en/signup?name=login");
    await expect(page.getByText("This address is reserved for Linkyo.")).toBeVisible();
    await page.locator("#signup-username").fill("mila-ok");
    await page.locator("#signup-email").fill("not-an-email");
    await page.locator("form button[type=submit]").click();
    await expect(page.locator("#signup-email")).toBeFocused();
    await expect(page.getByText("This email address looks incomplete")).toBeVisible();
    // No password anywhere: the next step is a code by email.
    await expect(page.getByLabel(/password/i)).toHaveCount(0);
  });

  test("the code step: six boxes, wrong code explained, other email, new code after a wait", async ({ page }) => {
    const name = `code-${unique()}`;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
    await expect(page.getByText(`We sent a 6\u2011digit code to ${name}@example.com.`)).toBeVisible();
    const field = page.getByLabel("Sign-in code");
    await expect(field).toBeFocused();
    expect(await axe(page)).toEqual([]);
    const shown = (await page.locator("[id$='-demo'] strong").textContent()) ?? "";
    const wrong = shown === "000000" ? "111111" : "000000";
    // Six digits submit by themselves; letters are ignored.
    await field.pressSequentially(`${wrong.slice(0, 3)}a${wrong.slice(3)}`);
    await expect(page.getByText("This code doesn't match.")).toBeVisible();
    await expect(field).toHaveValue("");
    await expect(page.getByRole("button", { name: /New code in \d+ s/ })).toBeDisabled();
    // A different email goes back to the first step, with what was typed kept.
    await page.getByRole("button", { name: "Use a different email" }).click();
    await expect(page.getByText(`linkyo.app/${name}`)).toBeVisible();
    await expect(page.locator("#signup-email")).toBeFocused();
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
  });

  test("sign up → welcome → dashboard, then log out and back in", async ({ page }) => {
    const { name, email } = await signUp(page);
    // Step 1: what the page is for; it picks the template and the questions.
    await expect(page.getByRole("heading", { name: "What describes you best?" })).toBeVisible();
    await page.getByText("Music", { exact: true }).click();
    await expect(page.getByRole("radio", { name: /^Music/ })).toBeChecked();
    await page.getByRole("button", { name: "Continue" }).click();
    // Step 2: who you are, worded for the kind.
    await expect(page.getByRole("heading", { name: "Who's behind the page?" })).toBeFocused();
    await page.getByLabel("Your artist name").fill("Mila Aurel");
    await page.getByLabel("Short bio").fill("DJ and producer from Berlin.");
    await page.getByRole("button", { name: "Continue" }).click();
    // Step 3: look, pre-selected for the kind. The live preview follows the choice.
    await expect(page.getByRole("heading", { name: "Pick a look" })).toBeFocused();
    await expect(page.getByText("Picked for Music")).toBeVisible();
    await page.getByText("Pulse", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    // Step 4: links.
    await page.getByLabel("Instagram").fill("milaaurel");
    await page.getByLabel("Your latest song or video (optional)").fill("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    await expect(page.getByRole("list", { name: "Recognised links" }).getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Create my page" }).click();
    await expect(page.getByRole("heading", { name: "Your page is ready, Mila Aurel" })).toBeVisible();
    await page.getByRole("button", { name: "Go to dashboard" }).click();
    await page.waitForURL("**/en/app");
    await expect(page.getByRole("heading", { name: "Hi Mila Aurel" })).toBeVisible();
    await expect(page.getByText(`linkyo.app/${name}`).filter({ visible: true }).first()).toBeVisible();

    await page.goto("/en/app/editor");
    await expect(page.getByText("3 blocks")).toBeVisible();

    // Log out from the settings screen; the dashboard is guarded.
    await page.goto("/en/app/settings");
    await page.getByRole("button", { name: "Log out" }).last().click();
    await page.waitForURL("**/en/login?next=*");
    await loginStands(page);
    await page.goto("/en/app/design");
    await page.waitForURL("**/en/login?next=%2Fapp%2Fdesign");
    await page.waitForLoadState("networkidle");

    // Signing back in: the email, then the code.
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send code", exact: true }).click();
    await expect(page.getByText(`If there's a Linkyo account for ${email}`)).toBeVisible();
    await enterDemoCode(page);
    // Back where they wanted to go.
    await page.waitForURL("**/en/app/design");
    await expect(page.getByRole("heading", { name: "Design", level: 1 })).toBeVisible();
  });

  test("the links step offers to bring links over from another link page", async ({ page }) => {
    await signUp(page);
    await page.getByText("Music", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Your artist name").fill("Mila Aurel");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    const box = page.getByRole("region", { name: "Already have a link page?" });
    await expect(box).toBeVisible();
    // Only link-in-bio services are read; anything else is explained (no request leaves for it).
    await box.getByLabel("Your current link page").fill("example.com/mila");
    await box.getByRole("button", { name: "Import" }).click();
    await expect(box.getByText("Paste the address of a Beacons, bio.link")).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test("a shop owner gets the shop template and is asked for address, phone and opening hours", async ({ page }) => {
    await signUp(page);
    await page.getByText("Local shop", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Name of your shop").fill("Café Rosa");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Picked for Local shop")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Instagram").fill("cafe.rosa");
    await page.getByLabel("Address").fill("Hauptstraße 5, Berlin");
    await page.getByLabel("Phone").fill("+49 30 123456");
    await page.getByLabel("Opening hours").fill("Mon–Fri 8am–6pm");
    await page.getByRole("button", { name: "Create my page" }).click();
    await expect(page.getByRole("heading", { name: "Your page is ready, Café Rosa" })).toBeVisible();
    await page.getByRole("button", { name: "Keep editing my page" }).click();
    await page.waitForURL("**/en/app/editor");
    await expect(page.getByText("5 blocks")).toBeVisible();
    await expect(page.getByText("Directions: Hauptstraße 5, Berlin").first()).toBeVisible();
    await expect(page.getByText("Call", { exact: true }).first()).toBeVisible();
  });

  test("a link whose sign-in could not finish (/api/auth/confirm: ?link=retry) asks to try again, in de, en and ar", async ({ page }) => {
    // The account could not be read: no session, and never "suspended", which would read as final.
    for (const [locale, m] of [["de", de], ["en", en], ["ar", ar]] as const) {
      await page.goto(`/${locale}/login?link=retry`);
      await expect(page.getByText(m.auth.errors.linkRetry, { exact: true })).toBeVisible();
      await expect(page.getByText(m.auth.errors.suspended, { exact: true })).toHaveCount(0);
    }
    expect(await page.locator("html").getAttribute("dir")).toBe("rtl");
    // The other two words stay as they were.
    await page.goto("/de/login?link=expired");
    await expect(page.getByText(de.auth.errors.linkExpired, { exact: true })).toBeVisible();
    await page.goto("/de/login?link=suspended");
    await expect(page.getByText(de.auth.errors.suspended, { exact: true })).toBeVisible();
  });

  test("old password links lead to sign-in, and an unknown email gets the same answer", async ({ page }) => {
    await page.goto("/en/forgot");
    await page.waitForURL("**/en/login");
    await page.goto("/en/reset-password");
    await page.waitForURL("**/en/login");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Email").fill("nobody-here@example.com");
    await page.getByRole("button", { name: "Send code", exact: true }).click();
    await expect(page.getByText("If there's a Linkyo account for nobody-here@example.com")).toBeVisible();
    // No account, so the demo has no code to show.
    await expect(page.locator("[id$='-demo']")).toHaveCount(0);
  });
});

test.describe("dashboard", () => {
  test("a picture to post: story and feed formats in the page's look, downloadable", async ({ page }) => {
    await signedIn(page);
    await page.getByRole("button", { name: "Image for story & post" }).click();
    const sheet = page.getByRole("dialog", { name: "Your image to share" });
    const download = sheet.getByRole("button", { name: "Download" });
    await expect(download).toBeEnabled();
    const size = () => sheet.locator("canvas").evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height]);
    expect(await size()).toEqual([1080, 1920]);
    await sheet.getByRole("radio", { name: "Post · 4:5" }).click();
    await expect.poll(size).toEqual([1080, 1350]);
    const saved = page.waitForEvent("download");
    await download.click();
    expect((await saved).suggestedFilename()).toMatch(/^linkyo-.+-post\.png$/);
    expect(await axe(page)).toEqual([]);
  });

  test("a pasted video gets its real title from the platform, without undo noise", async ({ page }) => {
    // Our server asks the platform (stubbed here); the browser only ever talks to Linkyo.
    await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: { title: "Big Buck Bunny – Short Film", author: "Blender" } }));
    await signedIn(page);
    await page.goto("/en/app/editor");
    await addButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Add to your page" });
    await sheet.getByLabel("Paste a link").fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Big Buck Bunny – Short Film").first()).toBeVisible();
    // One undo removes the video itself (the filled-in title is not a step of its own).
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.getByText("Big Buck Bunny – Short Film")).toHaveCount(0);
  });

  test("on a phone the Add sheet slides up and closes when pulled down; a short pull springs back", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phones only: wide screens get a side panel");
    await signedIn(page);
    await page.goto("/en/app/editor");
    const sheet = page.getByRole("dialog", { name: "Add to your page" });
    const pull = async (distance: number) => {
      const box = await sheet.getByRole("heading", { name: "Add to your page" }).boundingBox();
      if (!box) throw new Error("no sheet title");
      await page.mouse.move(box.x + 8, box.y + 4);
      await page.mouse.down();
      for (let step = 1; step <= 8; step++) await page.mouse.move(box.x + 8, box.y + 4 + (distance * step) / 8);
      await page.mouse.up();
    };
    // Pull only once the sheet has come to rest: a pull during the slide-in measures a moving title.
    const settled = () => expect.poll(() => sheet.evaluate((element) => element.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);
    await addButton(page).click();
    await expect(sheet).toBeVisible();
    await settled();
    // A short pull is not a decision: the sheet springs back and stays open.
    await pull(40);
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate((element) => getComputedStyle(element).translate)).toMatch(/^(none|0px)$/);
    await settled();
    // Pulled far enough, it slides away and the page is usable again.
    await pull(420);
    await expect(sheet).toBeHidden();
    await expect(addButton(page)).toBeEnabled();
  });

  test("an App Store link becomes an app card with its real name and rating; a GitHub skill gets its install command", async ({ page }) => {
    // Our server asks Apple and GitHub (stubbed here); the browser only ever talks to Linkyo.
    await page.route("**/api/link-metadata**", (route) => {
      const asked = new URL(route.request().url()).searchParams.get("url") ?? "";
      return route.fulfill({
        json: asked.includes("apps.apple.com")
          ? { title: "Fokus Timer", author: "Kreisel Labs", rating: 4.8, category: "Productivity", pricing: "free" }
          : { title: "brand-voice", description: "Writes in your brand's voice.", stars: 2140, language: "Python", license: "MIT", kind: "skill" },
      });
    });
    await signedIn(page);
    await page.goto("/en/app/editor");
    const sheet = page.getByRole("dialog", { name: "Add to your page" });
    for (const link of ["https://apps.apple.com/de/app/fokus-timer/id1234567890", "https://github.com/example-org/agent-skills/tree/main/skills/brand-voice"]) {
      await addButton(page).click();
      await sheet.getByLabel("Paste a link").fill(link);
      await sheet.getByRole("button", { name: "Add", exact: true }).click();
      await expect(sheet).toBeHidden();
      // Adding opens the new block's editor; close it to add the next one.
      const editor = page.getByRole("dialog").first();
      if (await editor.isVisible()) await page.keyboard.press("Escape");
    }
    await expect(page.getByText("Fokus Timer").first()).toBeVisible();
    await expect(page.getByText("Kreisel Labs").first()).toBeVisible();
    await expect(page.getByText("example-org/agent-skills/skills/brand-voice").first()).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/en/app/preview");
    const notice = page.getByRole("region", { name: "Privacy" });
    if (await notice.isVisible()) await notice.getByRole("button", { name: "Always ask" }).click();
    // The only app on the page is its featured app: the official App Store badge leads to it.
    await expect(page.getByRole("link", { name: "Download on the App Store: Fokus Timer" })).toHaveAttribute("href", "https://apps.apple.com/de/app/fokus-timer/id1234567890");
    await expect(page.getByText("Rated 4.8 out of 5")).toBeAttached();
    await expect(page.getByText("npx skills add example-org/agent-skills --skill brand-voice")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy the install command for brand-voice" })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test("View my page: the owner's bar steps aside while the privacy notice is open, then comes back down", async ({ page }) => {
    await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
    await signedIn(page);
    await page.goto("/en/app/editor");
    await addButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Add to your page" });
    await sheet.getByLabel("Paste a link").fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(sheet).toBeHidden();
    await page.goto("/en/app/preview");
    const notice = page.getByRole("region", { name: "Privacy" });
    const bar = page.getByRole("navigation", { name: "Page actions" });
    // The owner's own view leaves the visitor's notice out (audit D-17); its footer link still opens it.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await page.getByRole("button", { name: "Privacy settings" }).click();
    await expect(notice).toBeVisible();
    // Both reachable, neither on top of the other: the bar waits at the top.
    const [noticeBox, barBox] = [await notice.boundingBox(), await bar.boundingBox()];
    expect(noticeBox && barBox && barBox.y + barBox.height <= noticeBox.y).toBe(true);
    await notice.getByRole("button", { name: "Always ask" }).click();
    await expect(notice).toBeHidden();
    // Decided: the bar is back at the bottom.
    const after = await bar.boundingBox();
    const viewport = page.viewportSize();
    expect(after && viewport && after.y > viewport.height / 2).toBe(true);
  });

  test("paste a link from the Add sheet, edit it, see it live, undo a delete", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/editor");
    await expect(page.getByText("Your page is waiting")).toBeVisible();

    await addButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Add to your page" });
    await sheet.getByLabel("Paste a link").fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    await expect(sheet.getByText("Video detected")).toBeVisible();
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText("Video added").first()).toBeVisible();

    // Create a link from scratch: errors first, then a valid one.
    await addButton(page).click();
    await page.getByRole("dialog", { name: "Add to your page" }).getByRole("button", { name: /^Link Any website/ }).click();
    const edit = page.getByRole("dialog", { name: "Add Link" });
    await edit.getByRole("button", { name: "Add to page" }).click();
    await expect(edit.getByText("2 fields need your attention.")).toBeVisible();
    await edit.getByLabel("Title", { exact: true }).fill("Booking & press");
    await edit.getByLabel("Link", { exact: true }).fill("milaaurel.com/booking");
    await edit.getByLabel("Link", { exact: true }).blur();
    await expect(edit.getByLabel("Link", { exact: true })).toHaveValue("https://milaaurel.com/booking");
    await edit.getByRole("button", { name: "Add to page" }).click();
    await expect(edit).toBeHidden();
    await expect(page.getByText("2 blocks")).toBeVisible();

    // Edit in place; the preview shows the draft while typing.
    await page.getByRole("button", { name: "Edit Booking & press (Link)" }).click();
    const editing = page.getByRole("dialog", { name: "Edit Link" });
    await editing.getByLabel("Title", { exact: true }).fill("Book me");
    await editing.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Edit Book me (Link)" })).toBeVisible();

    // Delete is undoable.
    await page.getByRole("button", { name: "More for Book me" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByText("“Book me” deleted").first()).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).first().click();
    await expect(page.getByRole("button", { name: "Edit Book me (Link)" })).toBeVisible();

    // Hidden blocks stay in the list, marked.
    await page.getByRole("switch", { name: "Show Book me on your page" }).click();
    await expect(page.getByText("Hidden").first()).toBeVisible();

    // Everything survives a reload (autosave).
    await expect(page.getByRole("status").filter({ hasText: "Saved" }).first()).toBeAttached();
    await page.reload();
    await expect(page.getByRole("button", { name: "Edit Book me (Link)" })).toBeVisible();
  });

  test("design changes the live page and can be undone", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/design");
    await page.getByText("Daylight", { exact: true }).click();
    await expect(page.getByText("Daylight applied").first()).toBeVisible();
    // Button styles sit in the "Buttons" tab of "Customize".
    await page.getByRole("tab", { name: "Buttons" }).click();
    await page.getByText("Outline", { exact: true }).click();
    await expect(page.getByRole("radio", { name: "Outline" })).toBeChecked();
    await page.getByRole("button", { name: "Reset to template" }).click();
    await expect(page.getByRole("radio", { name: "Soft", exact: true })).toBeChecked();
  });

  test("settings: address change and legal notice persist", async ({ page }) => {
    const { name } = await signedIn(page);
    // The address has its own pane; changing it is confirmed first, because the old one stops working.
    await page.goto("/en/app/settings/address");
    const address = page.getByLabel("Address", { exact: true });
    await address.fill(`${name}-studio`);
    await expect(page.getByText(`linkyo.app/${name}-studio is available`)).toBeVisible();
    await page.getByRole("button", { name: "Change address" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText(`linkyo.app/${name} will stop working`)).toBeVisible();
    await confirm.getByRole("button", { name: "Change address" }).click();
    await expect(page.getByText(`Your page is now at linkyo.app/${name}-studio`).first()).toBeVisible();
    await page.goto("/en/app/settings/legal");
    await page.getByLabel("Full name or company").fill("Mila Aurel");
    await page.getByLabel("Address for service").fill("Musterstraße 1, 10115 Berlin");
    await page.getByRole("button", { name: "Save legal notice" }).click();
    await expect(page.getByText("Legal notice saved").first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Full name or company")).toHaveValue("Mila Aurel");
    // The list shows each setting's current value; on a laptop only with the section panel folded, which else has the row.
    await page.addInitScript(() => window.localStorage.setItem("linkyo.navPanel", "folded"));
    await page.goto("/en/app/settings");
    await expect(page.getByText(`linkyo.app/${name}-studio`).filter({ visible: true }).first()).toBeVisible();
  });

  test("analytics reads every day by keyboard and offers a table", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/analytics");
    await expect(page.getByText("Sample data").first()).toBeVisible();
    const chart = page.getByRole("slider", { name: /Views per day/ });
    await chart.focus();
    await page.keyboard.press("Home");
    await expect(chart).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("ArrowRight");
    await expect(chart).toHaveAttribute("aria-valuenow", "2");
    await page.getByRole("radio", { name: "7 days" }).click();
    await page.getByText("Show as table").click();
    // The numbers behind the chart (ChartTable, Stage 3): a region named after what it holds.
    await expect(page.getByRole("region", { name: "Numbers per day" }).getByRole("row")).toHaveCount(8);
  });
});

test.describe("dashboard structure", () => {
  /** The visible link to a place: the sidebar on wide screens, the tab bar on phones. */
  const place = (page: Page, name: string) => page.getByRole("link", { name, exact: true }).locator("visible=true").first();

  test("old links into settings land on the new panes", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/settings#legal");
    await page.waitForURL("**/en/app/settings/legal");
    await expect(page.getByLabel("Full name or company")).toBeVisible();
  });

  test("Back with the Add sheet open closes the sheet instead of leaving it over another screen", async ({ page }) => {
    await signedIn(page);
    await place(page, "Page").click();
    await page.waitForURL("**/en/app/editor");
    await addButton(page).click();
    await expect(page.getByRole("dialog", { name: "Add to your page" })).toBeVisible();
    await page.goBack();
    await page.waitForURL(/\/en\/app$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The live preview beside it holds the creator page's own h1 (inert, so screen readers skip it).
    await expect(page.getByRole("heading", { level: 1, name: /^Hi\b/ })).toBeVisible();
  });

  test("the Add sheet's form step goes back to the types and keeps what was typed", async ({ page }) => {
    await signedIn(page);
    await page.goto("/en/app/editor");
    await addButton(page).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("textbox", { name: "Paste a link" }).fill("notes for later");
    await sheet.locator('[data-type="link"]').click();
    await expect(sheet.getByRole("heading", { name: "Add Link" })).toBeVisible();
    await sheet.getByRole("button", { name: "Back" }).locator("visible=true").first().click();
    await expect(sheet.getByRole("textbox", { name: "Paste a link" })).toHaveValue("notes for later");
  });

  test("the live preview is a picture: a click inside it stays in the dashboard", async ({ page, isMobile }) => {
    test.skip(isMobile, "the preview column shows from 1200 px");
    await signedIn(page);
    await page.goto("/en/app/editor");
    // drafts (ADR 0098): a new account leaves the welcome flow with manual publishing on, so the column is called
    // "Preview of your changes" (app.preview.labelManual), not "Live preview".
    const preview = page.getByRole("complementary", { name: en.app.preview.labelManual });
    const picture = preview.locator("[inert]");
    await expect(picture).toHaveCount(1);
    const box = await picture.boundingBox();
    if (!box) throw new Error("no preview");
    for (const y of [0.2, 0.5, 0.8]) await page.mouse.click(box.x + box.width / 2, box.y + box.height * y);
    await expect(page).toHaveURL(/\/en\/app\/editor$/);
  });

  test("with reduced motion nothing in the dashboard loops", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signedIn(page);
    for (const path of ["", "/editor", "/design", "/settings", "/invite"]) {
      await page.goto(`/en/app${path}`);
      await page.locator("#main").waitFor();
      const loops = await page.evaluate(() => document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity).length);
      expect(loops, `/en/app${path}`).toBe(0);
    }
  });
});

test.describe("accessibility", () => {
  for (const locale of ["en", "ar"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`axe: dashboard screens and sheets (${locale}, ${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await signUp(page, locale);
        expect(await axe(page)).toEqual([]);
        await page.getByRole("button", { name: locale === "ar" ? "لاحقًا" : "Skip for now" }).click();
        await page.waitForURL(`**/${locale}/app`);
        for (const path of ["", "/editor", "/design", "/analytics", "/settings", "/settings/account", "/settings/address", "/settings/legal", "/invite", "/preview"]) {
          await page.goto(`/${locale}/app${path}`);
          await page.locator("#main, .poster-scope").first().waitFor();
          // Cards of Home fade in, with less motion too: measured in the middle of it, their words are pale. What moves
          // with the scroll has another timeline and never ends.
          await expect
            .poll(() => page.evaluate(() => document.getAnimations().filter((one) => one.timeline === document.timeline && one.playState === "running" && one.effect?.getComputedTiming().iterations !== Infinity).length))
            .toBe(0);
          expect(await axe(page), `/${locale}/app${path}`).toEqual([]);
        }
        await page.goto(`/${locale}/app/editor`);
        await addButton(page).or(page.getByRole("button", { name: "إضافة", exact: true }).first()).first().click();
        await page.getByRole("dialog").waitFor();
        expect(await axe(page), "add sheet").toEqual([]);
        // By type, not by position: the tiles' order follows the kind of page.
        await page.getByRole("dialog").locator('[data-type="video"]').click();
        await page.getByRole("dialog").waitFor();
        expect(await axe(page), "edit sheet").toEqual([]);
      });
    }
  }
});

test.describe("private previews", () => {
  for (const [locale, label, cta] of [
    ["de", "Vorschau für Nizar", "Sichern"],
    ["ar", "معاينة لـ نزار", "هذه صفحتي"],
  ] as const) {
    test(`are labelled, not indexed and lead to sign-up (${locale})`, async ({ page }) => {
      await page.goto(`/${locale}/p/nizar`);
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
      // The badge is explained in the label: the check mark appears once he confirms the page (ADR 0094, item 46).
      await expect(page.getByRole("heading", { level: 1 }).getByRole("img")).toBeVisible();
      await expect(page.getByRole("complementary").first()).toContainText(locale === "de" ? "Das Häkchen erscheint, sobald Nizar bestätigt" : "تظهر علامة التوثيق بعد أن يؤكد نزار");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      // The claim bar slides in once the portrait has scrolled away.
      await page.mouse.wheel(0, 2000);
      await expect(page.getByRole("link", { name: cta })).toHaveAttribute("href", `/${locale}/signup?name=nizarals9&invite=nizar`);
      expect(await axe(page)).toEqual([]);
    });
  }

  test("the example page for journalists is labelled and starts sign-up with the journalist template", async ({ page }) => {
    await page.goto("/en/p/journalist");
    await expect(page.getByText("Example · Journalist", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Lea Hartmann");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    expect(await axe(page)).toEqual([]);
    await page.mouse.wheel(0, 2000);
    const cta = page.getByRole("link", { name: "Sign up for free" });
    await expect(cta).toHaveAttribute("href", "/en/signup?kind=journalist&look=journalist");
    await cta.click();
    await page.waitForURL("**/en/signup?kind=journalist&look=journalist");
    await page.waitForLoadState("networkidle");
    const name = `press-${unique()}`;
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    // The kind is already chosen; the next steps ask what a journalist needs.
    await expect(page.getByRole("radio", { name: /^Journalist/ })).toBeChecked();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Your name").fill("Sam Reporter");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Picked for Journalist")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("Email for requests")).toBeVisible();
    await expect(page.getByLabel("LinkedIn")).toBeVisible();
  });

  test("pages with players show a privacy notice near their videos, in the page's own colors; the choice is kept", async ({ page }) => {
    await page.goto("/de/p/nizar");
    const notice = page.getByRole("region", { name: "Datenschutz" });
    // Never at load (audit item 49, ADR 0094): it comes once the visitor scrolls near the videos.
    await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
    await page.getByRole("button", { name: /^Video von YouTube abspielen: / }).first().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 64);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Kein Tracking, keine Cookies");
    await expect(notice).toContainText("YouTube");
    expect(await axe(page)).toEqual([]);
    // The two choices look alike: the creator's strong line round each, no fill on either.
    const allow = notice.getByRole("button", { name: "YouTube erlauben" });
    const ask = notice.getByRole("button", { name: "Immer fragen" });
    const line = await page.locator(".poster-scope").evaluate((element) => getComputedStyle(element).getPropertyValue("--creator-line-strong").trim());
    const probe = await page.evaluate((color) => {
      const element = document.createElement("i");
      element.style.color = color;
      document.body.append(element);
      const value = getComputedStyle(element).color;
      element.remove();
      return value;
    }, line);
    for (const choice of [allow, ask]) {
      expect(await choice.evaluate((element) => getComputedStyle(element).borderTopColor)).toBe(probe);
      expect(await choice.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    }
    await allow.click();
    await expect(notice).toBeHidden();
    await page.reload();
    await page.getByRole("button", { name: /^Video von YouTube abspielen: / }).first().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 64);
    await expect(page.getByText("Kein Tracking, keine Cookies")).toBeHidden();
    // It can always be changed from the footer, also per category in the settings.
    await page.getByRole("button", { name: "Datenschutz-Einstellungen" }).click();
    const again = page.getByRole("region", { name: "Datenschutz" });
    await expect(again).toBeVisible();
    await again.getByRole("button", { name: "Einstellungen", exact: true }).click();
    const media = again.getByRole("switch", { name: "Externe Medien" });
    await expect(media).toHaveAttribute("aria-checked", "true");
    await media.click();
    expect(await axe(page)).toEqual([]);
    await again.getByRole("button", { name: "Auswahl speichern" }).click();
    await expect(again).toBeHidden();
    expect(await page.evaluate(() => window.localStorage.getItem("linkyo.privacy.v1"))).toBe("essential");
  });

  test("the Linkyo bar slides in once the hero has scrolled away, and can be closed", async ({ page }) => {
    await page.goto("/en/p/journalist");
    const cta = page.getByRole("link", { name: "Sign up for free" });
    await expect(cta).toBeHidden();
    await page.mouse.wheel(0, 900);
    await expect(cta).toBeVisible();
    await page.getByRole("button", { name: "Close bar" }).click();
    await expect(cta).toBeHidden();
    // Closed for the rest of the visit.
    await page.reload();
    await page.mouse.wheel(0, 900);
    await expect(page.getByRole("heading", { name: "Latest investigations" })).toBeVisible();
    await expect(cta).toBeHidden();
  });

  test("newsletter sign-up on an example says that nothing was sent, and sends nothing", async ({ page }) => {
    await page.goto("/en/p/journalist");
    // The form submits through React: wait until the page is hydrated (flaky under full-suite load).
    await page.waitForLoadState("networkidle");
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") posts.push(`${request.method()} ${request.url()}`);
    });
    const form = page.getByRole("region", { name: "Investigations newsletter, every Friday" });
    await form.getByLabel("Your email").fill("reader@example.com");
    await form.getByRole("button", { name: "Subscribe" }).click();
    await expect(form.getByRole("status")).toContainText("Just a preview");
    await expect(form.getByRole("status")).toContainText("nothing is sent here");
    await expect(form.getByText("We've sent you an email")).toHaveCount(0);
    expect(posts).toEqual([]);
  });

  test("the earlier long link still leads to the short one", async ({ page }) => {
    await page.goto("/de/p/nizar-m3e8dw");
    await page.waitForURL("**/de/p/nizar");
  });

  test("unknown previews and other languages are not found", async ({ page }) => {
    expect((await page.goto("/de/p/nizar-guess1"))?.status()).toBe(404);
    expect((await page.goto("/en/p/nizar"))?.status()).toBe(404);
  });
});

test.use({ timezoneId: "Europe/Berlin" });

test("live now and the next live: hero pill, visitor's time, calendar reminder", async ({ page }) => {
  await page.goto("/de/p/nizar");
  await expect(page.getByRole("link", { name: "Live auf TikTok" })).toHaveAttribute("href", "https://www.tiktok.com/@nizarals9/live");
  const tonight = page.locator("#live-youtube");
  await expect(tonight).toContainText(/(Heute|Morgen)\s*21:00/);
  const download = page.waitForEvent("download");
  await tonight.getByRole("button", { name: "Erinnern" }).click();
  expect((await download).suggestedFilename()).toBe("live.ics");
});

test.describe("prepared pages for creators", () => {
  test("the invited email signs up into a ready page", async ({ page }) => {
    await page.goto("/de/signup?name=nizarals9&invite=nizar");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Deine Seite ist fertig" })).toBeVisible();
    // The invite reserves the address: it shows as a line, without "Change".
    await expect(page.locator("[data-claimed-address]")).toContainText(/linkyo\.app\/nizarals9\s*Für dich reserviert/);
    await expect(page.getByRole("button", { name: "Ändern" })).toHaveCount(0);
    await page.locator("#signup-email").fill("nezaralsweid4@gmail.com");
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    // No welcome steps: straight to Home, with the page already there.
    await page.waitForURL("**/de/app");
    await expect(page.locator("[data-home-notice=prepared]").getByRole("heading", { name: "Deine Seite ist fertig" })).toBeVisible();
    await expect(page.getByText("linkyo.app/nizarals9").filter({ visible: true }).first()).toBeVisible();
    await page.goto("/de/app/editor");
    await expect(page.getByRole("button", { name: /^Wyli Karizma bearbeiten/ })).toBeVisible();
    // The preview's example states are not part of the real page.
    await page.goto("/de/app/preview");
    await expect(page.getByText("Jetzt live")).toHaveCount(0);
  });

  for (const [locale, words, signIn] of [
    ["de", "Zu dieser Adresse gibt es schon ein Konto.", "Anmelden"],
    ["ar", "يوجد حساب بهذا العنوان بالفعل.", "تسجيل الدخول"],
  ] as const) {
    test(`an invite link opened again when its address has an account leads to the sign-in (${locale})`, async ({ page }) => {
      // The address is held by an account; the demo knows only this browser's, so one is put there. The page itself is
      // taken over already, so the server has none for this e-mail address any more.
      await page.route("**/api/prepared", (route) => route.fulfill({ json: { kind: "none" } }));
      await page.addInitScript(() => {
        const account = { id: "held", email: "held@example.com", username: "nizarals9", createdAt: new Date().toISOString() };
        localStorage.setItem("linkyo.demo.v1", JSON.stringify({ version: 1, accounts: [account], sites: {}, session: null }));
      });
      await page.goto(`/${locale}/signup?name=nizarals9&invite=nizar`);
      await page.waitForLoadState("networkidle");
      await page.locator("#signup-email").fill("invited@example.com");
      await page.locator("form button[type=submit]").click();
      const said = page.locator("form").getByRole("alert").filter({ hasText: words });
      await expect(said).toBeVisible();
      await expect(said).toBeFocused();
      // The address stays in its line, but no longer as one that waits for this person.
      await expect(page.locator("[data-claimed-address]")).toHaveText(/linkyo\.app\/nizarals9\s*$/);
      await expect(page.locator("#signup-username")).toHaveCount(0);
      await expect(page.getByRole("link", { name: signIn, exact: true })).toHaveAttribute("href", `/${locale}/login`);
      expect(await axe(page)).toEqual([]);
    });
  }

  test("an invite link with another email, or the reserved address, is explained", async ({ page }) => {
    await page.goto("/de/signup?name=nizarals9&invite=nizar");
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill("someone.else@example.com");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByText("Diese Seite wurde für eine andere E-Mail vorbereitet.")).toBeVisible();
    await page.goto("/de/signup?name=nizarals9");
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill("someone.else@example.com");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByText("Diese Adresse ist für einen Creator reserviert.")).toBeVisible();
  });
});
