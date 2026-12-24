import { expect, test } from "@playwright/test";

import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

test.describe("marketing home", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/en");
  });

  test("hero states the promise and claims an address with real username rules", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/One link\.\s*Everything you create\./);
    const field = page.getByRole("textbox", { name: "Choose your page address" }).first();
    // Too short, letters no address has, and an e-mail address (it stays private): said here, with what an address needs.
    for (const typed of ["ab", "متجر سارة", "mila@example.com"]) {
      await field.fill(typed);
      await field.press("Enter");
      await expect(page.getByText(en.marketing.claim.invalid).first(), typed).toBeVisible();
      await expect(field, typed).toHaveAttribute("aria-invalid", "true");
      expect(new URL(page.url()).pathname, typed).toBe("/en");
    }
    await field.fill("mila-aurel");
    await field.press("Enter");
    await page.waitForURL("**/en/signup?name=mila-aurel");
  });

  test("a name or a pasted page address claims the address it stands for, and the line under the field names it", async ({ page }) => {
    const field = page.getByRole("textbox", { name: "Choose your page address" }).first();
    await field.fill("Nora Müller");
    await expect(page.locator("[data-claim-line]").first()).toHaveText("Your address will be nora-muller.");
    await expect(field).not.toHaveAttribute("aria-invalid");
    await field.press("Enter");
    await page.waitForURL("**/en/signup?name=nora-muller");
    await page.goBack();
    // Sent before the line has said it: it goes on all the same.
    await field.fill("https://linkyo.app/nora");
    await field.press("Enter");
    await page.waitForURL("**/en/signup?name=nora");
  });

  test("try it: an App Store link becomes an app card, a GitHub skill a card with its install command", async ({ page }) => {
    const playground = page.locator("#try");
    await page.route("**/api/link-metadata?**", (route) => {
      const asked = new URL(route.request().url()).searchParams.get("url") ?? "";
      return route.fulfill({ json: asked.includes("apps.apple.com") ? { title: "Fokus Timer", author: "Kreisel Labs", rating: 4.8 } : { title: "brand-voice", stars: 2140, kind: "skill" } });
    });
    await playground.getByRole("tab", { name: /Links/ }).click();
    const input = playground.getByRole("textbox", { name: "Paste or type a link" });
    const preview = playground.locator("[data-try-preview]");
    await input.fill("https://apps.apple.com/de/app/fokus-timer/id1234567890");
    await expect(playground.getByText("Recognised: App")).toBeVisible();
    await input.press("Enter");
    await expect(preview).toContainText("Fokus Timer", { timeout: 15_000 });
    // The phone is a picture of the page (not in the tab order): its button leads to the App Store.
    await expect(preview.locator('a[href="https://apps.apple.com/de/app/fokus-timer/id1234567890"]').first()).toBeVisible();
    await input.fill("https://github.com/example-org/agent-skills/tree/main/skills/brand-voice");
    await expect(playground.getByText("Recognised: GitHub skill")).toBeVisible();
    await input.press("Enter");
    await expect(preview).toContainText("npx skills add example-org/agent-skills --skill brand-voice");
    // The list says what each one is: the app's maker, the skill's place on GitHub.
    const added = playground.getByRole("list", { name: "On your page" }).getByRole("listitem");
    await expect(added.filter({ hasText: "Fokus Timer" })).toContainText("Kreisel Labs");
    await expect(added.filter({ hasText: "brand-voice" })).toContainText("example-org/agent-skills/skills/brand-voice");
  });

  test("try it: a pasted link becomes the real block with its real title; examples are samples", async ({ page }) => {
    const playground = page.locator("#try");
    // What our server finds for a pasted song (stubbed here: the test must not depend on Spotify).
    await page.route("**/api/link-metadata?**", (route) => route.fulfill({ json: { title: "Golden Hour", author: "Sample Artist - Topic" } }));
    // Taking over first stops the self-demo, so only what this test does counts.
    await playground.getByRole("tab", { name: /Links/ }).click();
    const input = playground.getByRole("textbox", { name: "Paste or type a link" });
    await input.fill("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
    await expect(playground.getByText("Recognised: Music")).toBeVisible();
    await input.press("Enter");
    const added = playground.getByRole("list", { name: "On your page" }).getByRole("listitem");
    const preview = playground.locator("[data-try-preview]");
    await expect(added).toHaveCount(1);
    // The real page shows the release under its real title and artist (the phone loads on its own).
    await expect(preview).toContainText("Golden Hour", { timeout: 15_000 });
    await expect(preview).toContainText("Sample Artist");
    await expect(playground.getByRole("status")).toHaveText("Music added to your page");
    // An example: a sample with Linkyo's own picture and title.
    await playground.getByRole("button", { name: "YouTube", exact: true }).click();
    await expect(added).toHaveCount(2);
    await expect(preview).toContainText("Gala night: the look");
    // Each row says what the block shows: the release's real title (and its artist).
    await expect(added.first()).toContainText("Golden Hour");
    await playground.getByRole("button", { name: "Remove Golden Hour" }).click();
    await expect(added).toHaveCount(1);
    await expect(preview).not.toContainText("Golden Hour");
    // A profile becomes an icon under the name, not a block.
    await playground.getByRole("button", { name: "Instagram", exact: true }).click();
    await expect(playground.getByRole("status")).toHaveText("Instagram added to your page");
    await expect(preview.locator("header a[aria-label='Instagram']")).toHaveCount(1);
    // Six links are enough to try it.
    for (const example of ["Shop", "TikTok", "Shop", "YouTube"]) await playground.getByRole("button", { name: example, exact: true }).click();
    await expect(added).toHaveCount(6);
    await playground.getByRole("button", { name: "Shop", exact: true }).click();
    await expect(added).toHaveCount(6);
    await expect(playground.getByText("Six links are enough to try it.")).toBeVisible();
    await expect(playground.getByText("6 of 6")).toBeVisible();
    // A piece from the shop: its picture, title and price, in the phone and in its row.
    await expect(preview).toContainText("“Soleil” necklace · gold");
    await expect(added.filter({ hasText: "“Soleil” necklace · gold" }).first()).toContainText("€2,450");
  });

  test("the template strip has no motion of its own: it slides with the page, nothing to pause", async ({ page }) => {
    const strip = page.getByRole("list", { name: "Templates" });
    await expect(strip.getByRole("link")).toHaveCount(16);
    // Driven by scrolling (a view timeline), never by a clock; so no pause button (WCAG 2.2.2).
    await expect(strip).toHaveCSS("animation-name", "mk-drift");
    expect(await strip.evaluate((list) => getComputedStyle(list).getPropertyValue("animation-timeline"))).toBe("--mk-drift");
    await expect(page.getByRole("button", { name: /^(Pause|Play) the template strip$/ })).toHaveCount(0);
  });

  // The strip leads with six pages in the visitor's language (D3.8): on a laptop, where the mouse cannot scroll the row,
  // they are what is there to see. It stands still while it comes in and moves on from the first card.
  for (const locale of ["de", "en", "ar"] as const) {
    test(`${locale}: the strip comes in with its first card, shows the visitor's language in the middle and slides on`, async ({ page }) => {
      for (const [width, height] of [[1024, 768], [1440, 900], [1920, 1080]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/${locale}`);
        const scroller = page.locator("[data-drift-scroller]");
        await scroller.scrollIntoViewIfNeeded();
        /** Puts the row's middle at `share` of the window's height, and says where the row stands and which cards are whole. */
        const at = (share: number) =>
          scroller.evaluate(async (box, wanted) => {
            const rect = box.getBoundingClientRect();
            window.scrollTo({ top: window.scrollY + rect.top + rect.height / 2 - wanted * window.innerHeight, behavior: "instant" });
            await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
            const row = box.querySelector("ul");
            const whole = [...box.querySelectorAll("a")].flatMap((card, index) => {
              const { left, right } = card.getBoundingClientRect();
              return left >= 0 && right <= window.innerWidth ? [{ place: index + 1, language: card.pathname.split("/")[1] }] : [];
            });
            // In percent of the row ("-12.3% 0px"); "none" before it starts.
            return { x: row ? parseFloat(getComputedStyle(row).translate) || 0 : NaN, whole };
          }, share);
        const where = `${width} x ${height}`;
        const entering = await at(0.95);
        expect(entering.x, `${where}: still while it comes in`).toBeCloseTo(0, 1);
        expect(entering.whole[0]?.place, where).toBe(1);
        const middle = await at(0.5);
        expect(middle.whole[0]?.place, `${where}: the first whole card in the middle`).toBeLessThanOrEqual(2);
        // Whatever of the leading six fits is there: every whole card up to the sixth is a page in this language.
        const leading = middle.whole.filter((card) => card.place <= 6);
        expect(leading.length, where).toBeGreaterThanOrEqual(Math.min(5, middle.whole.length));
        expect([...new Set(leading.map((card) => card.language))], where).toEqual([locale]);
        // It slides on in the reading direction as the page goes up.
        const leaving = await at(0.15);
        expect((leaving.x - middle.x) * (locale === "ar" ? 1 : -1), `${where}: percent of the row`).toBeGreaterThan(5);
      }
    });
  }

  test("ten pages take turns, three in view; the one in front scrolls by itself; a face brings any page forward", async ({ page }) => {
    const deck = page.getByRole("region", { name: "Example pages" });
    const tabs = deck.getByRole("tab");
    // Ten pages, one face each (the face is the tab, the name its label).
    await expect(tabs).toHaveCount(10);
    await expect(deck.getByRole("tab", { name: "Taylor Swift" })).toHaveAttribute("aria-selected", "true");
    // No pause button: choosing a page stops the deck, it ends by itself after one round, and it
    // holds under the mouse or keyboard focus (WCAG 2.2.2).
    await expect(deck.getByRole("button", { name: /Pause|Play/ })).toHaveCount(0);

    // Three pages are in view; the other seven wait out of sight.
    await expect(deck.locator('[data-slot="front"], [data-slot="next"], [data-slot="prev"]')).toHaveCount(3);
    const waiting = deck.locator('[data-slot="after"], [data-slot="before"]');
    await expect(waiting).toHaveCount(7);
    await expect(waiting.first()).toHaveCSS("opacity", "0");
    await expect(waiting.first()).toBeHidden();
    // Fetched ahead, once the first picture is there: those of the two pages on each side. Five wait (ADR 0137).
    const pictures = deck.locator('[role="tabpanel"] img');
    await expect(pictures).toHaveCount(5);

    // The chip above the page in front is the link to it. Pages of well-known people are unofficial
    // concept pages: the chip shows the address with a "Concept" tag, and a note below says so too.
    const front = deck.getByRole("link", { name: /View page, Taylor Swift/ });
    await expect(front).toHaveAttribute("href", "/en/p/taylor-swift");
    await expect(front).toContainText("linkyo.app/taylor-swift");
    await expect(front).toContainText("Concept");
    await expect(deck.getByText("Concept pages are unofficial")).toBeVisible();

    // No moving line anywhere. The page in front is alive instead: its picture is taller than its
    // screen and scrolls down by itself. When it is back at the top, the next page comes to the front.
    await page.mouse.move(0, 0);
    const tour = deck.locator("[data-tour]");
    await expect(tour).toHaveCSS("animation-name", "mk-deck-scroll");
    // The ring around the face of the page in front is the deck's timer: it fills on the same clock.
    const ring = deck.locator("[data-ring]");
    await expect(ring).toHaveCount(1);
    await expect(deck.getByRole("tab", { name: "Taylor Swift" }).locator("[data-ring][data-running]")).toHaveCSS("animation-name", "mk-deck-ring");
    const taller = await tour.evaluate((picture) => picture.getBoundingClientRect().height / (picture.parentElement?.getBoundingClientRect().height ?? 1));
    expect(taller).toBeGreaterThan(1.5);
    await tour.evaluate((picture) => {
      for (const animation of picture.getAnimations()) animation.finish();
    });
    // Second comes Elijah Buchan's prepared preview: a creator who works with Linkyo, tagged "Preview".
    await expect(deck.getByRole("tab", { name: "Elijah Buchan" })).toHaveAttribute("aria-selected", "true");
    const preview = deck.getByRole("link", { name: /View page, Elijah Buchan/ });
    await expect(preview).toHaveAttribute("href", "/en/p/elijahbuchan");
    await expect(preview).toContainText("Preview");
    await expect(preview).not.toContainText("Concept");
    // The deck turned by itself: still five pictures, and every page in view has its own.
    await expect(pictures).toHaveCount(5);
    for (const slot of ["front", "next", "prev"]) await expect(deck.locator(`[data-slot="${slot}"] img`), slot).toHaveCount(1);
    // The pointer on the faces: someone is about to choose, and the rest come, so a chosen page shows at once.
    await deck.getByRole("tablist").hover();
    await expect(pictures).toHaveCount(10);

    // Choosing a face stops the deck for good: nothing scrolls or changes on its own any more.
    await deck.getByRole("tab", { name: "Elon Musk" }).click();
    await expect(deck.getByRole("link", { name: /View page, / })).toHaveAttribute("href", "/en/p/elon-musk");
    await expect(deck.getByRole("link", { name: /View page, / })).toContainText("linkyo.app/elon-musk");
    await expect
      .poll(() => deck.locator('[data-slot="front"] img').evaluate((picture: HTMLImageElement) => picture.complete && picture.naturalWidth > 0))
      .toBe(true);
    await expect(tour).toHaveCount(0);
    // The timer has stopped too: the chosen face simply has a full ring.
    await expect(deck.getByRole("tab", { name: "Elon Musk" }).locator("[data-ring]")).toHaveCount(1);
    await expect(deck.locator("[data-ring][data-running]")).toHaveCount(0);
    // Arrow keys walk through the faces and wrap around at the ends.
    await deck.getByRole("tab", { name: "Elon Musk" }).press("End");
    await expect(tabs.nth(9)).toBeFocused();
    await tabs.nth(9).press("ArrowRight");
    await expect(tabs.nth(0)).toBeFocused();
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");

    // A click on a page beside the front brings it forward.
    await deck.locator('[data-slot="next"] button').click();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");

    const example = page.getByRole("link", { name: /^See .+'s example page$/ }).first();
    await expect(example).toHaveAttribute("href", /^\/(de|en|ar)\/p\/[a-z0-9-]+$/);
    // Further down: the playground, then the feature tiles.
    await expect(page.getByRole("heading", { level: 2, name: "Try it. Your page, live." })).toBeAttached();
    await expect(page.getByRole("heading", { level: 3, name: "Share like a pro" })).toBeAttached();
  });

  test("the keyboard on the faces brings the pictures still out of sight too", async ({ page }) => {
    const deck = page.getByRole("region", { name: "Example pages" });
    const pictures = deck.locator('[role="tabpanel"] img');
    await expect(pictures).toHaveCount(5);
    await deck.getByRole("tab", { selected: true }).focus();
    await expect(pictures).toHaveCount(10);
  });

  test("try it shows once how a page is made: photo, name, line, Instagram, two pieces from the shop, a look, live", async ({ page }) => {
    const playground = page.locator("#try");
    await playground.evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    const preview = playground.locator("[data-try-preview]");
    // Nothing on the website moves while it plays: the card keeps its height and the page stays put.
    const card = playground.getByRole("tablist").locator("xpath=../..");
    await expect(preview).toBeVisible({ timeout: 15_000 });
    const scrolled = await page.evaluate(() => window.scrollY);
    const height = (await card.boundingBox())?.height;
    await expect(preview).toContainText("“Ambre” eau de parfum", { timeout: 20_000 });
    await expect(preview.getByRole("heading", { level: 1, includeHidden: true })).toHaveText("Lou Ferreira");
    await expect(preview).toContainText("Silk · Jewellery · Fragrance");
    await expect(preview).toContainText("linkyo.app/lou-ferreira");
    await expect(preview).toContainText("“Soleil” necklace · gold");
    await expect(preview.locator("header a[aria-label='Instagram']")).toHaveCount(1);
    // The portrait in the page's hero, and in the photo button (still "Add a photo": it is not the visitor's).
    await expect(preview.locator("header img").first()).toBeAttached();
    await expect(playground.locator("button[aria-label='Add a photo'] img")).toBeAttached();
    // Her own look: Nocturne, black and gold.
    await expect(playground.getByRole("radio", { name: "Nocturne" })).toHaveAttribute("aria-checked", "true", { timeout: 5_000 });
    await expect(playground.getByRole("tab", { name: "Look" })).toHaveAttribute("aria-selected", "true");
    // The phone says it is the visitor's turn (nothing is online yet); one quiet button plays it again.
    await expect(preview).toContainText("Done. Your turn!", { timeout: 8_000 });
    await expect(playground.getByRole("button", { name: "Watch again" })).toBeVisible({ timeout: 8_000 });
    await expect(playground.getByRole("button", { name: /Start empty|Clear/ })).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    expect((await card.boundingBox())?.height).toBe(height);
    // Only what a visitor does is announced.
    await expect(playground.getByRole("status")).toHaveText("");
  });

  test("try it: watch the demo on demand and stop it with a touch", async ({ page }) => {
    const playground = page.locator("#try");
    await playground.getByLabel("Your name", { exact: true }).fill("Lea");
    await playground.getByRole("button", { name: "Watch", exact: true }).click();
    // It starts from an empty page; while it plays, the same button stops it (WCAG 2.2.2).
    await expect(playground.getByLabel("Your name", { exact: true })).toHaveValue("");
    await expect(playground.getByRole("button", { name: /^Watch/ })).toHaveCount(0);
    await expect(playground.getByRole("button", { name: "Stop demo" })).toBeVisible();
    await expect(playground.getByLabel("Your name", { exact: true })).toHaveValue("Lou Ferreira", { timeout: 8_000 });
    // A touch stops it where it is, and it can be watched again.
    await playground.getByRole("tab", { name: "Look" }).click();
    await expect(playground.getByRole("button", { name: "Watch again" })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(playground.getByRole("tab", { name: "Look" })).toHaveAttribute("aria-selected", "true");
  });

  test("try it: the phone shows the real page, scaled from a real phone's width; it never takes the website's scroll and cannot be clicked", async ({ page }) => {
    const playground = page.locator("#try");
    const screen = playground.getByRole("region", { name: "Your page on a phone" });
    await playground.getByRole("tab", { name: /Links/ }).click();
    for (const example of ["YouTube", "Shop", "YouTube"]) await playground.getByRole("button", { name: example, exact: true }).click();
    // Laid out 390 px wide, like a phone, and scaled down into the frame.
    const width = await screen.evaluate((element) => (element as HTMLElement).offsetWidth);
    expect(width).toBe(390);
    const box = await screen.boundingBox();
    expect(box && box.width < 390).toBe(true);
    // It scrolled to the newest block by itself, and can be scrolled back with the keyboard.
    await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await screen.focus();
    await page.keyboard.press("Home");
    await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBe(0);
    // The wheel over the phone scrolls the website, as anywhere else on it, and leaves the phone's page alone.
    await screen.scrollIntoViewIfNeeded();
    const frame = await screen.boundingBox();
    if (!frame) throw new Error("The phone has no box");
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
    await page.mouse.wheel(0, 240);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
    expect(await screen.evaluate((element) => element.scrollTop)).toBe(0);
    // A mouse can drag the page in the phone, as a finger would on a phone.
    const moved = await screen.boundingBox();
    if (!moved) throw new Error("The phone has no box");
    const x = moved.x + moved.width / 2;
    const y = moved.y + moved.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 120, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    // Its links are there to see, not to follow.
    await expect(screen.locator("[inert] a").first()).toBeAttached();
    expect(await screen.locator("a").evaluateAll((links) => links.every((link) => link.closest("[inert]") !== null))).toBe(true);
  });

  test("try it: a photo goes onto the page at once, and can be taken off again", async ({ page }) => {
    const playground = page.locator("#try");
    await playground.getByRole("tab", { name: "Profile" }).click();
    const preview = playground.locator("[data-try-preview]");
    await expect(preview.locator("img")).toHaveCount(0);
    const chooser = page.waitForEvent("filechooser");
    await playground.getByRole("button", { name: "Add a photo" }).click();
    await (await chooser).setFiles("src/assets/samples/mila-avatar.jpg");
    // Resized in the browser: the page shows it as a data picture, nothing was uploaded.
    await expect(preview.locator("img[src^='data:image/']").first()).toBeAttached();
    await expect(playground.getByRole("button", { name: "Change photo" })).toBeVisible();
    await playground.getByRole("button", { name: "Remove photo" }).click();
    await expect(preview.locator("img")).toHaveCount(0);
    await expect(playground.getByRole("button", { name: "Add a photo" })).toBeVisible();
  });

  test("try it: a name gives the page its title and address; looks and any color dress it; tabs work with arrow keys", async ({ page }) => {
    const playground = page.locator("#try");
    const tabs = playground.getByRole("tablist", { name: "Edit your page" });
    await tabs.getByRole("tab", { name: "Profile" }).click();
    await playground.getByLabel("Your name", { exact: true }).fill("Lea Hartmann");
    const preview = playground.locator("[data-try-preview]");
    await expect(preview.getByRole("heading", { level: 1, includeHidden: true })).toHaveText("Lea Hartmann");
    await expect(preview).toContainText("linkyo.app/lea-hartmann");
    await expect(playground.getByText("Your address: linkyo.app/lea-hartmann")).toBeVisible();
    // Tabs: arrow keys move between them.
    await tabs.getByRole("tab", { name: "Profile" }).press("ArrowRight");
    await expect(tabs.getByRole("tab", { name: /Links/ })).toBeFocused();
    await tabs.getByRole("tab", { name: /Links/ }).press("ArrowRight");
    await expect(tabs.getByRole("tab", { name: "Look" })).toHaveAttribute("aria-selected", "true");
    // Looks: the page changes at once; a radio group with arrow keys.
    const looks = playground.getByRole("radiogroup", { name: "Choose a look" });
    const before = await preview.evaluate((element) => getComputedStyle(element).getPropertyValue("--creator-bg"));
    await expect(looks.getByRole("radio", { name: "Mono" })).toHaveAttribute("aria-checked", "true");
    await looks.getByRole("radio", { name: "Aura" }).click();
    await expect(looks.getByRole("radio", { name: "Aura" })).toHaveAttribute("aria-checked", "true");
    expect(await preview.evaluate((element) => getComputedStyle(element).getPropertyValue("--creator-bg"))).not.toBe(before);
    await looks.getByRole("radio", { name: "Aura" }).press("ArrowRight");
    await expect(looks.getByRole("radio", { name: "Bloom" })).toBeFocused();
    // Any color: the theme engine makes a whole, readable page of it.
    await playground.getByLabel("Your color").fill("#ff7a00");
    await expect(playground.getByRole("tabpanel", { name: "Look" }).locator("p", { hasText: "Your color" })).toContainText("Your color");
    // Your color goes onto the look that was showing (Bloom, picked with the arrow key), not onto another.
    await expect(playground.getByRole("link", { name: "Keep this page" })).toHaveAttribute("href", /template=bloom&accent=ff7a00$/);
    await expect(looks.getByRole("radio", { checked: true })).toHaveCount(0);
  });

  test("try it: taking over mid-demo stops it and keeps what it typed, selected", async ({ page }) => {
    const playground = page.locator("#try");
    await playground.evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    const name = playground.getByLabel("Your name", { exact: true });
    // The demo types the name about five seconds in; a busy test machine can take longer.
    await expect(name).toHaveValue("Lou Ferreira", { timeout: 15_000 });
    await name.click();
    await page.keyboard.type("Mila Aurel");
    await expect(name).toHaveValue("Mila Aurel");
    // The demo has stopped: no links arrive by themselves.
    await page.waitForTimeout(4000);
    await expect(playground.locator("[data-try-preview]")).not.toContainText("Soleil");
    await expect(playground.getByRole("tab", { name: "Links" })).toHaveAttribute("aria-selected", "false");
    await expect(playground.getByRole("button", { name: "Watch again" })).toBeVisible();
  });

  test("sharing shows the real thing: the page's own link preview in a chat, and its story picture", async ({ page }) => {
    const tile = page.locator("article").filter({ has: page.getByRole("heading", { level: 3, name: "Share like a pro" }) });
    await tile.scrollIntoViewIfNeeded();
    // The very card a messenger fetches for the example page, in the visitor's language.
    const card = tile.locator("img");
    await expect(card).toHaveCount(1);
    // Through the image optimizer (locally a small modern format; Vercel passes generated images through), still our own card.
    await expect(card).toHaveAttribute("src", /(\/|%2F)en(\/|%2F)p(\/|%2F)journalist(\/|%2F)opengraph-image/);
    await expect.poll(() => card.evaluate((image: HTMLImageElement) => image.naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
    // Under it, the words the messengers print: the page's name first.
    await expect(tile).toContainText("Lea Hartmann · Example page for Journalist");
    // The story picture, drawn by the dashboard's own code once it comes near the screen.
    const story = tile.locator("canvas");
    await expect(story).toHaveCount(1);
    await expect(story).toHaveAttribute("data-drawn", "", { timeout: 15_000 });
  });

  test("step 4: sample figures for everyone, counted up for the eye", async ({ page }) => {
    const figures = page.locator("#analytics dd .sr-only");
    await expect(figures).toHaveText(["12,480", "3,912", "31%"]);
    await expect(page.locator("#analytics")).toContainText("Sample data");
    await expect(page.locator("#analytics").getByRole("listitem").filter({ hasText: en.marketing.analytics.points[0] ?? "" })).toBeVisible();
  });

  test("step 4: the days under the sample bars never touch, in every language down to 320 px", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [320, 340, 360, 390]) {
      await page.setViewportSize({ width, height: 700 });
      for (const locale of ["en", "de", "ar"] as const) {
        await page.goto(`/${locale}`);
        const days = await page.locator('#analytics figure [role="img"] span[aria-hidden]').evaluateAll((names) =>
          names
            .filter((name) => getComputedStyle(name).visibility === "visible")
            .map((name) => {
              const range = document.createRange();
              range.selectNodeContents(name);
              const { left, right } = range.getBoundingClientRect();
              return { left, right };
            })
            .sort((one, other) => one.left - other.left),
        );
        expect(days.length, `${locale} at ${width} px`).toBeGreaterThanOrEqual(3);
        const gaps = days.slice(1).map((day, index) => day.left - (days[index]?.right ?? 0));
        expect(Math.min(...gaps), `${locale} at ${width} px`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  /**
   * The sample tile's three figures sit side by side in a card that is only about 290 px wide at
   * laptop width. "Click rate" was cut to "Click ra…" (the label was truncated), and "12,480" stuck out of
   * its cell. Every label and figure must lie whole inside its own cell, in every language and width, and
   * the cells must not overlap.
   */
  test("step 4: no label or figure of the sample tile is cut or sticks out of its cell", async ({ page }) => {
    test.setTimeout(150_000);
    // No count-up and no entrance animation: the figures are measured as they rest.
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [360, 740],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const locale of ["en", "de", "ar"] as const) {
        await page.goto(`/${locale}`);
        await page.locator("#analytics").scrollIntoViewIfNeeded();
        const cells = await page.evaluate(() =>
          [...document.querySelectorAll("#analytics dl > div")].map((cell) => {
            const box = cell.getBoundingClientRect();
            const inside = (element: Element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const text = range.getBoundingClientRect();
              return text.left >= box.left - 0.5 && text.right <= box.right + 0.5;
            };
            const label = cell.querySelector("dt");
            const figure = cell.querySelector("dd [aria-hidden]");
            return {
              label: label?.textContent ?? "",
              cut: label ? label.scrollWidth > label.clientWidth : true,
              labelInside: label ? inside(label) : false,
              figureInside: figure ? inside(figure) : false,
              box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
            };
          }),
        );
        const where = `${locale} at ${String(width)} px`;
        expect(cells.length, where).toBe(3);
        for (const cell of cells) {
          expect.soft(cell.cut, `${where}: the label "${cell.label}" is cut`).toBe(false);
          expect.soft(cell.labelInside, `${where}: the label "${cell.label}" sticks out of its cell`).toBe(true);
          expect.soft(cell.figureInside, `${where}: the figure under "${cell.label}" sticks out of its cell`).toBe(true);
        }
        for (const [index, a] of cells.entries()) {
          for (const b of cells.slice(index + 1)) {
            const apart = a.box.right <= b.box.left + 0.5 || b.box.right <= a.box.left + 0.5 || a.box.bottom <= b.box.top + 0.5 || b.box.bottom <= a.box.top + 0.5;
            expect.soft(apart, `${where}: the cells "${a.label}" and "${b.label}" overlap`).toBe(true);
          }
        }
      }
    }
  });

  test("the promise sits on two lines and the sentence under it on two at most", async ({ page }) => {
    const lines = (selector: string) =>
      page.locator(selector).evaluate((element) => Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)));
    expect(await lines("#hero-title")).toBe(2);
    expect(await lines("#hero-title + p")).toBeLessThanOrEqual(2);
  });

  test("in-page navigation reaches every section", async ({ page }) => {
    for (const id of ["features", "templates", "pricing", "faq", "start"]) {
      await expect(page.locator(`#${id}`)).toHaveCount(1);
    }
  });

  test("loads nothing from third parties and sets no cookies", async ({ page, context }) => {
    const external: string[] = [];
    page.on("request", (request) => {
      const host = new URL(request.url()).hostname;
      if (!["localhost", "127.0.0.1"].includes(host)) external.push(host);
    });
    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(external).toEqual([]);
    expect(await context.cookies()).toEqual([]);
  });
});

test("no page sets a cookie, also for a visitor whose browser speaks another language", async ({ browser }) => {
  // A German page read with an English browser used to get a language cookie.
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  for (const path of ["/de", "/de/templates", "/de/p/messi", "/ar/p/taylor-swift"]) {
    await page.goto(path);
    expect(await context.cookies(), path).toEqual([]);
  }
  // The start address still leads to the browser's language.
  await page.goto("/");
  await expect(page).toHaveURL(/\/en$/);
  expect(await context.cookies()).toEqual([]);
  await context.close();
});

test("on phones a visitor first learns what Linkyo is and sees pages, then meets sign-up", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 750 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/de");
  // What it is, in words: the thing, the promise, one sentence.
  await expect(page.getByText("Deine Seite für den Link in der Bio")).toBeVisible();
  const top = (selector: string) => page.locator(selector).evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  // Then real pages, then the action.
  const [words, pages, action] = [await top("#hero-title"), await top("[data-deck]"), await top("#hero-cta")];
  expect(words).toBeLessThan(pages);
  expect(pages).toBeLessThan(action);
  // The first screen shows the words and the pages, without asking for anything yet.
  const header = page.locator("[data-header-signup]");
  await expect(header).toBeHidden();
  expect(pages).toBeLessThan(750);
  // Sign-up in the hero; the header's own sign-up stays away while it is in view...
  await page.locator("#hero-cta").scrollIntoViewIfNeeded();
  await expect(page.locator("#hero-cta").getByRole("button", { name: "Kostenlos registrieren" })).toBeVisible();
  await expect(header).toBeHidden();
  // ...and slides into the header once it has been passed.
  await page.evaluate(() => window.scrollBy(0, 900));
  await expect(header).toBeVisible();
  await expect(header).toHaveAttribute("href", "/de/signup");
  // Back at the top, it leaves again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(header).toBeHidden();
  await context.close();
});

