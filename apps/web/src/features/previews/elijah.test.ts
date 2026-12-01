import { existsSync } from "node:fs";
import { join } from "node:path";

import { pageSchema, type Page } from "@linkyo/blocks";
import { isKitOn, kitEmail, kitReadiness, kitWork, reachGroups } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { toJson } from "@/lib/supabase/json";

import { firstSite } from "../account/site-builders";
import { parseTheme, toPublicPage } from "../creator/public-page";
import { cardSales, groupSections, unsold } from "../directions/poster/sections";
import { isProxiedImage } from "../directions/shared/remote-images";
import { findPrepared } from "./claim";
import { ELIJAH_THEME } from "./elijah";
import { previewPage } from "./registry";

/** Every picture a page shows: avatar, hero, products, the lookbook, video and short posters. */
function pictures(page: Page): string[] {
  const { avatar, hero } = page.profile;
  return [
    avatar.src,
    ...(hero ? [hero.src] : []),
    ...page.blocks.flatMap((block) => {
      switch (block.type) {
        case "product":
        case "card":
          return [block.image.src];
        case "about":
          return block.portrait ? [block.portrait.src] : [];
        case "gallery":
          return block.images.map((image) => image.src);
        case "video":
          return [block.poster.src];
        case "shorts":
          return block.items.map((item) => item.poster.src);
        default:
          return [];
      }
    }),
  ];
}

