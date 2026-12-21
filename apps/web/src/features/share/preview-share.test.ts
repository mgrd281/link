import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";

import { ADDRESS_ROOM, addressFit, photoFade } from "./og-card";

// A prepared page's link preview (/[locale]/p/[slug]/opengraph-image): kept out of search like the page itself, its
// photo fading into the card without a grey band, its address on one line, and an Arabic title that a preview reads
// right to left.

describe("a prepared page's share card", () => {
  it("is kept out of image search, like the page it belongs to (noindex)", async () => {
    const config = (await import("../../../next.config")).default;
    const headers = (await config.headers?.()) ?? [];
    const rule = headers.find((entry) => entry.source === "/:locale(de|en|ar)/p/:slug/opengraph-image");
    expect(rule?.headers).toEqual([{ key: "X-Robots-Tag", value: "noindex, noimageindex" }]);
  });

  it("fades the photo into the card from the card's own colour made transparent, never through grey", () => {
    expect(photoFade(false, "#FAF5F0")).toBe("linear-gradient(to right, #FAF5F000 62%, #FAF5F0)");
    expect(photoFade(true, "#FAF5F0")).toBe("linear-gradient(to left, #FAF5F000 62%, #FAF5F0)");
    // Every template's page colour is six-digit hex, so its transparent form is a colour too.
    for (const template of TEMPLATE_IDS) {
      for (const rtlScript of [false, true]) expect(resolveCreatorTheme({ template }, { rtlScript }).palette.bg, template).toMatch(/^#[0-9A-Fa-f]{6}$/u);
    }
  });

  it("sets its address on one line beside Linkyo's mark: 28 px when it fits, smaller for a prepared page's longer one", () => {
    // Geist SemiBold measured: "linkyo.app/de/p/chilimassage" is 403 px at 28 px, more than the pill's 375 px of room,
    // so it broke after "/p/". The fit reckons 0.53 em a character, a little more than Geist's 0.51 for addresses.
    expect(ADDRESS_ROOM).toBe(375);
    for (const locale of ["de", "en", "ar"]) {
      const address = `linkyo.app/${locale}/p/chilimassage`;
      const fit = addressFit(address);
      expect(fit.text, locale).toBe(address);
      expect(fit.size, locale).toBe(25);
      expect(Math.round(fit.size * 0.514 * address.length), locale).toBeLessThanOrEqual(ADDRESS_ROOM);
    }
    // A claimed page's short address keeps the card's 28 px.
    expect(addressFit("linkyo.app/chilimassage")).toEqual({ size: 28, text: "linkyo.app/chilimassage" });
    // Never under 20 px: what does not fit then is cut short with "…".
    const long = addressFit(`linkyo.app/de/p/${"a".repeat(40)}`);
    expect(long.size).toBe(20);
    expect(long.text).toMatch(/…$/u);
    expect(long.text.length * 20 * 0.53).toBeLessThanOrEqual(ADDRESS_ROOM);
  });

  it("opens its Arabic title with an Arabic word, so a preview reads it right to left", () => {
    expect(ar.preview.ogTitle.prepared).toBe("صفحة {name} على Linkyo");
    expect(ar.preview.ogTitle.concept).toBe("تصوّر: {name} على Linkyo");
    for (const title of [ar.preview.ogTitle.prepared, ar.preview.ogTitle.concept]) expect(title).toMatch(/^\p{Script=Arabic}/u);
  });
});