test("try it: the demo starts although a busy page reports \"not yet\" and \"here\" in one call", async ({ page }) => {
  // While scripts are still working, Chromium hands an observer two entries at once: taken before the scroll, and after it.
  // Here every observer of the playground is made to wait for the second one, so this happens on every run.
  await page.addInitScript(() => {
    const Native = window.IntersectionObserver;
    window.IntersectionObserver = class extends Native {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        const held: IntersectionObserverEntry[] = [];
        super((entries, observer) => {
          held.push(...entries);
          const waits = entries.some(({ target, isIntersecting }) => !isIntersecting && target.querySelector("#try [role=tablist]"));
          if (waits) document.documentElement.dataset.waiting = String(Number(document.documentElement.dataset.waiting ?? 0) + 1);
          else callback(held.splice(0), observer);
        }, options);
      }
    };
  });
  await page.goto("/en");
  // Both observers have looked: the one that loads the phone and the one that starts the demo.
  await expect(page.locator("html")).toHaveAttribute("data-waiting", "2");
  const playground = page.locator("#try");
  await playground.evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await expect(playground.getByRole("button", { name: "Stop demo" })).toBeVisible();
  await expect(playground.locator("[data-try-preview]")).toBeVisible();
});

test("the sample figures count up although a busy page reports \"not yet\" and \"here\" in one call", async ({ page }) => {
  // As above, for the three figures of the analytics card (count-up.tsx): "not yet" waits until "here" comes with it.
  await page.addInitScript(() => {
    const Native = window.IntersectionObserver;
    window.IntersectionObserver = class extends Native {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        const held: IntersectionObserverEntry[] = [];
        super((entries, observer) => {
          held.push(...entries);
          const waits = entries.some(({ target, isIntersecting }) => !isIntersecting && target.matches("dd > span"));
          if (waits) document.documentElement.dataset.waiting = String(Number(document.documentElement.dataset.waiting ?? 0) + 1);
          else callback(held.splice(0), observer);
        }, options);
      }
    };
  });
  await page.goto("/en");
  await expect(page.locator("html")).toHaveAttribute("data-waiting", "3");
  const figure = page.locator("dd", { has: page.locator(".sr-only", { hasText: "12,480" }) });
  const digits = figure.locator("[aria-hidden]");
  await expect(digits).toHaveText("0");
  await figure.evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await expect(digits).toHaveText("12,480");
});

