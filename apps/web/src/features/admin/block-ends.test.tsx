import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/*
 * Blocking an address asks first: under Sicherheit and at a customer's sign-ins. That a block ends after 6 months is only
 * so on a database whose nightly purge ends it, which every one with bookings on has (go-live step 27).
 */

const FILES = { de, en, ar } as const;

afterEach(() => {
  vi.doUnmock("@/lib/flags");
  vi.resetModules();
});

/** What the dialogs add, with the words the browser gets under that switch. */
async function added(bookings: boolean, lang: keyof typeof FILES): Promise<string> {
  vi.resetModules();
  vi.doMock("@/lib/flags", async (importOriginal) => ({ ...(await importOriginal<typeof Flags>()), bookingsEnabled: bookings }));
  const { useBlockEnds } = await import("./block-ends");
  const { clientMessages } = await import("@/i18n/client-messages");
  const Line = () => <p>{useBlockEnds()}</p>;
  const failed = vi.fn();
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={clientMessages(FILES[lang] as unknown as AbstractIntlMessages, "admin")} timeZone="Europe/Berlin" onError={failed}>
      <Line />
    </NextIntlClientProvider>,
  );
  expect(failed).not.toHaveBeenCalled();
  return html;
}

describe("the end of a block after 6 months", () => {
  it("is said with bookings on, after what the dialog says anyway", async () => {
    for (const lang of ["de", "en", "ar"] as const) expect(await added(true, lang), lang).toBe(`<p> ${FILES[lang].admin.bookings.blockEnds}</p>`);
  });

  it("is not said without them, and the dialogs' own words promise no end and no block for good", async () => {
    for (const lang of ["de", "en", "ar"] as const) expect(await added(false, lang), lang).toBe("<p></p>");
    expect(de.admin.security.confirmBody).toBe("Anmeldungen von dieser Adresse werden für alle Konten abgelehnt. Du kannst sie hier jederzeit entsperren.");
    for (const file of [de, en, ar]) for (const words of [file.admin.security.confirmBody, file.admin.customer.confirm.blockBody]) expect(words).not.toMatch(/6|sechs|six|ستة|bis du|until/);
  });
});
