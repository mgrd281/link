import type { Profile } from "@linkyo/blocks";
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sampleKitPage } from "@/features/media-kit/sample";
import { clientMessages } from "@/i18n/client-messages";
import { kitAddress } from "@/lib/page-url";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { kitWords, type KitMessages } from "./kit-messages";

/*
 * The owner's full view (ADR 0095) prints the kit's public address, in its cover and on every sheet of paper, only
 * while brands can open it (`kitLive`): switched on, the page not paused and the kit not hidden by the team. Until
 * the team's answer is in, it prints none either: a PDF never carries an address that answers "not found".
 */

// The app's localized navigation needs Next's router, which Node alone does not have; links render plain.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/app/preview/media-kit",
}));
const site = vi.hoisted((): { value: unknown } => ({ value: null }));
vi.mock("../site-context", async (importOriginal) => ({ ...(await importOriginal<object>()), useSite: () => site.value }));
const store = vi.hoisted(() => ({ demo: false }));
vi.mock("@/features/account/store", async (importOriginal) => ({ ...(await importOriginal<object>()), accountStore: store }));
const team = vi.hoisted(() => ({ value: { hidden: false, known: true } }));
vi.mock("./moderation", async (importOriginal) => ({ ...(await importOriginal<object>()), useKitModeration: () => team.value }));

const { OwnerKitScreen } = await import("./owner-kit-screen");

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar } as unknown as Record<Locale, AbstractIntlMessages>;
const KIT_MESSAGES: KitMessages = { de: kitWords(MESSAGES.de), en: kitWords(MESSAGES.en), ar: kitWords(MESSAGES.ar) };
const NOW = new Date("2026-12-02T12:00:00Z");
const ADDRESS = kitAddress("mila");

const errors: unknown[] = [];
beforeEach(() => {
  errors.length = 0;
  store.demo = false;
  team.value = { hidden: false, known: true };
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** The full view of the account "mila", its kit switched on unless `profile` says otherwise. */
function render(profile: Partial<Profile> = {}): string {
  const sample = sampleKitPage("en");
  const page = { ...sample, profile: { ...sample.profile, username: "mila", mediaKit: { ...sample.profile.mediaKit, on: true }, ...profile } };
  site.value = {
    account: { username: "mila" },
    site: { updatedAt: NOW.toISOString() },
    doc: { profile: page.profile, blocks: page.blocks, sizes: {}, theme: { template: "atelier" } },
    previewPage: page,
  };
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: clientMessages(MESSAGES.en, "app"),
      timeZone: "Europe/Berlin",
      now: NOW,
      onError: (error: unknown) => errors.push(error),
      children: createElement(TooltipProvider, { children: createElement(OwnerKitScreen, { kitMessages: KIT_MESSAGES }) }),
    }),
  );
}

describe("the owner's full view prints the kit's address only while brands can open it (ADR 0095)", () => {
  it("prints it for a kit that is on, on a page that is not paused and not hidden by the team", () => {
    expect(render()).toContain(ADDRESS);
    expect(errors).toEqual([]);
  });

  it("prints none for a kit the team hid, even while it is switched on", () => {
    team.value = { hidden: true, known: true };
    const html = render();
    expect(html).not.toContain(ADDRESS);
    // The kit itself is still drawn for its owner.
    expect(html).toContain(`data-kit-enquiry="cover"`);
    expect(errors).toEqual([]);
  });

  it("prints none while the team's answer is not in yet", () => {
    team.value = { hidden: false, known: false };
    expect(render()).not.toContain(ADDRESS);
  });

  it("prints none for a kit that is off, on a paused page, or in the demo", () => {
    const sample = sampleKitPage("en");
    expect(render({ mediaKit: { ...sample.profile.mediaKit, on: false } })).not.toContain(ADDRESS);
    expect(render({ visibility: { paused: true } })).not.toContain(ADDRESS);
    store.demo = true;
    expect(render()).not.toContain(ADDRESS);
  });
});
