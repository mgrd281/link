import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import de from "@/messages/de.json";

import { NewsletterFormIsland } from "./players";

/**
 * The newsletter example on a creator page, sent before the page's script is there: the browser sends the form itself.
 * As on sign-up (ADR 0130, item 10) `method="dialog"` makes that do nothing, so the page stays and what was typed stays
 * in it. e2e/early-input-app.spec.ts tries it in a browser.
 */
it("the newsletter example sends nothing by itself, and its field has no name that could reach the address bar", () => {
  const classes = { row: "", field: "", input: "", submit: "", example: "", exampleIcon: "" };
  const drawn = renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
      <NewsletterFormIsland icons={{ email: null, submit: null, promise: null, info: null }} classes={classes} />
    </NextIntlClientProvider>,
  );
  expect(drawn).toMatch(/<form [^>]*method="dialog"/);
  expect(drawn).toMatch(/<input [^>]*type="email"/);
  expect(drawn).not.toMatch(/<input [^>]*\bname=/);
});
