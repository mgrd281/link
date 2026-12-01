import { isBlockActive } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { elijahEn } from "@/features/previews/elijah";

import { brandColumns, canvasDesktop, deskSpan, galleryDesk, HERO_LINKS, isCanvasMedia, opensWithActions, productColumns, profileLinks, videoDesk } from "./desk";
import { groupSections } from "./sections";

const NOW = new Date("2026-11-30T12:00:00Z");
const link = (id: string) => ({ id, type: "link" as const, title: id, url: `https://example.com/${id}`, visible: true, highlight: false });

describe("canvas desktop (ADR 0093)", () => {
  it("is drawn only on the column canvas with a portrait, mono or duotone hero and no signposts", () => {
    const canvas = (template: string) => canvasDesktop(resolveCreatorTheme({ template: template as never, desktop: "canvas" }).layout);
    for (const template of ["atelier", "nocturne", "daylight", "mono", "pulse"]) expect(canvas(template), template).toBe(true);
    // Their own heroes or canvases: the key reads as the column there.
    for (const template of ["studio", "aura", "signal", "bloom", "marquee", "folio", "werkbogen", "tiefdruck", "laufbahn", "leuchttisch", "grundriss", "logbuch"]) expect(canvas(template), template).toBe(false);
    expect(canvasDesktop(resolveCreatorTheme({ template: "atelier" }).layout)).toBe(false);
  });

  it("opens with the page's actions on the portrait, mono and duotone heroes at every width (ADR 0094, audit item 1)", () => {
    const opens = (template?: string) => opensWithActions(resolveCreatorTheme(template ? { template: template as never } : {}).layout);
    // The canvas's own heroes, with or without the canvas key; the default look is a portrait.
    for (const template of ["atelier", "nocturne", "daylight", "mono", "pulse", undefined]) expect(opens(template), template).toBe(true);
    for (const template of ["studio", "aura", "signal", "bloom", "marquee", "folio", "werkbogen", "tiefdruck", "laufbahn", "leuchttisch", "grundriss", "logbuch"]) expect(opens(template), template).toBe(false);
  });

  it("sets the page's opening links under the profile: one to three plain links, nothing else", () => {
    const sections = groupSections(elijahEn.blocks.filter((block) => isBlockActive(block, NOW)));
    const lifted = profileLinks(sections);
    expect(lifted?.items.map((item) => (item.kind === "block" ? item.block.id : item.kind))).toEqual(["shop", "club"]);
    expect(HERO_LINKS).toBe(3);
    const top = (blocks: Parameters<typeof groupSections>[0]) => profileLinks(groupSections(blocks));
    expect(top([link("a"), link("b"), link("c"), link("d")])).toBeUndefined();
    expect(top([{ ...link("a"), thumbnail: { src: "/a.jpg", alt: "" } }])).toBeUndefined();
    expect(top([link("a"), { id: "t", type: "text", text: "Hi", visible: true, highlight: false }])).toBeUndefined();
    expect(top([{ id: "h", type: "header", title: "Links", visible: true, highlight: false }, link("a")])).toBeUndefined();
    expect(top([link("a")])?.items).toHaveLength(1);
  });

  it("runs a section with media across the canvas, and keeps links and words beside their title", () => {
    const sections = groupSections(elijahEn.blocks.filter((block) => isBlockActive(block, NOW)));
    // Five sections (ADR 0094): Shop (the card, products, a line of text), the lookbook, the shorts and videos
    // under one title, the story with its collaborations, and the links beside their title.
    expect(Object.fromEntries(sections.map((section) => [section.id, deskSpan(section)]))).toEqual({
      top: "text",
      store: "wide",
      lookbook: "wide",
      videos: "wide",
      story: "wide",
      more: "text",
    });
    // A lone video or product is drawn as a player or a row: it keeps the reading column.
    const lone = groupSections([{ id: "h", type: "header", title: "One", visible: true, highlight: false }, link("a")]);
    expect(lone.map(deskSpan)).toEqual(["text"]);
    // Projects are drawn for the creator column (ProjectsGroup reads the template's canvas): they stay one.
    expect(isCanvasMedia({ kind: "projects", blocks: [] })).toBe(false);
  });

  it("lays galleries out as grids a mouse sees whole, a bento for five and nine", () => {
    const plan = (count: number) => {
      const desk = galleryDesk(count);
      return desk.kind === "rail" ? "rail" : `${String(desk.columns)}${desk.lead ? "+lead" : ""}`;
    };
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(plan)).toEqual(["rail", "2", "3", "4", "4+lead", "3", "rail", "4", "4+lead", "rail", "rail", "4", "rail", "rail"]);
  });

  it("lays videos out as a feature over an even row, or an even row", () => {
    const plan = (count: number, lead: boolean) => {
      const desk = videoDesk(count, lead);
      return desk.kind === "rail" ? "rail" : `${desk.kind === "feature" ? "feature+" : ""}${String(desk.columns)}`;
    };
    expect([2, 3, 4, 5, 6, 7, 8, 9].map((count) => plan(count, true))).toEqual(["2", "feature+2", "feature+3", "feature+4", "rail", "feature+3", "rail", "feature+4"]);
    expect([2, 3, 4, 5, 6, 7, 8, 9].map((count) => plan(count, false))).toEqual(["2", "3", "4", "rail", "3", "rail", "4", "rail"]);
  });

  it("sets products and brand tiles in one row across the canvas", () => {
    expect([2, 3, 4, 5, 6, 7, 8].map(productColumns)).toEqual([2, 3, 4, 4, 3, 4, 4]);
    const brands = (columns: 2 | 3) => brandColumns({ id: "b", type: "brands", visible: true, highlight: false, columns, items: [] });
    expect([brands(2), brands(3)]).toEqual([4, 6]);
  });
});
