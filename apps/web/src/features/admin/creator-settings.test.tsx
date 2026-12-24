import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { PublishedPage } from "./data";
import type { PreparedDraft } from "./types";

/*
 * The settings of a draft while the list of published pages is on its way, could not be read, or is there: "after
 * publishing" and "Seite löschen" are only said of a page that is known not to be published.
 */
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>, usePathname: () => "/admin/creators/nova", useRouter: () => ({}) }));
vi.mock("@/features/app/site-context", () => ({ EditorProvider: ({ children }: { children: ReactNode }) => children, useSite: () => ({ flush: () => undefined }), useDoc: () => ({}) }));
vi.mock("@/features/app/sheets-lazy", () => ({ AddSheet: () => null, EditSheet: () => null }));
vi.mock("@/features/app/editor-screen", () => ({ EditorScreen: () => null }));
vi.mock("@/features/app/design-screen", () => ({ DesignScreen: () => null }));
vi.mock("@/features/app/preview", () => ({ PhonePreview: () => null }));
vi.mock("@/features/directions/poster/renderer", () => ({ PosterRenderer: () => null }));
vi.mock("./session", () => ({ useAdmin: () => ({ db: { drafts: {} }, me: { email: "mara@example.com" }, can: () => true }) }));
vi.mock("./live", () => ({ refreshLive: () => Promise.resolve(true), withTeam: (store: object) => store, liveStore: (first: unknown) => ({ subscribe: () => () => undefined, get: () => first, refresh: () => Promise.resolve(), forget: () => undefined }) }));

const { SettingsTab } = await import("./creator-screen");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
const DRAFT: PreparedDraft = {
  slug: "nova",
  name: { de: "Nova" },
  username: "nova",
  pages: { de: { profile: { username: "nova", displayName: "Nova", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [] } },
  theme: { template: "nocturne" },
  invites: [],
  verified: false,
  status: "draft",
  createdBy: "mara@example.com",
  updatedAt: "2026-12-20T10:00:00Z",
};
const LIVE = { slug: "nova" } as unknown as PublishedPage;
type Published = { status: "loading" } | { status: "error" } | { status: "ready"; pages: PublishedPage[] };

const draw = (published: Published, lang: (typeof LANGS)[number] = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <TooltipProvider>
        <SettingsTab draft={DRAFT} locale="de" server={published.status === "ready" ? published.pages[0] : undefined} published={{ ...published, reload: () => undefined }} onLanguage={() => undefined} />
      </TooltipProvider>
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");

describe("the settings of a draft", () => {
  it.each(LANGS)("say nothing about being published while nobody knows it (%s)", (lang) => {
    const { links, delete: remove } = FILES[lang].admin.creator;
    for (const status of ["loading", "error"] as const) {
      const drawn = draw({ status }, lang);
      for (const words of [links.live, links.notLive, `>${remove.button}<`]) expect(drawn, status).not.toContain(words);
      expect(drawn, status).toContain(remove.buttonLive);
      expect(drawn.includes("data-load-failed"), status).toBe(status === "error");
      expect(drawn.includes(FILES[lang].admin.creators.publishedError), status).toBe(status === "error");
    }
  });

  it("say it once the list is there", () => {
    const { links, delete: remove } = de.admin.creator;
    const fresh = draw({ status: "ready", pages: [] });
    for (const words of [links.notLive, remove.button]) expect(fresh).toContain(words);
    const live = draw({ status: "ready", pages: [LIVE] });
    for (const words of [links.live, remove.buttonLive, remove.bodyLive]) expect(live).toContain(words);
    expect(live).not.toContain(links.notLive);
  });
});
