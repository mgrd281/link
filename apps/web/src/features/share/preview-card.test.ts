import { beforeEach, describe, expect, it, vi } from "vitest";

import { desktopQrAddress, exampleQrUrl } from "@/features/creator/desktop-qr";
import { PREVIEWS } from "@/features/previews/registry";
import { siteUrl } from "@/lib/site-url";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { addressFit } from "./og-card";
import type * as OgCard from "./og-card";

type OgCardModule = typeof OgCard;

// What a preview's link card is drawn with (/[locale]/p/[slug]/opengraph-image): the address the page has today, as its
// desktop code says (F6), and a label that says what the page is (TRUTH-2): a prepared page says it is a preview, so a
// forwarded card never reads as the person's own page. The card's drawing is stubbed; its arguments are the test.

const drawn: { address: string; badge: string | undefined }[] = [];
vi.mock("./og-card", async (original) => ({
  ...(await original<OgCardModule>()),
  ogCard: vi.fn((props: { address: string; badge?: string | undefined }) => {
    drawn.push({ address: props.address, badge: props.badge });
    return new Response("card");
  }),
}));

const MESSAGES = { de, en, ar } as const;
interface Tree {
  [key: string]: string | Tree;
}
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: keyof typeof MESSAGES; namespace: string }) => {
    const messages: unknown = MESSAGES[locale];
    const scope = namespace.split(".").reduce<Tree>((tree, key) => tree[key] as Tree, messages as Tree);
    return (key: string, values: Record<string, string> = {}) => {
      const text = key.split(".").reduce<string | Tree>((tree, part) => (tree as Tree)[part] ?? "", scope);
      return (text as string).replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
    };
  },
}));

const { default: Image } = await import("@/app/[locale]/p/[slug]/opengraph-image");
const card = async (locale: string, slug: string) => {
  drawn.length = 0;
  await Image({ params: Promise.resolve({ locale, slug }) });
  const [one] = drawn;
  if (!one) throw new Error(`no card for ${locale}/${slug}`);
  return one;
};

beforeEach(() => {
  drawn.length = 0;
});

describe("a preview's link card", () => {
  it("shows the address its desktop code shows, for Chili Massage in every language", async () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const { address } = await card(locale, "chilimassage");
      expect(address, locale).toBe(desktopQrAddress(exampleQrUrl(siteUrl().origin, locale, "chilimassage")));
      expect(address, locale).toMatch(new RegExp(`/${locale}/p/chilimassage$`, "u"));
      // It fits the pill on one line, at 25 px on linkyo.app.
      expect(addressFit(address).text, locale).toBe(address);
    }
  });

  it("says a prepared page is a preview, in its own language", async () => {
    expect((await card("de", "chilimassage")).badge).toBe("Vorschau");
    expect((await card("en", "chilimassage")).badge).toBe("Preview");
    expect((await card("ar", "chilimassage")).badge).toBe("معاينة");
  });

  it("keeps the labels of concept pages and examples, and none on a page shown as its owner's own", async () => {
    const entries = Object.entries(PREVIEWS);
    const concept = entries.find(([, preview]) => preview.concept && "de" in preview.pages);
    const sample = entries.find(([, preview]) => preview.sample && "de" in preview.pages);
    const bare = entries.find(([, preview]) => preview.bare && "de" in preview.pages);
    if (!concept || !sample || !bare) throw new Error("a concept page, an example and a bare page are listed");
    expect((await card("de", concept[0])).badge).toMatch(/^Konzept · /u);
    expect((await card("de", sample[0])).badge).toMatch(/^Beispiel · /u);
    expect((await card("de", bare[0])).badge).toBeUndefined();
  });
});
