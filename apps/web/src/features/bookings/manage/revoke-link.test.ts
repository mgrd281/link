import { createTranslator } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { revokeHref } from "./model";
import { revokeLink } from "./revoke-link";

const MESSAGES = { de, en, ar } as const;

vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: keyof typeof MESSAGES; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "booking.revoke" })),
}));

describe("the way to the form 'Vertrag widerrufen'", () => {
  it("is one address in the reader's language, with the creator's name in it when it is known", () => {
    expect(revokeHref("de", "mila")).toBe("/de/termin?widerruf=mila");
    expect(revokeHref("ar", "mila.aurel_1")).toBe("/ar/termin?widerruf=mila.aurel_1");
    expect(revokeHref("en")).toBe("/en/termin?widerruf=");
  });

  it("has exactly the law's words in German, and in Arabic its German words set apart beside the Arabic ones", async () => {
    const drawn = async (lang: "de" | "en" | "ar") => {
      const { href, label } = await revokeLink(lang, "mila", "https://linkyo.example");
      return renderToStaticMarkup(createElement("a", { href }, label));
    };
    expect(await drawn("de")).toBe('<a href="https://linkyo.example/de/termin?widerruf=mila"><span>Vertrag widerrufen</span></a>');
    expect(await drawn("en")).toBe('<a href="https://linkyo.example/en/termin?widerruf=mila"><span>Withdraw from contract</span></a>');
    expect(await drawn("ar")).toBe('<a href="https://linkyo.example/ar/termin?widerruf=mila"><span>الانسحاب من العقد (<bdi lang="de">Vertrag widerrufen</bdi>)</span></a>');
    expect((await revokeLink("de")).href).toBe("/de/termin?widerruf=");
  });
});
