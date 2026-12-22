import { expect, test, type Page } from "@playwright/test";

/**
 * The browser's top over a portrait photo (ADR 0094, "The browser's top over a portrait photo"), on the two previews
 * whose photo carries its top colour (`hero.top`): Chili Massage (#EFE8E2 on a cream page) and Elijah Buchan (#21231F
 * on a near-white page). Below layout.prose the two boxes at the page's top edge that Safari 26 may take its colour
 * from paint the photo's top colour: the photo's frame (behind the photo) and the compact bar while it is away (sticky
 * at the top, hidden). Neither is seen: the photo covers the frame, and the bar changes its fill only while hidden.
 * From layout.prose both keep the page's own colour. Chromium cannot show what Safari 26 samples; this holds the
 * page's side of it. de and ar, with reduced motion too.
 */

// Chili's photo is a sample picture (a static import with a blurred placeholder); Elijah's is a remote picture through
// the optimizer, with none.
const PAGES = [
  { slug: "chilimassage", top: "rgb(239, 232, 226)", blur: true },
  { slug: "elijahbuchan", top: "rgb(33, 35, 31)", blur: false },
] as const;
const TRANSPARENT = "rgba(0, 0, 0, 0)";

/** Top-down at y = 1 (x = 5, the middle, the width less 5): the first box that paints a background of its own. */
function topPainted(page: Page) {
  return page.evaluate(() =>
    [5, Math.round(innerWidth / 2), innerWidth - 5].map((x) => {
      const box = document.elementsFromPoint(x, 1).find((element) => getComputedStyle(element).backgroundColor !== "rgba(0, 0, 0, 0)");
      return { tag: box?.tagName.toLowerCase(), fade: box?.classList.contains("poster-hero-fade") ?? false, fill: box ? getComputedStyle(box).backgroundColor : null };
    }),
  );
}

function bar(page: Page) {
  return page.locator("section.poster-bar").evaluate((element) => {
    const style = getComputedStyle(element);
    return { visibility: style.visibility, opacity: Number(style.opacity), fill: style.backgroundColor, page: getComputedStyle(element.closest(".poster-scope") ?? document.body).backgroundColor };
  });
}

for (const { slug, top, blur } of PAGES) {
  for (const locale of ["de", "ar"] as const) {
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`${slug} (${locale}, motion ${reducedMotion}): on a phone the boxes at the top edge paint the photo's top colour`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/${locale}/p/${slug}`);

        // The frame, behind the photo, is the first box at the top edge with a fill of its own, from edge to edge.
        for (const point of await topPainted(page)) expect(point).toEqual({ tag: "div", fade: true, fill: top });

        // The compact bar, sticky at the top edge: away, it paints the photo's top colour; nobody sees it.
        const away = await bar(page);
        expect(away).toMatchObject({ visibility: "hidden", opacity: 0, fill: top });
        expect(away.page).not.toBe(top);

        // Shown, it is the page's own colour again, at once.
        await page.evaluate(() => window.scrollTo(0, 2400));
        await expect.poll(async () => (await bar(page)).visibility).toBe("visible");
        expect((await bar(page)).fill).toBe(away.page);

        // Back to the top: while it can still be seen (fading out) it keeps the page's colour, then takes the photo's.
        const fading = await page.evaluate(async () => {
          window.scrollTo(0, 0);
          const element = document.querySelector<HTMLElement>("section.poster-bar");
          const seen: { visibility: string; opacity: number; fill: string }[] = [];
          const end = performance.now() + 1200;
          while (element && performance.now() < end) {
            const style = getComputedStyle(element);
            seen.push({ visibility: style.visibility, opacity: Number(style.opacity), fill: style.backgroundColor });
            await new Promise((done) => requestAnimationFrame(done));
          }
          return seen;
        });
        for (const moment of fading.filter((sample) => sample.visibility === "visible")) expect(moment.fill).toBe(away.page);
        expect(fading.at(-1)).toMatchObject({ visibility: "hidden", fill: top });
      });
    }
  }

  test(`${slug}: from layout.prose the frame and the bar keep the page's own colour`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`/de/p/${slug}`);
    const frame = await page.locator("header .poster-hero-fade").first().evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).backgroundImage]);
    // Chili's own light falls behind the portrait, without tinting the page or the browser bar.
    expect(frame).toEqual([TRANSPARENT, slug === "chilimassage" ? expect.stringMatching(/^radial-gradient\(/u) : "none"]);
    const away = await bar(page);
    expect(away.visibility).toBe("hidden");
    expect(away.fill).toBe(away.page);
  });

  test(`${slug}: while the photo loads, the frame shows ${blur ? "the blurred placeholder" : "only a short fade of the photo's top colour"}`, async ({ page }) => {
    // Hold every optimized picture: the photo never arrives while this looks.
    await page.route("**/_next/image**", () => undefined);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/de/p/${slug}`, { waitUntil: "domcontentloaded" });
    const photo = page.locator("header .poster-hero-fade img").first();
    const look = await photo.evaluate((image) => {
      const style = getComputedStyle(image);
      const own = image.getBoundingClientRect();
      const frame = image.closest<HTMLElement>(".poster-hero-fade");
      const box = frame?.getBoundingClientRect();
      return {
        loaded: (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0,
        placeholder: style.backgroundImage,
        size: style.backgroundSize,
        covers: box !== undefined && own.top <= box.top && own.left <= box.left && own.right >= box.right && own.bottom >= box.bottom,
        frame: frame ? getComputedStyle(frame).backgroundColor : null,
        over: frame ? getComputedStyle(frame).backgroundImage : null,
        mask: frame ? getComputedStyle(frame).maskImage : null,
      };
    });
    expect(look.loaded).toBe(false);
    expect(look.covers).toBe(true);
    if (blur) {
      // The blurred photo covers the frame, as it did before the frame had a colour.
      expect(look.placeholder).toContain("data:image/svg+xml");
      expect(look.size).toBe("cover");
    } else {
      // No placeholder: the frame's colour shows only as a short fade at the top edge (the page's own colour over it
      // from a tenth of the way down), not as a block where the photo will be (ADR 0094).
      expect(look.placeholder).toBe("none");
      expect(look.frame).toBe(top);
      expect(look.over).toMatch(/^linear-gradient\(.*rgba\(0, 0, 0, 0\) 0%, rgb\(\d+, \d+, \d+\) 10%\)$/);
      expect(look.mask).toContain("linear-gradient");
    }
  });
}
