import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { ENQUIRY_MAX, enquiryHref } from "./enquiry";

const MESSAGES = { en, de, ar };

/** The enquiry's words in a page language, for a name. */
function words(locale: keyof typeof MESSAGES, name: string) {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "mediaKit.enquiry" });
  return { subject: t("subject", { name }), body: t("body", { name }) };
}

/** What a mail program reads from the link. */
function read(href: string) {
  const url = new URL(href);
  return { to: url.pathname, subject: url.searchParams.get("subject"), body: url.searchParams.get("body") };
}

describe("enquiryHref", () => {
  it("places the address as it is, then the subject and body in the page's language", () => {
    const href = enquiryHref({ email: "info@buchan-official.com", ...words("en", "Elijah Buchan") });
    expect(href).toMatch(/^mailto:info@buchan-official\.com\?subject=/);
    expect(read(href ?? "")).toEqual({
      to: "info@buchan-official.com",
      subject: "Partnership enquiry for Elijah Buchan",
      body: "Hello Elijah Buchan,\r\n\r\nWe saw your media kit and would like to work with you.\r\n\r\nBrand:\r\nCampaign or product:\r\nDeliverables:\r\nUsage rights:\r\nTiming:\r\nBudget:\r\n\r\nBest regards\r\n",
    });
  });

  it("writes every line break as CRLF, percent-encoded", () => {
    const href = enquiryHref({ email: "a@b.de", subject: "S", body: "one\ntwo\r\nthree\rfour" }) ?? "";
    expect(href).toBe("mailto:a@b.de?subject=S&body=one%0D%0Atwo%0D%0Athree%0D%0Afour");
    expect(href).not.toMatch(/%0A(?<!%0D%0A)|[\r\n]/);
  });

  it("asks in German and Arabic in the page's own words", () => {
    expect(read(enquiryHref({ email: "a@b.de", ...words("de", "Mila") }) ?? "").subject).toBe("Kooperationsanfrage an Mila");
    expect(read(enquiryHref({ email: "a@b.de", ...words("de", "Mila") }) ?? "").body).toContain("\r\nNutzungsrechte:\r\n");
    const arabic = read(enquiryHref({ email: "a@b.de", ...words("ar", "نور") }) ?? "");
    expect(arabic.subject).toBe("طلب تعاون مع نور");
    expect(arabic.body).toContain("\r\nالميزانية:\r\n");
  });

  it("stays under the length mail programs take, dropping the body before the subject", () => {
    const long = enquiryHref({ email: "a@b.de", subject: "Hello", body: "x".repeat(ENQUIRY_MAX) }) ?? "";
    expect(long).toBe("mailto:a@b.de?subject=Hello");
    for (const locale of ["en", "de", "ar"] as const) {
      const href = enquiryHref({ email: "someone.with.a.long.address@agency-of-a-creator.example", ...words(locale, "A creator with a very long display name, sixty characters") }) ?? "";
      expect(href.length, locale).toBeLessThan(ENQUIRY_MAX);
      expect(read(href).body, locale).not.toBeNull();
    }
  });

  it("refuses an address that could carry a header or is not one", () => {
    for (const email of ["a@b.de?bcc=x@y.de", "a@b.de\r\nBcc: x@y.de", "a@b.de&body=spam", "not an address", "a%40b.de", ""]) {
      expect(enquiryHref({ email, subject: "S", body: "B" }), email).toBeNull();
    }
  });
});