describe("Elijah Buchan's preview", () => {
  const pages = { en: previewPage("elijahbuchan", "en")?.page, de: previewPage("elijahbuchan", "de")?.page, ar: previewPage("elijahbuchan", "ar")?.page };

  it("is valid in English, German and Arabic; Arabic only on the Arabic page", () => {
    for (const [locale, page] of Object.entries(pages)) {
      expect(pageSchema.safeParse(page).success, locale).toBe(true);
      expect(page?.profile.locale).toBe(locale);
      const arabic = /[\u0600-\u06FF]/.test(JSON.stringify(page));
      expect(arabic, locale).toBe(locale === "ar");
    }
  });

  it("shows only pictures our optimizer re-serves (his channel, his brand's shop)", () => {
    for (const page of Object.values(pages)) {
      const sources = page ? pictures(page) : [];
      expect(sources.length).toBeGreaterThan(20);
      // His brand's shop clips are the exception: their first frames are bundled sample pictures (served by us too).
      for (const src of sources) expect(isProxiedImage(src) || /^sample:ex-clip-buchan-(rain|puffer|fleece)$/.test(src), src).toBe(true);
      // Never an animated GIF (the shop's first product pictures are): the optimizer passes those through whole.
      for (const src of sources.filter((source) => !source.startsWith("sample:"))) expect(new URL(src).pathname).not.toMatch(/\.gif$/i);
    }
  });

  it("links to his own channels and his brand's shop, and holds nothing that expires this week", () => {
    for (const page of Object.values(pages)) {
      const text = JSON.stringify(page);
      expect(text).toContain("https://buchan.store/");
      expect(text).toContain("https://www.tiktok.com/@elijah_buchan");
      // The Black Friday sale and the Porsche giveaway end on 30 Nov 2026.
      expect(text).not.toMatch(/black ?friday|1\+1|porsche|giveaway/i);
    }
  });

  it("has the same blocks in both languages, each page in its own language", () => {
    expect(pages.de?.blocks.map((block) => block.id)).toEqual(pages.en?.blocks.map((block) => block.id));
    expect(pages.ar?.blocks.map((block) => block.id)).toEqual(pages.en?.blocks.map((block) => block.id));
    // Every text a visitor reads differs between the pages, except names, handles and words German uses as they are.
    const same = new Set(["Elijah Buchan", "Lookbook", "Shop", "Videos", "Instagram", "TikTok", "info@buchan-official.com"]);
    const texts = (page: Page | undefined): string[] =>
      page
        ? [page.profile.bio, page.profile.tagline ?? "", ...(page.profile.stats ?? []).map((stat) => stat.label), ...page.blocks.flatMap((block) => ("title" in block && typeof block.title === "string" ? [block.title] : []))]
        : [];
    const de = new Set(texts(pages.de));
    const shared = texts(pages.en).filter((text) => de.has(text) && !same.has(text));
    expect(shared).toEqual([]);
  });

  // The audit of 30 Nov 2026 (ADR 0094): what his page says and in which order.
  type Locale = keyof typeof pages;
  const LOCALES = ["en", "de", "ar"] as const satisfies readonly Locale[];
  const page = (locale: Locale): Page => {
    const found = pages[locale];
    if (!found) throw new Error(`no ${locale} page`);
    return found;
  };
  const block = <T extends Page["blocks"][number]["type"]>(locale: Locale, id: string, type: T) => {
    const found = page(locale).blocks.find((candidate) => candidate.id === id);
    if (found?.type !== type) throw new Error(`no ${type} ${id} on the ${locale} page`);
    return found as Extract<Page["blocks"][number], { type: T }>;
  };

  it("says what he makes before anything else: one role line, the product in his words (item 4)", () => {
    expect(LOCALES.map((locale) => page(locale).profile.tagline)).toEqual(["Founder of BUCHAN · Ghent", "Gründer von BUCHAN · Gent", "مؤسس BUCHAN · غنت"]);
    expect(page("en").profile.bio).toBe("I design rain jackets whose cheetah print only appears in the rain.");
    expect(page("de").profile.bio).toBe("Ich entwerfe Regenjacken, deren Cheetah-Muster erst im Regen erscheint.");
    expect(page("ar").profile.bio).toBe("أصمّم سترات مطر لا يظهر نقش الفهد عليها إلا تحت المطر.");
    // Shop says where it leads and that it ships worldwide; never a legal right as a selling point, never a threshold.
    expect(LOCALES.map((locale) => block(locale, "shop", "link").subtitle)).toEqual(["buchan.store · Ships worldwide", "buchan.store · Weltweiter Versand", "\u200F\u2066buchan.store\u2069 · شحن إلى جميع أنحاء العالم"]);
    for (const locale of LOCALES) expect(block(locale, "shop", "link").subtitle).not.toMatch(/€|return|Rückgabe|إرجاع|14/);
  });

  it("puts the offer in the Members Club's title and the code at the end of its line, without a badge (item 22)", () => {
    expect(LOCALES.map((locale) => block(locale, "club", "link").title)).toEqual(["10% off your first order", "10\u00A0% auf deine erste Bestellung", "خصم 10% على طلبك الأول"]);
    for (const locale of LOCALES) {
      const club = block(locale, "club", "link");
      expect(club.badge).toBeUndefined();
      // The code never breaks away from its word.
      expect(club.subtitle).toMatch(/\u00A0WELCOME10$/);
      // And it is a code to copy, under the button, in every language (ADR 0094).
      expect(club.code).toBe("WELCOME10");
    }
    // His only code: the lime goes on one element.
    for (const locale of LOCALES) expect(page(locale).blocks.filter((item) => item.type === "link" && item.code !== undefined).map((item) => item.id)).toEqual(["club"]);
  });

  it("reads as five sections: Shop, Lookbook, Videos, About, Contact & more (item 6)", () => {
    const titles = (locale: Locale) => groupSections(page(locale).blocks).flatMap((section) => (section.title === null ? [] : [section.title]));
    expect(titles("en")).toEqual(["Shop", "Lookbook", "Videos", "About", "Contact & more"]);
    expect(titles("de")).toEqual(["Shop", "Lookbook", "Videos", "Über mich", "Kontakt & mehr"]);
    expect(titles("ar")).toEqual(["المتجر", "الإطلالات", "فيديوهات", "نبذة عني", "تواصل والمزيد"]);
    for (const locale of LOCALES) {
      expect(page(locale).blocks.some((candidate) => candidate.type === "timeline"), locale).toBe(false);
      // One title over the shorts and the long videos: the shorts bring none of their own.
      expect(block(locale, "shorts", "shorts").title).toBeUndefined();
      // The story is one paragraph, so it is set in one size.
      expect(block(locale, "story", "about").text).not.toMatch(/\n/);
      // BUCHAN's own accounts open the last section, then his YouTube channel (no longer the Videos section's action).
      const last = groupSections(page(locale).blocks).at(-1);
      expect(last?.items.map((item) => (item.kind === "block" ? item.block.id : item.kind))).toEqual(["brand-instagram", "brand-tiktok", "youtube", "contact", "vinted"]);
      expect(block(locale, "youtube", "link").url).toBe("https://www.youtube.com/@elijahbuchan");
    }
  });

  it("opens Shop with the rain card, then four products at their regular prices, then what an order costs (items 7, 8, 45)", () => {
    for (const locale of LOCALES) {
      // What the page draws: the rain card sells the black jacket (audit item 8), so that product is in the card.
      const { blocks } = page(locale);
      const sales = cardSales(blocks);
      expect([...sales].map(([card, product]) => [card, product.id]), locale).toEqual([["rain-test", "product-rain-jacket-black"]]);
      const sold = sales.get("rain-test");
      expect(sold?.url).toBe(block(locale, "rain-test", "card").url);
      expect(sold?.price).toBe(139);
      const shop = groupSections(unsold(blocks, sales)).find((section) => section.id === "store");
      expect(shop?.items.map((item) => (item.kind === "block" ? item.block.id : item.kind)), locale).toEqual(["rain-test", "shop-clips", "products", "shipping"]);
      // BUCHAN's own clips under the card: served by us (sample clips), each leading to the product it shows.
      const clips = block(locale, "shop-clips", "shorts").items;
      expect(clips.map((clip) => [clip.motion?.src, clip.poster.src, clip.url.replace("https://buchan.store/products/", "")])).toEqual([
        ["sample:motion-buchan-rain", "sample:ex-clip-buchan-rain", "water-reactive-cheetah-rain-jacket-pink"],
        ["sample:motion-buchan-puffer", "sample:ex-clip-buchan-puffer", "water-reactive-cheetah-puffer-brown"],
        ["sample:motion-buchan-fleece", "sample:ex-clip-buchan-fleece", "reversible-buchan-fleece-brown-black"],
      ]);
      for (const clip of clips) expect(existsSync(join(process.cwd(), "public", "media", "motion", `${clip.motion?.src.replace("sample:motion-", "") ?? ""}.mp4`))).toBe(true);
      const products = shop?.items.flatMap((item) => (item.kind === "products" ? item.blocks : [])) ?? [];
      // The shop's best-selling order on 30 Nov 2026; never a sale price, and no second way to the rain card's jacket.
      expect(products.map((product) => [product.url.replace("https://buchan.store/products/", ""), product.price])).toEqual([
        ["water-reactive-cheetah-rain-jacket-burgundy", 139],
        ["buchan-bracelet", 34],
        ["buchan-bram-fleece", 129],
        ["reversible-beanie-black-1", 34],
      ]);
      expect(products.map((product) => product.url)).not.toContain(block(locale, "rain-test", "card").url);
      // A number and its unit stay on one line.
      expect(block(locale, "rain-test", "card").description).toMatch(/7[,.]?000\u00A0(mm|مم)\.$/);
      expect(block(locale, "rain-test", "card").description).not.toMatch(/fully waterproof|vollständig|بالكامل/i);
    }
    expect(LOCALES.map((locale) => block(locale, "shipping", "text").text)).toEqual([
      "Free shipping from €150 · ships worldwide",
      "Preise inkl. MwSt. · Versandkostenfrei ab 150\u00A0€ · Weltweiter Versand · Shop auf Englisch",
      "شحن مجاني للطلبات من \u2066150\u00A0€\u2069 · شحن لكل العالم · المتجر بالإنجليزية",
    ]);
  });

  it("leads the shorts with the proof, shows no view counts and keeps the facts honest (items 6, 9, 10)", () => {
    for (const locale of LOCALES) {
      const shorts = block(locale, "shorts", "shorts").items;
      expect(shorts.map((short) => short.url.replace("https://www.youtube.com/shorts/", ""))).toEqual(["oJ4p-VoGE_4", "Zlpa3laGVt0", "XHtPviOVGgk", "GCsu4zFa_9E", "1FZKItC8NYw"]);
      expect(shorts.every((short) => short.views === undefined)).toBe(true);
      // Shipping and returns left the story for the line under the products; the registered design joined it.
      const facts = block(locale, "story", "about").facts ?? [];
      expect(facts).toHaveLength(3);
      expect(JSON.stringify(facts)).not.toMatch(/€|14/);
      // The collaborations, the capsule's 13 stores in its role, the sponsored post said as one, the shoes linked to their shorts.
      const brands = block(locale, "collaborations", "brands").items;
      expect(brands.map((brand) => brand.name)).toEqual(["Joost Klein", "America Today", "ACID", "KBC"]);
      expect(brands[1]?.role).toMatch(/13/);
      expect(brands.map((brand) => brand.url)).toEqual(["https://www.youtube.com/shorts/1FZKItC8NYw", undefined, "https://www.youtube.com/shorts/GCsu4zFa_9E", undefined]);
    }
    expect(LOCALES.map((locale) => block(locale, "collaborations", "brands").items[3]?.role)).toEqual(["Sponsored post", "Gesponserter Beitrag", "منشور مموَّل"]);
    expect(LOCALES.map((locale) => block(locale, "collaborations-title", "text").text)).toEqual(["Collaborations", "Kooperationen", "تعاونات"]);
    expect(LOCALES.map((locale) => block(locale, "story", "about").facts?.[2])).toEqual([
      { label: "Protected", value: "Registered EU design" },
      { label: "Geschützt", value: "Eingetragenes EU-Design" },
      { label: "محمي", value: "تصميم مسجّل في الاتحاد الأوروبي" },
    ]);
  });

  it("lets every Arabic line run right to left: its first strong letter is Arabic, or a right-to-left mark", () => {
    const { profile, blocks } = page("ar");
    const lines = [
      profile.bio,
      profile.tagline ?? "",
      ...(profile.stats ?? []).map((stat) => stat.label),
      ...blocks.flatMap((candidate): string[] => {
        switch (candidate.type) {
          case "link":
            return [candidate.title, candidate.subtitle ?? ""];
          case "card":
            return [candidate.title, candidate.description ?? ""];
          case "text":
            return [candidate.text];
          case "about":
            return [candidate.title ?? "", candidate.text, ...(candidate.facts ?? []).flatMap((fact) => [fact.label, fact.value])];
          case "brands":
            return candidate.items.map((item) => item.role ?? "");
          case "shorts":
            return candidate.items.map((item) => item.title);
          case "header":
          case "product":
          case "video":
            return [candidate.title];
          default:
            return [];
        }
      }),
    ];
    // `dir="auto"` takes the first strong letter, even one inside an isolate (U+2066 … U+2069).
    const first = (line: string) => /[A-Za-z\u00C0-\u024F\u0600-\u06FF\u200F]/u.exec(line)?.[0] ?? "";
    const wrong = lines.filter((line) => /[\u0600-\u06FF]/u.test(line) && !/[\u0600-\u06FF\u200F]/u.test(first(line)));
    expect(wrong).toEqual([]);
  });

  it("opens as his own account with his business e-mail, without the example badge", () => {
    const result = findPrepared({ email: "Info@Buchan-Official.com", username: "x", locale: "en" });
    expect(result.kind).toBe("match");
    if (result.kind !== "match") return;
    expect(result.username).toBe("elijahbuchan");
    expect(result.page.profile.verified).toBe(false);
    // Anyone else asking for his address finds it reserved for him.
    expect(findPrepared({ email: "someone@example.com", username: "ElijahBuchan", locale: "en" }).kind).toBe("reserved");
  });

  // Audit item 42: the handover (invite, claim, first site, the sites row, the public page) keeps the
  // canvas desktop and BUCHAN's colours, the lime spot included, and shows no verified mark.
  it("keeps the canvas desktop and his brand colours from the invite to his public page", () => {
    const claim = findPrepared({ email: "info@buchan-official.com", username: "elijahbuchan", locale: "en" });
    expect(claim.kind).toBe("match");
    if (claim.kind !== "match") return;
    const expected = { ...ELIJAH_THEME, desktop: "canvas" };
    expect(claim.theme).toEqual(expected);
    const site = firstSite({ username: claim.username, email: "info@buchan-official.com", locale: "en", prepared: { page: claim.page, theme: claim.theme } });
    expect(site.theme).toEqual(expected);
    expect(site.page.profile.verified).toBe(false);
    // As the sites row stores it (JSON) and the public page reads it back (parseTheme).
    const stored = parseTheme(toJson(site.theme));
    expect(stored).toEqual(expected);
    const resolved = resolveCreatorTheme(stored);
    expect(resolved.palette.spot).toBe(expected.spot);
    expect(resolved.layout.desktop).toBe("canvas");
    // The compact bar's Shop (audit item 21) travels with the page: the profile's barAction and the link's own words.
    const shown = toPublicPage({ page: toJson(site.page), theme: toJson(site.theme) });
    expect(shown?.page.profile.barAction).toBe("shop");
    const shop = shown?.page.blocks.find((block) => block.id === "shop");
    expect(shop?.type === "link" ? shop.barLabel : undefined).toBe("Shop");
  });

  it("offers Shop in the compact bar, in its own short words, in every language (item 21)", () => {
    const words = { en: "Shop", de: "Shop", ar: "تسوّق" } as const;
    for (const [locale, page] of Object.entries(pages) as [keyof typeof words, Page | undefined][]) {
      expect(page?.profile.barAction, locale).toBe("shop");
      const shop = page?.blocks.find((block) => block.id === "shop");
      expect(shop?.type === "link" ? shop.barLabel : undefined, locale).toBe(words[locale]);
      // The bar's button is named by the title, which holds those words (WCAG 2.5.3).
      expect(shop?.type === "link" ? shop.title.toLowerCase().includes(words[locale].toLowerCase()) : false, locale).toBe(true);
    }
  });

  // ADR 0095: his media kit, from the facts in the header of elijah.ts only.
  const kit = (locale: Locale) => {
    const found = page(locale).profile.mediaKit;
    if (!found) throw new Error(`no media kit on the ${locale} page`);
    return found;
  };

  it("has a media kit with his recorded figures only, as of 29 Nov 2026", () => {
    for (const locale of LOCALES) {
      const { reach = [], collabs = [], reachAsOf, on } = kit(locale);
      expect(on, locale).toBe(true);
      expect(reachAsOf).toBe("2026-11-29");
      expect(reach.map((account) => [account.id, account.platform, account.handle, account.url, account.group ?? null, account.metric, account.value ?? null, account.extra ?? null])).toEqual([
        ["tiktok", "tiktok", "@elijah_buchan", "https://www.tiktok.com/@elijah_buchan", null, "followers", 83_117, { metric: "likes", value: 2_500_000 }],
        ["instagram", "instagram", "@elijah_buchan", "https://www.instagram.com/elijah_buchan/", null, "followers", 68_000, null],
        // His channel's subscriber count was not recorded: his to fill, never derived.
        ["youtube", "youtube", "@elijahbuchan", "https://www.youtube.com/@elijahbuchan", null, "subscribers", null, null],
        ["brand-instagram", "instagram", "@buchan", "https://www.instagram.com/buchan/", "BUCHAN", "followers", 678_000, null],
        ["brand-tiktok", "tiktok", "@buchan", "https://www.tiktok.com/@buchan", "BUCHAN", "followers", 102_700, null],
      ]);
      expect(collabs.map((collab) => [collab.brand, collab.year ?? null, collab.url ?? null])).toEqual([
        ["America Today", 2025, null],
        ["KBC", 2026, null],
        ["Joost Klein", null, "https://www.youtube.com/shorts/1FZKItC8NYw"],
        ["ACID", null, "https://www.youtube.com/shorts/GCsu4zFa_9E"],
      ]);
      // What each was, in the page's own words; the capsule's year stands in its own column.
      const roles = block(locale, "collaborations", "brands").items.map((item) => item.role);
      expect(collabs.map((collab) => collab.work)).toEqual([collabs[0]?.work, roles[3], roles[0], roles[2]]);
      expect(collabs[0]?.work).not.toMatch(/2025/);
    }
    expect(LOCALES.map((locale) => kit(locale).collabs?.[0]?.work)).toEqual(["Capsule collection · 13 stores", "Capsule-Kollektion · 13 Läden", "تشكيلة كبسولة · 13 متجرًا"]);
  });

  it("leaves empty in his media kit what he has to fill in himself", () => {
    for (const locale of LOCALES) {
      const found = kit(locale);
      for (const key of ["intro", "topics", "languages", "audience", "offers", "currency", "vat", "email", "representedBy", "reply", "status", "statusUntil", "quotes", "headline", "footerLink"] as const) {
        expect(found[key], `${locale} ${key}`).toBeUndefined();
      }
      expect(found.reach?.find((account) => account.platform === "youtube")?.value).toBeUndefined();
      // Brands write to the business e-mail of his link block "contact".
      expect(kitEmail(page(locale))).toBe("info@buchan-official.com");
      expect(kitReadiness(page(locale))).toEqual({ email: true, reach: true });
    }
  });

  it("shows his own accounts under his name and BUCHAN's under the brand's, the YouTube channel only to him", () => {
    const titled = (mode: "public" | "preview" | "owner") => reachGroups(kit("en"), "Elijah Buchan", mode).map((group) => [group.title, group.items.map((account) => account.id)]);
    expect(titled("preview")).toEqual([
      ["Elijah Buchan", ["tiktok", "instagram"]],
      ["BUCHAN", ["brand-instagram", "brand-tiktok"]],
    ]);
    expect(titled("public")).toEqual(titled("preview"));
    expect(titled("owner")[0]).toEqual(["Elijah Buchan", ["tiktok", "instagram", "youtube"]]);
  });

  it("shows four pieces of his own work in his media kit, none of them a collaboration's proof", () => {
    const proofs = kit("en").collabs?.flatMap((collab) => (collab.url ? [collab.url] : [])) ?? [];
    expect(proofs).toHaveLength(2);
    for (const locale of LOCALES) {
      const work = kitWork(page(locale), { base: `/${locale}/p/elijahbuchan` });
      expect(work.map((tile) => tile.href), locale).toEqual([
        "https://www.youtube.com/shorts/oJ4p-VoGE_4",
        "https://www.youtube.com/shorts/Zlpa3laGVt0",
        "https://www.youtube.com/shorts/XHtPviOVGgk",
        "https://buchan.store/products/cheetah-rain-jacket-water-reactive",
      ]);
      for (const tile of work) expect(proofs, tile.href).not.toContain(tile.href);
      expect(work.map((tile) => tile.title)).toEqual([...block(locale, "shorts", "shorts").items.slice(0, 3).map((item) => item.title), block(locale, "rain-test", "card").title]);
    }
  });

  it("links each headline number to where it can be checked", () => {
    for (const locale of LOCALES) {
      expect(page(locale).profile.stats?.map((stat) => stat.url)).toEqual(["https://www.tiktok.com/@elijah_buchan", "https://www.tiktok.com/@elijah_buchan", "https://www.instagram.com/buchan/"]);
    }
  });

  it("hands his media kit over with every value, switched off: public only once he switches it on", () => {
    const claim = findPrepared({ email: "info@buchan-official.com", username: "elijahbuchan", locale: "en" });
    expect(claim.kind).toBe("match");
    if (claim.kind !== "match") return;
    const { on: _on, ...prepared } = kit("en");
    expect(claim.page.profile.mediaKit).toEqual(prepared);
    const site = firstSite({ username: claim.username, email: "info@buchan-official.com", locale: "en", prepared: { page: claim.page, theme: claim.theme } });
    // As the sites row stores it, the kit keeps every value…
    const stored = toJson(site.page) as { profile: { mediaKit?: unknown } };
    expect(stored.profile.mediaKit).toEqual(prepared);
    // …and his public page carries none of it until he switches it on.
    const shown = toPublicPage({ page: stored, theme: toJson(site.theme) });
    expect(shown?.page.profile).not.toHaveProperty("mediaKit");
    expect(shown && isKitOn(shown.page.profile)).toBe(false);
    const switchedOn = toPublicPage({ page: { ...stored, profile: { ...stored.profile, mediaKit: { ...prepared, on: true } } }, theme: toJson(site.theme) });
    expect(switchedOn?.page.profile.mediaKit?.reach).toHaveLength(5);
  });

  it("ends Shop in every product, one action, the other sections none (item 25; Videos' action moved to Contact & more)", () => {
    const words = { en: "All products", de: "Alle Produkte", ar: "كل المنتجات" } as const;
    for (const locale of LOCALES) {
      const headers = (pages[locale]?.blocks ?? []).filter((candidate) => candidate.type === "header");
      expect(headers.map((header) => [header.id, header.action?.label ?? null, header.action?.url ?? null]), locale).toEqual([
        ["store", words[locale], "https://buchan.store/collections/all"],
        ["videos", null, null],
        ["more", null, null],
      ]);
    }
  });

});
