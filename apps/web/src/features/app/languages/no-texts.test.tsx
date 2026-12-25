import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { NoTexts } from "./languages-screen";
import { languageStatus } from "./texts";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/app/languages",
}));

const MESSAGES = { de, ar } as const;
const render = (locale: keyof typeof MESSAGES) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="Europe/Berlin">
      <NoTexts />
    </NextIntlClientProvider>,
  );

describe("a page with nothing to translate yet (ADR 0124)", () => {
  it("never says 0 of 0: an added language's row says there is nothing to translate yet", () => {
    expect(languageStatus({ done: 0, total: 0 })).toBe("noTexts");
    expect(languageStatus({ done: 0, total: 3 })).toBe("waiting");
    expect(languageStatus({ done: 2, total: 3 })).toBe("progress");
    for (const messages of Object.values(MESSAGES)) expect(messages.app.languages.list.noTexts).not.toMatch(/\d/);
  });

  for (const locale of ["de", "ar"] as const) {
    it(`${locale}: one empty state with the way to the editor, and no progress, no count, no AI`, () => {
      const words = MESSAGES[locale].app.languages;
      const html = render(locale);
      // The heading takes the editor's place (adding a language moves the focus to it).
      expect(html).toContain(`<h2 id="languages-editor" tabindex="-1"`);
      expect(html).toContain(words.empty.title);
      expect(html).toContain(words.empty.body);
      // A dashboard link: to the editor, body coloured and bold, with an icon, hovering with the link colour; no underline.
      const link = /<a href="([^"]+)" class="([^"]+)">(.*?)<\/a>/.exec(html);
      expect(link?.[1]).toBe("/app/editor");
      expect(link?.[2]).toContain("font-semibold");
      expect(link?.[2]).toContain("text-link");
      expect(link?.[2]).toContain("hover:text-link-hover");
      expect(link?.[2]).not.toMatch(/underline/);
      expect(link?.[3]).toContain("<svg");
      expect(link?.[3]).toContain(words.empty.action);
      // Nothing that counts or offers to translate.
      expect(html).not.toContain('role="progressbar"');
      expect(html).not.toContain(words.ai.nothingEmpty);
      expect(html).not.toContain(words.ai.action);
      expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\d/);
    });
  }
});
