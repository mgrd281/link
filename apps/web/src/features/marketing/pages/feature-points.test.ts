import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { FEATURE_GROUP_IDS, featureGroups, featurePoints, type FeatureGroup } from "./feature-points";
import { SITE_NUMBERS } from "./numbers";
import { plainTags } from "./text";

/**
 * /funktionen's points as message keys (the page renders them in this order): a point that follows a switch of the
 * build is listed only while that switch is on, so the page never claims what this build does not have (§ 5 UWG).
 */
const FILES = { de, en, ar } as const;
const GROUPS: FeatureGroup[] = ["page", "bookings", "portfolio", "design", "statistics"];
const countOf = (group: FeatureGroup) => de.sitePages.features.groups[group as Exclude<FeatureGroup, "privacy">].points.length;

describe("the groups of /funktionen", () => {
  it("have Terminbuchung after the page only while bookings are live, and are the same five otherwise (ADR 0110 §16)", () => {
    expect(featureGroups({ bookings: false })).toEqual(["page", "portfolio", "design", "statistics", "privacy"]);
    expect(featureGroups({ bookings: true })).toEqual(["page", "bookings", "portfolio", "design", "statistics", "privacy"]);
    expect(Object.values(FEATURE_GROUP_IDS)).toEqual(["seite", "terminbuchung", "portfolio", "design", "statistik", "datenschutz"]);
  });
});

describe("the points of /funktionen", () => {
  it("ends the page group with manual publishing while the build has it (ADR 0098), and leaves it out otherwise", () => {
    const count = countOf("page");
    const own = Array.from({ length: count }, (_, index) => `groups.page.points.${String(index)}`);
    expect(featurePoints("page", count, { publishing: true })).toEqual([...own, "publishing"]);
    expect(featurePoints("page", count, { publishing: false })).toEqual(own);
  });

  it("lists the other groups' points as they are, whatever the switch", () => {
    for (const group of GROUPS.filter((entry) => entry !== "page")) {
      for (const publishing of [true, false]) {
        expect(featurePoints(group, countOf(group), { publishing }), group).toEqual(Array.from({ length: countOf(group) }, (_, index) => `groups.${group}.points.${String(index)}`));
      }
    }
  });

  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: every point formats in both states, and only the build with manual publishing names it`, () => {
      const t = createTranslator({
        locale,
        messages: FILES[locale],
        namespace: "sitePages.features",
        onError: (error) => {
          throw error;
        },
      });
      const plain = (key: string) => t.markup(key as never, { ...SITE_NUMBERS, ...plainTags } as never);
      const NAME = { de: "Manuell veröffentlichen", en: "Publish manually", ar: "النشر اليدوي" }[locale];
      for (const publishing of [true, false]) {
        const texts = GROUPS.flatMap((group) => featurePoints(group, countOf(group), { publishing })).map(plain);
        for (const text of texts) expect(text, `${String(publishing)}: ${text}`).not.toMatch(/[{}<>]/);
        expect(texts.some((text) => text.includes(NAME)), String(publishing)).toBe(publishing);
      }
    });
  }
});