test("try it: what a visitor does before the page's scripts arrive counts: a typed name stays, a field in use is theirs", async ({ page }) => {
  let arrive: () => void = () => undefined;
  let scripts = Promise.resolve();
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await scripts;
    await route.continue();
  });
  const playground = page.locator("#try");
  const name = playground.getByLabel("Your name", { exact: true });
  const open = async () => {
    scripts = new Promise((resolve) => (arrive = resolve));
    await page.goto("/en", { waitUntil: "commit" });
    await playground.evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    await name.click();
  };
  const preview = playground.locator("[data-try-preview]");

  await open();
  await page.keyboard.type("Lea Hartmann");
  arrive();
  await expect(preview.getByRole("heading", { level: 1, includeHidden: true })).toHaveText("Lea Hartmann", { timeout: 15_000 });
  await expect(name).toHaveValue("Lea Hartmann");
  await expect(playground.getByRole("link", { name: "Keep this page" })).toHaveAttribute("href", /name=lea-hartmann&display=Lea\+Hartmann/);

  // Somebody else called Lou, already at the next field: the start of the persona's name is theirs all the same.
  await open();
  await page.keyboard.type("Lou");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Potter");
  arrive();
  await expect(preview.getByRole("heading", { level: 1, includeHidden: true })).toHaveText("Lou", { timeout: 15_000 });
  await expect(name).toHaveValue("Lou");
  await expect(playground.getByLabel("One line about you", { exact: true })).toHaveValue("Potter");

  // Only tapped, nothing typed yet: the demo does not type into it.
  await open();
  arrive();
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await expect(playground.getByRole("button", { name: "Watch", exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(playground.getByRole("button", { name: "Stop demo" })).toHaveCount(0);
  await expect(name).toHaveValue("");
});

test("on phones the page sits above its controls; keeping it carries the visitor's own name, photo, look and links into the welcome flow", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.route("**/api/link-metadata?**", (route) => route.fulfill({ json: {} }));
  await page.goto("/en");
  const playground = page.locator("#try");
  await playground.getByRole("tab", { name: "Profile" }).click();
  // The page first, then the controls and the button (the phone loads as it comes near).
  await expect(playground.locator("[data-try-preview]")).toBeVisible({ timeout: 15_000 });
  const preview = await playground.locator("[data-try-preview]").boundingBox();
  const tablist = await playground.getByRole("tablist").boundingBox();
  expect(preview && tablist && preview.y < tablist.y).toBe(true);
  const id = Date.now().toString(36);
  await playground.getByLabel("Your name", { exact: true }).fill(`Lea ${id}`);
  await playground.getByLabel("One line about you").fill("Singer · Manchester");
  const chooser = page.waitForEvent("filechooser");
  await playground.getByRole("button", { name: "Add a photo" }).click();
  await (await chooser).setFiles("src/assets/samples/mila-avatar.jpg");
  await expect(playground.getByRole("button", { name: "Change photo" })).toBeVisible();
  await playground.getByRole("tab", { name: /Links/ }).click();
  await playground.getByRole("textbox", { name: "Paste or type a link" }).fill("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  await playground.getByRole("button", { name: "Add", exact: true }).click();
  // An example stays an example: it is not carried into the real page.
  await playground.getByRole("button", { name: "YouTube", exact: true }).click();
  await playground.getByRole("tab", { name: "Look" }).click();
  await playground.getByRole("radio", { name: "Studio" }).click();
  await playground.getByRole("link", { name: "Keep this page" }).click();
  await page.waitForURL(new RegExp(`/en/signup\\?name=lea-${id}&display=Lea\\+${id}&template=studio$`));
  await page.locator("#signup-email").fill(`try-${id}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/en/app/welcome");
  // The welcome flow continues from the playground: the name and photo are there, the links wait in their step.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(`Lea ${id}`);
  await expect(page.getByLabel("Your address")).toHaveValue(`lea-${id}`);
  await expect(page.locator("img[src^='data:image/']").first()).toBeAttached();
  // The line under the name and the whole look came along too.
  await expect(page.getByText("Singer · Manchester").first()).toBeAttached();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("textarea")).toHaveValue("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  // Used once: the draft is gone from the tab.
  expect(await page.evaluate(() => sessionStorage.getItem("linkyo.try"))).toBeNull();
  await context.close();
});

test("search engines may index the public pages, in three languages; sign-in and internal pages stay out", async ({ page, request }) => {
  await page.goto("/de");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/de$/);
  for (const code of ["de", "en", "ar", "x-default"]) await expect(page.locator(`link[rel="alternate"][hreflang="${code}"]`)).toHaveCount(1);
  for (const path of ["/en/login", "/en/design", "/en/directions"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  }
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Allow: /");
  expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const path of ["/de", "/en/templates", "/ar/signup"]) expect(sitemap).toContain(`${path}</loc>`);
  // Example and concept pages are not in it.
  expect(sitemap).not.toContain("/p/");
  // Nor do they name a canonical address: a page that asks not to be indexed has no preferred address for an index
  // (ADR 0053, decision of 2026-12-21 on the live check's PR-1); creator pages on /u carry theirs (pageUrl).
  for (const path of ["/de/p/elijahbuchan", "/ar/p/taylor-swift"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  }
});

test("on phones too the promise sits on two lines", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto("/de");
  const lines = await page
    .locator("#hero-title")
    .evaluate((element) => Math.round(element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)));
  expect(lines).toBe(2);
  await context.close();
});

/**
 * Laptop type (W-11) inside ADR 0038: the promise stays on two lines at every laptop width (40 px beside
 * the pages from 1024 px, 56 px with the wide column from 1280 px, 72 px from 1536 px), the pages
 * beside it (cards, their address chips, the faces) never reach into the column of the words, and the
 * page does not scroll sideways. The deck's decorative rings behind the phones are not counted.
 * Common laptop screens, each at its height.
 */
test.describe("laptop type", () => {
  const SCREENS = [
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1536, height: 864 },
    { width: 1920, height: 1080 },
  ] as const;

  for (const locale of ["de", "ar"] as const) {
    test(`/${locale}: the promise is two lines from 1024 to 1920 px, at least 56 px at 1440, and the pages beside it stay out of its column`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const screen of SCREENS) {
        await page.setViewportSize(screen);
        await page.goto(`/${locale}`);
        await page.evaluate(() => document.fonts.ready);
        const hero = await page.evaluate(() => {
          const title = document.getElementById("hero-title");
          const deck = document.querySelector("[data-deck]");
          if (!title?.parentElement || !deck) return null;
          const column = title.parentElement.getBoundingClientRect();
          const visible = [...deck.querySelectorAll("[data-slot]:not([data-slot='hidden']), .mk-deck-chip, [role='tablist']")].filter(
            (part) => getComputedStyle(part).visibility !== "hidden" && parseFloat(getComputedStyle(part).opacity) > 0,
          );
          const boxes = visible.map((part) => part.getBoundingClientRect()).filter((box) => box.width > 0);
          const rtl = document.documentElement.dir === "rtl";
          return {
            size: parseFloat(getComputedStyle(title).fontSize),
            lines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)),
            // The room between the words' column and the nearest visible part of the deck.
            gap: rtl ? column.left - Math.max(...boxes.map((box) => box.right)) : Math.min(...boxes.map((box) => box.left)) - column.right,
            // The deck's queued cards wait beyond its column: they must not make the page scroll sideways.
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        expect(hero, `${String(screen.width)} px: the hero is there`).not.toBeNull();
        expect(hero?.lines, `${String(screen.width)} px: lines of the promise`).toBe(2);
        expect(hero?.gap ?? -1, `${String(screen.width)} px: room between the words and the pages`).toBeGreaterThanOrEqual(0);
        expect(hero?.sideways, `${String(screen.width)} px: no sideways scroll`).toBe(0);
        if (screen.width === 1440) expect(hero?.size, "1440 px: the promise's size").toBeGreaterThanOrEqual(56);
      }
    });
  }
});

test("the hero pages follow the reading direction in Arabic", async ({ page }) => {
  await page.goto("/ar");
  const deck = page.getByRole("region", { name: "صفحات أمثلة" });
  const tabs = deck.getByRole("tab");
  // Choosing a page stops the deck, so nothing below depends on timing.
  await tabs.nth(0).click();
  // The next page waits on the left (the reading side), and ArrowLeft moves forward.
  const front = await deck.locator('[data-slot="front"]').boundingBox();
  const next = await deck.locator('[data-slot="next"]').boundingBox();
  expect(next && front && next.x < front.x).toBe(true);
  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
});

test("at 1440 px everything on the home page starts on one line: the logo, every section, the footer", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const locale of ["de", "en", "ar"] as const) {
    await page.goto(`/${locale}`);
    const starts = await page.evaluate((rtl) => {
      // A container is what carries the page's side padding: its content edge is the line.
      const line = (element: Element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return Math.round(rtl ? window.innerWidth - box.right + parseFloat(style.paddingRight) : box.left + parseFloat(style.paddingLeft));
      };
      const holders = [document.querySelector("header > div"), ...document.querySelectorAll("#main > section"), document.querySelector("footer")];
      // The hero and the strip run to the screen's edge; their container is the first child.
      return holders.flatMap((holder) => (holder ? [[holder.id || holder.tagName, line(parseFloat(getComputedStyle(holder).paddingLeft) > 0 ? holder : (holder.firstElementChild ?? holder))] as const] : []));
    }, locale === "ar");
    expect(starts.length, locale).toBeGreaterThan(8);
    expect(new Set(starts.map(([, start]) => start)).size, `${locale}: ${JSON.stringify(starts)}`).toBe(1);
  }
});
