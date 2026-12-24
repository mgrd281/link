import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { CustomersGate, KpiSkeleton } from "./gate";

/*
 * What stands in place of the customers' figures while they are read, when they could not be, and above the ones from
 * before. What a press on "Neu laden" does is in e2e/admin-failures-app.spec.ts.
 */
vi.mock("../live", () => ({ refreshLive: () => Promise.resolve(true) }));

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;

const html = (node: React.ReactElement, lang: (typeof LANGS)[number] = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      {node}
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");

/** The gate around figures that say when they were asked for. */
function gate(state: { ready: boolean; failed: boolean; turned?: boolean }, lang: (typeof LANGS)[number] = "de") {
  const figures = vi.fn(() => <b>0 Kunden</b>);
  const drawn = html(
    <CustomersGate {...state} skeleton={<i>skeleton</i>}>
      {figures}
    </CustomersGate>,
    lang,
  );
  return { drawn, asked: figures.mock.calls.length };
}

describe("CustomersGate", () => {
  it("shows the skeleton while nothing is there, and does not draw the figures", () => {
    const { drawn, asked } = gate({ ready: false, failed: false });
    expect(drawn).toBe("<i>skeleton</i>");
    expect(asked).toBe(0);
  });

  it.each(LANGS)("says that it failed, never 0 customers (%s)", (lang) => {
    const { drawn, asked } = gate({ ready: false, failed: true }, lang);
    expect(drawn).toContain("data-load-failed");
    expect(drawn).toContain(FILES[lang].app.crash.title);
    expect(drawn).toContain(FILES[lang].app.crash.retry);
    expect(drawn).not.toContain("skeleton");
    expect(asked).toBe(0);
  });

  it.each(LANGS)("keeps the figures from before under a note that says so (%s)", (lang) => {
    const { drawn, asked } = gate({ ready: true, failed: true }, lang);
    expect(asked).toBe(1);
    expect(drawn).toContain(FILES[lang].admin.customers.stale);
    expect(drawn).toContain(FILES[lang].app.crash.retry);
    expect(drawn).not.toContain(FILES[lang].app.crash.title);
    expect(drawn.indexOf("data-load-failed")).toBeLessThan(drawn.indexOf("0 Kunden"));
  });

  it.each(LANGS)("says of another page of the list that it did not come, not that reloading failed (%s)", (lang) => {
    const { drawn, asked } = gate({ ready: true, failed: true, turned: true }, lang);
    expect(asked).toBe(1);
    expect(drawn).toContain(FILES[lang].admin.customers.pageFailed);
    expect(drawn).toContain(FILES[lang].app.crash.retry);
    expect(drawn).not.toContain(FILES[lang].admin.customers.stale);
  });

  it("shows the figures alone once they are read", () => {
    expect(gate({ ready: true, failed: false }).drawn).toBe("<b>0 Kunden</b>");
    expect(gate({ ready: true, failed: false, turned: true }).drawn).toBe("<b>0 Kunden</b>");
  });
});

describe("KpiSkeleton", () => {
  const drawn = html(<KpiSkeleton labels={["Kunden", "Neu"]} className="grid" />);

  it("names the figures that are on their way, and shows no number", () => {
    for (const label of ["Kunden", "Neu"]) expect(drawn).toContain(`>${label}</dt>`);
    expect(drawn.replace(/<[^>]*>/g, "")).toBe("Lädt …KundenNeu");
  });

  it("never carries the attribute that says the figures are there", () => {
    expect(drawn).toMatch(/<dl[^>]* data-kpis-loading="true"[^>]*aria-busy="true"|<dl[^>]*aria-busy="true"[^>]* data-kpis-loading="true"/);
    expect(drawn).not.toMatch(/ data-kpis[ =>]/);
  });
});
