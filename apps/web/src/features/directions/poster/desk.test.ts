import { isBlockActive } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { chiliDe } from "@/features/previews/chili";
import { elijahEn } from "@/features/previews/elijah";

import { brandColumns, canvasDesktop, deskRuns, deskSpan, galleryDesk, HERO_LINKS, isCanvasMedia, opensWithActions, productColumns, profileLinks, videoDesk } from "./desk";
import { groupSections, type PosterItem } from "./sections";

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

  it("runs a section that opens with a row of clips or a moving picture across the canvas, a film and its line beside what follows", () => {
    const ids = (items: readonly PosterItem[]) => items.map((item) => (item.kind === "block" ? item.block.id : item.kind));
    const plan = (items: readonly PosterItem[]) => deskRuns(items, (one) => !isCanvasMedia(one)).map((run) => `${run.lead === undefined ? (run.column ? "column" : "media") : `feature/${String(run.lead)}`}:${ids(run.items).join(",")}`);
    const sections = groupSections(chiliDe.blocks.filter((block) => isBlockActive(block, NOW)));
    const treatments = sections.find((section) => section.id === "treatments");
    if (!treatments) throw new Error("treatments");
    // Across the canvas under its title (so its booking stands at the end of the title's row), not beside it.
    expect(deskSpan(treatments)).toBe("wide");
    // Chili Massage's prices open with a row of three own clips on the canvas's columns; their line, the six prices
    // and the note follow under them (the prices in two columns across the canvas, the renderer's linkList).
    expect(plan(treatments.items)).toEqual([
      "media:clips",
      "column:clips-caption,treatment-classic,treatment-back,treatment-hot-stone,treatment-lomi-lomi,treatment-brazilian-lymph,treatment-lymph,treatments-note",
    ]);

    const image = { id: "f", type: "image" as const, visible: true, highlight: false, image: { src: "/f.jpg", alt: "F" } };
    const text = (id: string) => ({ id, type: "text" as const, text: id, visible: true, highlight: false });
    const item = (block: Parameters<typeof groupSections>[0][number]): PosterItem => ({ kind: "block", block });
    const film = item({ ...image, motion: { src: "sample:motion-x" } });
    // A film with its line and what follows: one feature, the film and its line leading, the rest beside them.
    expect(plan([film, item(text("a")), ...["b", "c", "d"].map((id) => item(link(id)))])).toEqual(["feature/2:f,a,b,c,d"]);
    // A still picture is no feature: it keeps the creator column with the words around it.
    expect(isCanvasMedia(item(image))).toBe(false);
    expect(isCanvasMedia(film)).toBe(false);
    expect(plan([item(image), item(text("a")), item(link("b"))])).toEqual(["column:f,a,b"]);
    // Only the text right after the film is its line; a link right after it stands beside it.
    expect(plan([film, item(link("b")), item(text("a"))])).toEqual(["feature/1:f,b,a"]);
    // With nothing beside it (its line at most) a film stays in the column, with the words around it.
    expect(plan([item(link("b")), film, item(text("a"))])).toEqual(["column:b,f,a"]);
    // Media, or a second film, end a feature.
    const gallery = item({ id: "g", type: "gallery", visible: true, highlight: false, images: [] });
    expect(plan([item(link("b")), film, item(text("a")), item(link("c")), gallery, item(link("d"))])).toEqual(["column:b", "feature/2:f,a,c", "media:g", "column:d"]);
    const second = item({ ...image, id: "f2", motion: { src: "sample:motion-y" } });
    expect(plan([film, item(link("b")), second, item(link("c"))])).toEqual(["feature/1:f,b", "feature/1:f2,c"]);
    // A section that holds a feature runs across the canvas; a lone film keeps its title beside it.
    const header = { id: "h", type: "header" as const, title: "Film", visible: true, highlight: false };
    const filmBlock = { ...image, motion: { src: "sample:motion-x" } };
    expect(groupSections([header, filmBlock, link("b")]).map(deskSpan)).toEqual(["wide"]);
    expect(groupSections([header, filmBlock, text("a")]).map(deskSpan)).toEqual(["text"]);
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
