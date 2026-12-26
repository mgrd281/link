import { describe, expect, it } from "vitest";

import { addDays } from "@/lib/time/zoned";

import { previewPage, PREVIEWS } from "@/features/previews/registry";

import { EXAMPLE_FLOW_SLUGS, exampleFlow, exampleFlowHref, isExampleFlow, withExampleFlowLink } from "./examples";
import { slotEngine } from "./slots";
import { readFlowOffer, readFlowQuery } from "./visitor/flow";

const NOW = new Date("2026-12-21T08:00:00Z");

describe("example flows (ADR 0110 §16)", () => {
  it("are three of the example pages that carry a booking action", () => {
    expect([...EXAMPLE_FLOW_SLUGS].toSorted()).toEqual(["coach-yara", "mira-sol", "sarah-neumann"]);
    expect(isExampleFlow("chilimassage")).toBe(false);
    expect(exampleFlow("ronja-feldkamp", "Ronja", null)).toBeNull();
  });

  for (const slug of EXAMPLE_FLOW_SLUGS) {
    describe(slug, () => {
      const flow = exampleFlow(slug, "Name", null);
      if (!flow) throw new Error("no flow");
      const offer = readFlowOffer(flow.offer);

      it("reads as the flow reads a creator's offer, every id an address may carry", () => {
        expect(offer).not.toBeNull();
        if (!offer) return;
        expect(offer.services.length).toBeGreaterThan(1);
        for (const service of offer.services) {
          expect(readFlowQuery({ service: service.id }).service).toBe(service.id);
          for (const option of service.options) expect(offer.places.some((place) => place.id === option.placeId)).toBe(true);
        }
      });

      it("names every price in full or none, as a creator's offer does, and none is left out for it", () => {
        const options = (flow.offer as { services: { options: { priceMode: string; priceCents: number | null }[] }[] }).services.flatMap((service) => service.options);
        for (const option of options) expect(option.priceMode === "free" ? option.priceCents === null : option.priceMode === "fixed" && (option.priceCents ?? 0) > 0).toBe(true);
        expect(offer?.services.flatMap((service) => service.options)).toHaveLength(options.length);
      });

      it("has free times every week, the same ones on every read, and none over Christmas", () => {
        if (!offer) return;
        const option = offer.services[0]?.options[0];
        if (!option) throw new Error("no option");
        const from = "2026-12-21";
        const to = addDays(from, 27);
        const days = slotEngine(flow.rows(from, to), { fromDay: from, toDay: to }).days(option.id, NOW);
        const again = slotEngine(flow.rows(from, to), { fromDay: from, toDay: to }).days(option.id, NOW);
        expect(again).toEqual(days);
        for (let week = 0; week < 4; week += 1) expect(days.slice(week * 7, week * 7 + 7).some((day) => day.state === "open")).toBe(true);
        for (const closed of ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-31", "2027-01-01"]) expect(days.find((day) => day.day === closed)?.state).toBe("closed");
        // Some times are taken (the day is not empty for lack of hours alone), so a week looks like a real one.
        expect(days.some((day) => day.state === "full") || days.some((day) => day.state === "open" && day.slots.length > 0)).toBe(true);
      });
    });
  }

  describe("the example page's own booking link", () => {
    for (const slug of EXAMPLE_FLOW_SLUGS) {
      it(`${slug} leads to its example flow, every other block unchanged`, () => {
        const own = Object.keys(PREVIEWS[slug]?.pages ?? {})[0] ?? "de";
        const found = previewPage(slug, own, NOW);
        if (!found) throw new Error("no page");
        const shown = withExampleFlowLink(found.page, slug, own);
        const changed = shown.blocks.filter((block, index) => block !== found.page.blocks[index]);
        expect(changed).toHaveLength(1);
        expect(changed[0]).toMatchObject({ type: "link", url: exampleFlowHref(slug, own) });
      });
    }

    it("a lawyer's page keeps the link of its own tool: no flow, no example of one", () => {
      const found = previewPage("moritz-albrecht", "de", NOW);
      if (!found) throw new Error("no page");
      expect(isExampleFlow("moritz-albrecht")).toBe(false);
      expect(exampleFlow("moritz-albrecht", "Moritz Albrecht", null)).toBeNull();
      expect(withExampleFlowLink(found.page, "moritz-albrecht", "de")).toBe(found.page);
      expect(found.page.blocks.some((block) => block.type === "link" && block.url === "https://example.com/moritz-albrecht/termin")).toBe(true);
    });

    it("leaves every other page as it is (the same object): Chili Massage's booking link stays on yipi", () => {
      const found = previewPage("chilimassage", "de", NOW);
      if (!found) throw new Error("no page");
      expect(withExampleFlowLink(found.page, "chilimassage", "de")).toBe(found.page);
    });
  });
});
