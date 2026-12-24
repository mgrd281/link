import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { FormWaiting } from "./form-waiting";
import { LoginForm } from "./login-form";
import { SignupForm } from "./signup-form";

// The localized navigation needs Next's router.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children?: ReactNode }) => <a href={href} className={className}>{children}</a>,
  useRouter: () => ({ prefetch: () => undefined, replace: () => undefined }),
  usePathname: () => "/login",
}));

// As in the live site, where the terms and the privacy policy are links.
vi.mock("@/features/legal/company", async (original) => ({ ...(await original<object>()), legalLinksVisible: true }));

const drawn = (locale: string, messages: typeof de, node: ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Berlin">
      {node}
    </NextIntlClientProvider>,
  );
const words = (html: string) => html.replace(/<label.*?<\/label>/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const bold = (html: string) => [...html.matchAll(/<(a|span)\b[^>]*\bfont-semibold\b[^>]*>([^<]+)<\/\1>/g)].map((match) => match[2]);
const heading = (html: string) => /<h1.*?<\/p>/s.exec(html)?.[0];

describe("what stands in the form's place while the page loads itself anew", () => {
  it.each([
    ["de", de],
    ["en", en],
    ["ar", ar],
  ])("is the form's title, its words and its controls as blocks, so it is as high as the form (%s)", (locale, messages) => {
    for (const [form, real] of [["login", <LoginForm key="l" />], ["signup", <SignupForm key="s" />]] as const) {
      const waiting = drawn(locale, messages, <FormWaiting form={form} />);
      const shown = drawn(locale, messages, real);
      expect(heading(waiting), form).toBeDefined();
      expect(heading(waiting), form).toBe(heading(shown));
      // As many controls of the form's height, and the same words around them: the button's is the one that is not there.
      const controls = (html: string) => html.match(/\bh-control-xl\b/g)?.length;
      expect(controls(waiting), form).toBe(2);
      expect(controls(waiting), form).toBe(controls(shown));
      expect(words(waiting).replace(` ${messages.auth.loading}`, "").replace(messages.auth.loading, ""), form).toBe(words(shown.replace(/<button.*?<\/button>/gs, "")));
      // In the same weight, so every sentence takes as many lines.
      expect(bold(waiting), form).toHaveLength(form === "signup" ? 3 : 1);
      expect(bold(waiting), form).toEqual(bold(shown));
      // A screen reader is told; nothing can be typed or tapped in a document that is about to go.
      expect(waiting, form).toContain(`<span role="status" class="sr-only">${messages.auth.loading}</span>`);
      expect(waiting, form).not.toMatch(/<(?:a|button|input|form)\b/);
    }
  });

  it("has its place on every page of this area, so none of them goes on in a document with another policy", () => {
    const area = path.resolve(import.meta.dirname, "../../../app/[locale]/(auth)");
    const pages = readdirSync(area, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("page.tsx"));
    expect(pages.sort()).toEqual(["login/page.tsx", "signup/page.tsx"]);
    for (const page of pages) expect(readFileSync(path.join(area, page), "utf8"), page).toContain(`<OwnDocument fits={fittingStart("signIn")} fallback={<FormWaiting form="${path.dirname(page)}" />}>`);
  });
});
