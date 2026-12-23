import { tokens } from "@linkyo/tokens";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { autoDark, schemeStyle } from "@/features/creator/auto-mode";

import { paperStyle } from "./paper";

const ADDRESS = "linkyo.app/mila/media-kit";
const { margin } = tokens.print;

/** The declarations of one margin box ("@bottom-left{…}"). */
const box = (css: string, name: string) => new RegExp(`@${name}\\{([^}]*)\\}`).exec(css)?.[1] ?? null;

describe("paperStyle", () => {
  it("gives a light template the sheet and the running footer only", () => {
    const css = paperStyle({ template: "daylight" }, "en", ADDRESS);
    expect(css.startsWith("@media print{@page{size:A4;")).toBe(true);
    expect(css).toContain(`margin:${String(margin.top)}mm ${String(margin.end)}mm;`);
    expect(box(css, "bottom-left")).toContain(`content:"${ADDRESS}"`);
    expect(box(css, "bottom-right")).toContain('content:counter(page) " / " counter(pages)');
    expect(css).not.toContain("!important");
    expect(css).not.toContain("[data-media-kit]");
    expect(css).not.toContain("html,body");
  });

  it("sets the kit's type at print sizes: one rem is the letters' smallest body size", () => {
    for (const template of ["daylight", "nocturne"] as const) {
      expect(paperStyle({ template }, "en", ADDRESS)).toContain(`html{font-size:${String(tokens.print.type.letterBodyMin.size)}pt}`);
    }
  });

  it("sets the footer in the page's body face, at the paper's footer size, in the paper's muted colour", () => {
    const paper = resolveCreatorTheme({ template: "nocturne", mode: "light" });
    const footer = box(paperStyle({ template: "nocturne" }, "en", ADDRESS), "bottom-left") ?? "";
    expect(footer).toContain(`font-size:${String(tokens.print.type.footer.size)}pt`);
    expect(footer).toContain(`font-family:${paper.cssVars["--creator-font-body"] ?? ""}`);
    expect(footer).toContain(`color:${paper.palette.fgMuted}`);
  });

  it("prints a dark template on paper in its own hue, with every colour the kit reads", () => {
    const css = paperStyle({ template: "nocturne" }, "en", ADDRESS);
    const paper = resolveCreatorTheme({ template: "nocturne", mode: "light" });
    expect(resolveCreatorTheme({ template: "nocturne" }).palette.mode).not.toBe("light");
    expect(css).toContain(`html,body{background-color:${paper.palette.bg} !important}`);
    const vars = /\[data-media-kit\]\{([^}]*)\}/.exec(css)?.[1] ?? "";
    for (const name of ["--creator-bg", "--creator-surface", "--creator-surface-2", "--creator-fg", "--creator-fg-muted", "--creator-accent", "--creator-accent-fg", "--creator-accent-text", "--creator-line", "--creator-line-strong"] as const) {
      expect(vars, name).toContain(`${name}:${paper.cssVars[name] ?? "?"} !important`);
    }
    // Only inside the print block: on screen the page keeps its own colours.
    expect(css.startsWith("@media print{")).toBe(true);
    expect(css.endsWith("}}")).toBe(true);
  });

  it("brings the spot pair only when the paper palette has one", () => {
    expect(paperStyle({ template: "nocturne" }, "en")).not.toContain("--creator-spot");
    const spotted = paperStyle({ template: "nocturne", spot: "#C8F04A" }, "en");
    const paper = resolveCreatorTheme({ template: "nocturne", spot: "#C8F04A", mode: "light" });
    expect(paper.cssVars["--creator-spot"]).toBeDefined();
    expect(spotted).toContain(`--creator-spot:${paper.cssVars["--creator-spot"] ?? "?"} !important`);
    expect(spotted).toContain(`--creator-spot-fg:${paper.cssVars["--creator-spot-fg"] ?? "?"} !important`);
  });

  it("overrides colours only on dark and vivid templates", () => {
    for (const template of TEMPLATE_IDS) {
      const light = resolveCreatorTheme({ template }).palette.mode === "light";
      expect(paperStyle({ template }, "en").includes("!important"), template).toBe(!light);
    }
    // The page's own mode counts, not only its template's.
    expect(paperStyle({ template: "daylight", mode: "dark" }, "en")).toContain("!important");
  });

  it("prints a page that is dark in dark mode (auto) exactly as the light one: its rule is for screens (D4 item 8)", () => {
    for (const template of TEMPLATE_IDS) {
      for (const locale of ["de", "ar"] as const) {
        expect(paperStyle({ template, mode: "auto" }, locale, ADDRESS), template).toBe(paperStyle({ template, mode: "light" }, locale, ADDRESS));
      }
      const auto = { template, mode: "auto" } as const;
      const rule = schemeStyle(resolveCreatorTheme(auto), autoDark(auto, { rtlScript: false }));
      if (rule) expect(rule.startsWith("@media screen and "), template).toBe(true);
    }
  });

  it("swaps the margin boxes in Arabic, which are physical", () => {
    const css = paperStyle({ template: "daylight" }, "ar", ADDRESS);
    expect(box(css, "bottom-right")).toContain(`content:"${ADDRESS}"`);
    expect(box(css, "bottom-left")).toContain("counter(page)");
    // The count reads "1 / 2", left to right, inside the page context's rtl.
    expect(box(css, "bottom-left")).toContain('content:"\\2066" counter(page) " / " counter(pages) "\\2069"');
    expect(box(paperStyle({ template: "daylight" }, "en", ADDRESS), "bottom-right")).toContain('content:counter(page) " / " counter(pages);');
    // In the Arabic companion's face first.
    expect(box(css, "bottom-left")).toContain(resolveCreatorTheme({ template: "daylight" }, { rtlScript: true }).cssVars["--creator-font-body"] ?? "?");
  });

  it("leaves out an address it cannot print safely, and keeps the page count", () => {
    for (const address of ['linkyo.app/mila"}body{display:none', "linkyo.app/mila media-kit", "Linkyo.app/Mila", "localhost:3300/en/p/mila/media-kit", ""]) {
      const css = paperStyle({ template: "daylight" }, "en", address);
      expect(box(css, "bottom-left"), address).toBeNull();
      expect(box(css, "bottom-right"), address).toContain("counter(pages)");
    }
    expect(box(paperStyle({ template: "daylight" }, "en"), "bottom-left")).toBeNull();
    expect(box(paperStyle({ template: "daylight" }, "en", "linkyo.app/en/p/elijahbuchan/media-kit"), "bottom-left")).toContain("elijahbuchan");
  });
});
