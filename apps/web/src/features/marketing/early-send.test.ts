/**
 * A form sent before the page's scripts are there is sent by the browser alone. The home page's address form then opens
 * sign-up with the name (never with an e-mail address); a form that carries an e-mail address, a password or a message does
 * nothing at all, so its words stay in the fields and out of the address bar (ADR 0130, item 10).
 */
import { NextIntlClientProvider } from "next-intl";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type * as Shared from "@/features/account/auth/shared";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

const address = vi.hoisted(() => ({ search: "" }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", Link: "a" }));
// The server knows no query; here sign-up is drawn with one, as the browser draws it a moment later.
vi.mock("@/features/account/auth/shared", async (original) => ({
  ...(await original<typeof Shared>()),
  useSearchParam: (name: string) => new URLSearchParams(address.search).get(name) ?? "",
}));

const { LoginForm } = await import("@/features/account/auth/login-form");
const { SignupForm } = await import("@/features/account/auth/signup-form");
const { ContactForm } = await import("@/features/contact/contact-form");
const { CancelForm } = await import("@/features/legal/cancel-form");
const { WithdrawForm } = await import("@/features/legal/withdraw-form");
const { ReportForm } = await import("@/features/moderation/report-form");
const { ClaimForm } = await import("./claim-form");
const { TryAiPanel } = await import("./try-ai-panel");

const MESSAGES = { de, en, ar };
const draw = <P extends object>(component: FunctionComponent<P>, props: P, locale: keyof typeof MESSAGES = "en") =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", children: createElement(component, props) }));
const formTag = (html: string) => /<form[^>]*>/.exec(html)?.[0] ?? "";

describe("the home page's address form, sent by the browser alone", () => {
  it("opens the sign-up of its own language, with what was typed in the parameter sign-up reads", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const html = draw(ClaimForm, { id: "hero-claim" }, locale);
      const form = formTag(html);
      expect(form).toContain(`action="/${locale}/signup"`);
      // GET, the default: the name is public anyway. No novalidate: the pattern below has to hold.
      expect(form).not.toMatch(/method|novalidate/i);
      expect(html.match(/ name="[^"]*"/g)).toEqual([' name="name"']);
    }
  });

  it("goes nowhere with an e-mail address, and lets through whatever an address can be made of", () => {
    const pattern = /pattern="([^"]*)"/.exec(draw(ClaimForm, { id: "hero-claim" }))?.[1] ?? "";
    // As a browser reads the attribute: the whole value, with the v flag.
    const allows = (typed: string) => new RegExp(`^(?:${pattern})$`, "v").test(typed);
    for (const typed of ["nora@example.com", " nora@example.com ", "Nora <nora@example.com>", "n@x"]) expect([typed, allows(typed)]).toEqual([typed, false]);
    for (const typed of ["", "nora-muller", "Nora Müller", "@nora", "linkyo.app/@nora", "https://linkyo.app/nora", "Nora @ Home", "متجر سارة"]) expect([typed, allows(typed)]).toEqual([typed, true]);
  });

  it("sign-up makes the same address of it as the form itself does", () => {
    // As the browser writes it into the address.
    address.search = new URLSearchParams({ name: "Nora Müller" }).toString();
    const named = draw(SignupForm, {});
    address.search = new URLSearchParams({ name: "متجر سارة" }).toString();
    const none = draw(SignupForm, {});
    address.search = "";
    expect(named).toContain("linkyo.app/nora-muller");
    expect(none).not.toContain("data-claimed-address");
  });
});

describe("a form with private words, sent by the browser alone", () => {
  const forms: [string, string][] = [
    ["sign-up", draw(SignupForm, {})],
    ["sign-in", draw(LoginForm, {})],
    ["/kontakt", draw(ContactForm, { contact: "hello@example.com", policy: null, marker: null })],
    ["/melden", draw(ReportForm, { contact: "hello@example.com", markers: { privacy: null, process: null } })],
    ["/kuendigen", draw(CancelForm, {})],
    ["/widerruf", draw(WithdrawForm, {})],
    ["the link for the AI", draw(TryAiPanel, { state: null, source: "recording" })],
  ];

  it.each(forms)("%s goes nowhere", (_, html) => {
    // Outside a <dialog> this method does nothing: no new page, nothing in the address bar, every field as it was.
    expect(formTag(html)).toContain('method="dialog"');
    expect(html.match(/<form/g)).toHaveLength(1);
  });

  it("no password field is there before the scripts are", () => {
    expect(draw(LoginForm, {})).not.toContain('type="password"');
  });
});
