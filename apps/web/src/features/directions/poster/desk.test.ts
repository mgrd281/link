import { isBlockActive } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { elijahEn } from "@/features/previews/elijah";

import { galleryDesk, PROFILE_LINKS, profileLinks, splitDesktop, videoDesk } from "./desk";
import { groupSections } from "./sections";

const NOW = new Date("2026-11-30T12:00:00Z");
const link = (id: string) => ({ id, type: "link" as const, title: id, url: `https://example.com/${id}`, visible: true, highlight: false });

describe("split desktop (ADR 0093)", () => {
  it("is drawn only on the column canvas with a portrait, mono or duotone hero and no signposts", () => {
    const split = (template: string) => splitDesktop(resolveCreatorTheme({ template: template as never, desktop: "split" }).layout);
    for (const template of ["atelier", "nocturne", "daylight", "mono", "pulse"]) expect(split(template), template).toBe(true);
    // Their own heroes or canvases: the key reads as the column there.
    for (const template of ["studio", "aura", "signal", "bloom", "marquee", "folio", "werkbogen", "tiefdruck", "laufbahn", "leuchttisch", "grundriss", "logbuch"]) expect(split(template), template).toBe(false);
    expect(splitDesktop(resolveCreatorTheme({ template: "atelier" }).layout)).toBe(false);
  });

  it("pins the page's opening links: one to three plain links, nothing else", () => {
    const sections = groupSections(elijahEn.blocks.filter((block) => isBlockActive(block, NOW)));
    const pinned = profileLinks(sections);
    expect(pinned?.items.map((item) => (item.kind === "block" ? item.block.id : item.kind))).toEqual(["shop", "club"]);
    expect(PROFILE_LINKS).toBe(3);
    const top = (blocks: Parameters<typeof groupSections>[0]) => profileLinks(groupSections(blocks));
    expect(top([link("a"), link("b"), link("c"), link("d")])).toBeUndefined();
    expect(top([{ ...link("a"), thumbnail: { src: "/a.jpg", alt: "" } }])).toBeUndefined();
    expect(top([link("a"), { id: "t", type: "text", text: "Hi", visible: true, highlight: false }])).toBeUndefined();
    expect(top([{ id: "h", type: "header", title: "Links", visible: true, highlight: false }, link("a")])).toBeUndefined();
    expect(top([link("a")])?.items).toHaveLength(1);
  });

  it("lays galleries out as grids a mouse sees whole, a bento for five and nine", () => {
    const plan = (count: number) => {
      const desk = galleryDesk(count);
      return desk.kind === "rail" ? "rail" : `${String(desk.columns)}${desk.lead ? "+lead" : ""}`;
    };
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(plan)).toEqual(["rail", "2", "3", "4", "4+lead", "3", "rail", "4", "4+lead", "rail", "rail", "4", "rail", "rail"]);
  });

  it("lays videos out as a lead over a row, or an even grid", () => {
    const plan = (count: number, lead: boolean) => {
      const desk = videoDesk(count, lead);
      return desk.kind === "rail" ? "rail" : `${String(desk.columns)}${desk.lead ? "+lead" : ""}`;
    };
    expect([2, 3, 4, 5, 6, 7, 8, 9].map((count) => plan(count, true))).toEqual(["1+lead", "2+lead", "3+lead", "2+lead", "rail", "3+lead", "rail", "rail"]);
    expect([2, 3, 4, 5, 6, 7, 8, 9].map((count) => plan(count, false))).toEqual(["2", "3", "2", "rail", "3", "rail", "rail", "rail"]);
  });
});
