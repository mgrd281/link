import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { MfaState } from "./answers";
import { MfaGate } from "./gate";
import { gateStep } from "./gate-step";

/*
 * The cards in front of the team area as they are drawn, in the three languages: each has its words, a way past while
 * the second step is no must and none once it is, and always the two ways out. What a code does is in flow.test.ts,
 * the whole way in e2e.
 */
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children: ReactElement }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("@/features/account/store", () => ({ accountStore: { logOut: () => undefined } }));
vi.mock("../live", () => ({ refreshLive: () => Promise.resolve(true), liveTeam: () => ({ status: "loading" }), useLiveTeam: () => ({ status: "loading" }) }));

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];
type Card = "setup" | "mail" | "code" | "foreign" | "lost";

const STATES: Record<Card, Partial<MfaState>> = {
  setup: { step: "none", mailFresh: true },
  mail: { step: "foreign", factor: "f", mailFresh: false },
  code: { step: "registered", factor: "f" },
  foreign: { step: "foreign", factor: "f", mailFresh: true },
  lost: { step: "lost" },
};
const CARDS = Object.keys(STATES) as Card[];

function draw(card: Card, { required = false, owner = false, lang = "de" }: { required?: boolean; owner?: boolean; lang?: Lang } = {}): string {
  const mfa: MfaState = { required, ok: !required, here: false, step: "none", factor: null, mailFresh: false, ...STATES[card] };
  const step = gateStep(mfa, false);
  if (step === "open") throw new Error("open");
  expect(step).toBe(card);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <MfaGate step={step} mfa={mfa} owner={owner} accountId="me" />
    </NextIntlClientProvider>,
  );
}
/** The words alone: tags, `<bdi>` and the isolating signs gone, white space as one blank. */
const text = (value: string) =>
  value
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/[⁨⁩]/g, "")
    .replace(/\s+/g, " ");

describe.each(LANGS)("the cards of the second step (%s)", (lang) => {
  const { mfa: words, gate } = FILES[lang].admin;

  it.each(CARDS)("%s has its title and words", (card) => {
    const html = text(draw(card, { lang }));
    expect(html).toContain(text(words[card].title));
    expect(html).toContain(text(words[card].lead));
  });

  it.each(CARDS)("%s has a way past only while the second step is no must", (card) => {
    const past = card === "code" ? words.code.skip : words.setup.later;
    expect(text(draw(card, { lang, required: false }))).toContain(text(past));
    const must = text(draw(card, { lang, required: true }));
    for (const way of [words.code.skip, words.setup.later]) expect(must).not.toContain(text(way));
  });

  it.each(CARDS)("%s always leads back to the dashboard and to another account", (card) => {
    for (const required of [false, true]) {
      const html = draw(card, { lang, required });
      expect(html).toMatch(/<a href="\/app"/);
      expect(text(html)).toContain(text(gate.backToApp));
      expect(text(html)).toContain(text(gate.switchAccount));
    }
  });

  it("tells the only owner how to help themselves, and nobody else", () => {
    for (const card of ["code", "foreign", "lost"] as const) {
      expect(text(draw(card, { lang, owner: true }))).toContain(text(words.code.lostOwner));
      expect(text(draw(card, { lang, owner: false }))).not.toContain(text(words.code.lostOwner));
    }
  });

  it("asks for six digits by a label where a code is due, and nowhere else", () => {
    for (const card of CARDS) {
      const html = draw(card, { lang });
      expect(html.includes('autoComplete="one-time-code"') || html.includes('autocomplete="one-time-code"')).toBe(card === "code" || card === "foreign");
    }
    expect(text(draw("code", { lang }))).toContain(text(words.code.label));
  });
});

describe("the set-up", () => {
  it("creates nothing by opening the console: it explains first", () => {
    const html = draw("setup");
    expect(html).toContain(de.admin.mfa.setup.start);
    expect(html).not.toContain(de.admin.mfa.setup.key);
  });
});
