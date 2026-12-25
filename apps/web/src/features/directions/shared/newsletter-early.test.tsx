import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import de from "@/messages/de.json";

import { NewsletterForm, type FanForm } from "./islands";

/**
 * The newsletter example on a creator page, sent before the page's script is there: the browser sends the form itself.
 * As on sign-up (ADR 0130, item 10) `method="dialog"` makes that do nothing, so the page stays and what was typed stays
 * in it. e2e/early-input-app.spec.ts tries it in a browser. A real sign-up form (ADR 0122) works without JavaScript.
 */
const drawn = (fan?: FanForm) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
      <NewsletterForm locale="de" back="/mila" fan={fan} />
    </NextIntlClientProvider>,
  );

it("the newsletter example sends nothing by itself, and its field has no name that could reach the address bar", () => {
  const sample = drawn();
  expect(sample).toMatch(/<form [^>]*method="dialog"/);
  expect(sample).toMatch(/<input [^>]*type="email"/);
  expect(sample).not.toMatch(/<input [^>]*\bname=/);
});

it("a real sign-up form posts to our own route without JavaScript, never as an address", () => {
  const real = drawn({ page: "mila", block: "news", name: "Mila", privacy: "#fan-privacy" });
  expect(real).toMatch(/<form [^>]*action="\/api\/fans\/subscribe"[^>]*method="post"/);
  expect(real).toMatch(/<input [^>]*type="email"[^>]*name="email"/);
});
