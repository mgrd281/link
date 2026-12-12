import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { ConsentAsk } from "./connect-screen";

/**
 * The consent's sentence about who asks (ADR 0126) in three languages, rendered in Node: the app's own name in a
 * <bdi> of its own direction (it may name itself in Arabic), the @handle and the address the browser goes back to in
 * a left-to-right <bdi>. Without it an Arabic line shows the handle's "@" and an address of figures (127.0.0.1:9) on
 * the wrong side of the sentence's full stop.
 */

const FILES = { de, en, ar } as const;

const render = (locale: keyof typeof FILES, name: string) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={FILES[locale]} timeZone="UTC">
      <ConsentAsk name={name} username="mcp-live-ed241ef927" host="127.0.0.1:9" />
    </NextIntlClientProvider>,
  );

describe("ConsentAsk", () => {
  it.each(["de", "en", "ar"] as const)("isolates the handle and the address left to right and the app's name in its own direction (%s)", (locale) => {
    const html = render(locale, "Testassistent E2E");
    expect(html).toContain('<bdi dir="ltr">@mcp-live-ed241ef927</bdi>');
    expect(html).toContain('<bdi dir="ltr">127.0.0.1:9</bdi>');
    expect(html).toContain("<bdi>Testassistent E2E</bdi>");
    // Nothing of the three outside its <bdi>.
    const outside = html.replace(/<bdi[^>]*>[\s\S]*?<\/bdi>/g, "");
    expect(outside).not.toMatch(/mcp-live|127\.0\.0\.1|Testassistent/);
  });

  it("keeps an Arabic app name in its own direction, not forced left to right", () => {
    expect(render("ar", "مساعدي")).toContain("<bdi>مساعدي</bdi>");
  });
});
