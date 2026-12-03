import type { Profile } from "@linkyo/blocks";
import { isProjectSlug, PROJECT_SLUG } from "@linkyo/blocks/rules";
import type { CreatorTemplateId } from "@linkyo/tokens";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { createTranslator } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { canvasDesktop } from "@/features/directions/poster/desk";
import { qrInk, qrModules } from "@/lib/qr";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import {
  DESKTOP_QR_FOOT,
  DESKTOP_QR_SHOWN,
  DESKTOP_QR_SIDE,
  DESKTOP_QR_TITLE_ID,
  desktopQrAddress,
  desktopQrFit,
  desktopQrShown,
  exampleQrUrl,
  type DesktopQrFit,
  type DesktopQrFoot,
} from "./desktop-qr";
import { DesktopQrView } from "./desktop-qr-view";

/**
 * The QR code of a creator page on computers (ADR 0101): where each template's box stands, when it shows, what it
 * holds, and the markup it is drawn as (no script, no control, no link; flat and still).
 */

type Locale = Profile["locale"];
const MESSAGES = { de, en, ar };
const FITS = ["column", "work", "full"] as const satisfies readonly DesktopQrFit[];

/**
 * Every template's fit (spec §10.1). A new template must take a row here: the test fails without one, so its author
 * decides where the box stands on its pages (and keeps that room free, linkyo-poster-template).
 */
const TEMPLATE_FITS: Readonly<Record<string, DesktopQrFit>> = {
  nocturne: "column",
  daylight: "column",
  marquee: "column",
  pulse: "column",
  atelier: "column",
  mono: "column",
  studio: "column",
  aura: "column",
  signal: "column",
  bloom: "column",
  folio: "work",
  werkbogen: "work",
  tiefdruck: "work",
  grundriss: "work",
  logbuch: "work",
  laufbahn: "full",
  leuchttisch: "full",
};

const layoutOf = (template: CreatorTemplateId, desktop?: "column" | "canvas") => resolveCreatorTheme({ template, ...(desktop ? { desktop } : {}) }).layout;

describe("desktopQrFit: where each page's box stands", () => {
  it("has a row for every template, and only for templates that exist", () => {
    for (const id of TEMPLATE_IDS) expect(TEMPLATE_FITS[id], `${id} has no row in TEMPLATE_FITS`).toBeDefined();
    for (const id of Object.keys(TEMPLATE_FITS)) expect(TEMPLATE_IDS, id).toContain(id);
  });

  it("gives each template's main page its fit, with a photo and without", () => {
    for (const id of TEMPLATE_IDS) {
      for (const photo of [true, false]) expect(desktopQrFit(layoutOf(id), { photo, project: false }), `${id}, photo ${String(photo)}`).toBe(TEMPLATE_FITS[id]);
    }
  });

  it("puts a page on the canvas desktop (ADR 0093) beside the wide canvas with a photo, beside the column without", () => {
    const canvasCapable = TEMPLATE_IDS.filter((id) => canvasDesktop(layoutOf(id, "canvas")));
    // The pilot runs on portrait, mono and duotone heroes; at least one template draws one.
    expect(canvasCapable.length).toBeGreaterThan(0);
    for (const id of canvasCapable) {
      expect(TEMPLATE_FITS[id], id).toBe("column");
      expect(desktopQrFit(layoutOf(id, "canvas"), { photo: true, project: false }), id).toBe("work");
      expect(desktopQrFit(layoutOf(id, "canvas"), { photo: false, project: false }), id).toBe("column");
    }
    // A page that asks for the canvas on a template that cannot draw it keeps its template's fit.
    for (const id of TEMPLATE_IDS.filter((each) => !canvasCapable.includes(each))) {
      expect(desktopQrFit(layoutOf(id, "canvas"), { photo: true, project: false }), id).toBe(TEMPLATE_FITS[id]);
    }
  });

  it("puts every project page beside the wide canvas, Laufbahn's and Leuchttisch's included", () => {
    for (const id of TEMPLATE_IDS) {
      for (const photo of [true, false]) expect(desktopQrFit(layoutOf(id), { photo, project: true }), id).toBe("work");
    }
  });
});

describe("desktopQrShown: the switch in Settings › Sichtbarkeit", () => {
  it("shows the box unless the page switched it off", () => {
    expect(desktopQrShown({})).toBe(true);
    expect(desktopQrShown({ visibility: {} })).toBe(true);
    expect(desktopQrShown({ visibility: { desktopQr: true } })).toBe(true);
    expect(desktopQrShown({ visibility: { desktopQr: false } })).toBe(false);
    expect(desktopQrShown({ visibility: { paused: true } })).toBe(true);
  });
});

describe("what the code holds and how it is named", () => {
  it("leads an example page or a prepared preview to its own address, with no marker", () => {
    expect(exampleQrUrl("https://link-web-one.vercel.app", "de", "lou-ferreira")).toBe("https://link-web-one.vercel.app/de/p/lou-ferreira");
    expect(exampleQrUrl("https://link-web-one.vercel.app", "ar", "elena-novak", "hafenlicht")).toBe("https://link-web-one.vercel.app/ar/p/elena-novak/hafenlicht");
    for (const url of [exampleQrUrl("http://localhost:3102", "en", "sample"), exampleQrUrl("http://localhost:3102", "en", "sample", "work")]) {
      expect(url).not.toContain("?");
      expect(url).not.toContain("src=");
    }
  });

  it("names the address by host and path, without scheme, query or trailing slash", () => {
    expect(desktopQrAddress("https://linkyo.app/mila?src=qr")).toBe("linkyo.app/mila");
    expect(desktopQrAddress("https://link-web-one.vercel.app/mila/hafenlicht?src=qr")).toBe("link-web-one.vercel.app/mila/hafenlicht");
    expect(desktopQrAddress("http://localhost:3102/de/p/lou-ferreira")).toBe("localhost:3102/de/p/lou-ferreira");
    expect(desktopQrAddress("https://link-web-one.vercel.app/de")).toBe("link-web-one.vercel.app/de");
    expect(desktopQrAddress("https://linkyo.app/")).toBe("linkyo.app");
  });

  it("titles the box with an id no project card can carry (cards use their slug as id)", () => {
    expect(PROJECT_SLUG.test(DESKTOP_QR_TITLE_ID)).toBe(false);
    expect(isProjectSlug(DESKTOP_QR_TITLE_ID)).toBe(false);
  });
});

describe("the class lists (spec §2.2)", () => {
  it("shows every box only on screens from lg with a fine pointer, and never competes with a print rule", () => {
    for (const fit of FITS) {
      const classes = DESKTOP_QR_SHOWN[fit].split(" ");
      expect(classes, fit).toContain("hidden");
      expect(classes, fit).toContain("not-print:lg:pointer-fine:block");
      expect(classes, fit).not.toContain("print:hidden");
      expect(classes, fit).not.toContain("print:block");
    }
  });

  it("hides only a fixed box on short windows; the band at the page's end covers nothing", () => {
    expect(DESKTOP_QR_SHOWN.column.split(" ")).toEqual(expect.arrayContaining(["fixed", "top-24", "layer-raised", "short:invisible"]));
    expect(DESKTOP_QR_SHOWN.work.split(" ")).toEqual(expect.arrayContaining(["2xl:fixed", "2xl:top-24", "2xl:layer-raised", "2xl:short:invisible", "2xl:p-0"]));
    expect(DESKTOP_QR_SHOWN.work).not.toMatch(/(^| )short:invisible/);
    expect(DESKTOP_QR_SHOWN.full).not.toMatch(/fixed|invisible/);
  });

  it("sets the side physically: right in German and English, left in Arabic, from 2xl on wide canvases, never on the band", () => {
    expect(DESKTOP_QR_SIDE).toEqual({ column: { ltr: "right-6", rtl: "left-6" }, work: { ltr: "2xl:right-6", rtl: "2xl:left-6" }, full: { ltr: "", rtl: "" } });
    expect(DESKTOP_QR_FOOT).toEqual({ plain: "pb-16", dock: "pb-24" });
  });
});

const ORIGIN = "https://link-web-one.vercel.app";
/** A page of each fit: its template and what its code holds. */
const PAGES: Readonly<Record<DesktopQrFit, { template: CreatorTemplateId; url: string }>> = {
  column: { template: "nocturne", url: `${ORIGIN}/mila?src=qr` },
  work: { template: "werkbogen", url: `${ORIGIN}/mila/hafenlicht?src=qr` },
  full: { template: "laufbahn", url: `${ORIGIN}/de/p/lou-ferreira` },
};

function render(fit: DesktopQrFit, locale: Locale, placement: "page" | "preview", foot?: DesktopQrFoot) {
  const { template, url } = PAGES[fit];
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "creator.desktopQr" });
  const modules = qrModules(url);
  const markup = renderToStaticMarkup(
    createElement(DesktopQrView, {
      placement,
      fit,
      ...(foot ? { foot } : {}),
      locale,
      theme: resolveCreatorTheme({ template }, { rtlScript: locale === "ar" }),
      ink: qrInk({ template }),
      modules,
      words: { title: t("title"), hint: t("hint"), label: t("label", { address: desktopQrAddress(url) }) },
    }),
  );
  return { markup, modules, url, t };
}

/** The opening tag of the first element named `tag`, and one attribute of it. */
const tagOf = (markup: string, tag: string): string => new RegExp(`<${tag}\\b[^>]*>`).exec(markup)?.[0] ?? "";
const attrOf = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const classesOf = (tag: string): string[] => (attrOf(tag, "class") ?? "").split(" ").filter(Boolean);
/** Every class of every element in the markup. */
const allClasses = (markup: string): string[] => [...markup.matchAll(/\sclass="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(" ").filter(Boolean));

describe("DesktopQrView on a page", () => {
  for (const fit of FITS) {
    for (const locale of ["de", "ar"] as const) {
      it(`draws the ${fit} box in ${locale}: a named aside, the card, the code with its address`, () => {
        const { markup, modules, url } = render(fit, locale, "page");
        // Nothing runs and nothing is a control: no script, no handler, no link, no button.
        expect(markup).not.toContain("<script");
        expect(markup).not.toMatch(/\son[a-z]+=/i);
        expect(markup).not.toContain("<a ");
        expect(markup).not.toContain("<button");
        // One complementary landmark, named by its title, with the fit as its hook.
        expect(markup.startsWith("<aside")).toBe(true);
        expect(markup.match(/<aside\b/g)).toHaveLength(1);
        const aside = tagOf(markup, "aside");
        expect(attrOf(aside, "aria-labelledby")).toBe(DESKTOP_QR_TITLE_ID);
        expect(attrOf(aside, "data-desktop-qr")).toBe(fit);
        expect(attrOf(aside, "lang")).toBe(locale);
        expect(attrOf(aside, "dir")).toBe(locale === "ar" ? "rtl" : "ltr");
        // The page's look on the box itself: it stands outside the page's root.
        expect(attrOf(aside, "style")).toContain("--creator-bg:");
        expect(attrOf(aside, "class")).toContain(DESKTOP_QR_SHOWN[fit]);
        expect(markup).toContain(`<p id="${DESKTOP_QR_TITLE_ID}"`);
        expect(markup).toContain("<div data-nosnippet=");
        // The code: an image named by its address, the path exactly the encoder's.
        const svg = tagOf(markup, "svg");
        expect(attrOf(svg, "role")).toBe("img");
        expect(attrOf(svg, "aria-label")).toContain(desktopQrAddress(url));
        expect(attrOf(svg, "viewBox")).toBe(`0 0 ${String(modules.size)} ${String(modules.size)}`);
        expect(attrOf(svg, "shape-rendering")).toBe("crispEdges");
        expect(attrOf(tagOf(markup, "path"), "d")).toBe(qrModules(url).path);
        // Flat and still: no shadow, no underline, no transition, no animation; the code is never mirrored.
        for (const banned of ["shadow", "underline", "transition", "animate-", "scale-x"]) expect(markup, banned).not.toContain(banned);
      });
    }
  }

  it("takes the inline end of the window from the page's language: right-6 in German, left-6 in Arabic", () => {
    const de = classesOf(tagOf(render("column", "de", "page").markup, "aside"));
    const arabic = render("column", "ar", "page").markup;
    expect(de).toContain("right-6");
    expect(de).not.toContain("left-6");
    expect(classesOf(tagOf(arabic, "aside"))).toContain("left-6");
    expect(classesOf(tagOf(arabic, "aside"))).not.toContain("right-6");
    expect(attrOf(tagOf(arabic, "aside"), "dir")).toBe("rtl");
  });

  it("stands beside a wide canvas only from 2xl, and the band of a full page has no side", () => {
    const work = { de: classesOf(tagOf(render("work", "de", "page").markup, "aside")), ar: classesOf(tagOf(render("work", "ar", "page").markup, "aside")) };
    expect(work.de).toContain("2xl:right-6");
    expect(work.ar).toContain("2xl:left-6");
    for (const classes of Object.values(work)) expect(classes.filter((name) => /^(left|right)-6$/.test(name))).toEqual([]);
    for (const locale of ["de", "ar"] as const) {
      const full = classesOf(tagOf(render("full", locale, "page").markup, "aside"));
      expect(full.filter((name) => /(^|:)(left|right)-6$/.test(name)), locale).toEqual([]);
    }
  });

  it("keeps room for Linkyo's dock at the band's foot (pb-24 on /p) on work and full pages only", () => {
    for (const fit of ["work", "full"] as const) {
      expect(classesOf(tagOf(render(fit, "de", "page").markup, "aside")), fit).toContain("pb-16");
      expect(classesOf(tagOf(render(fit, "de", "page", "plain").markup, "aside")), fit).toContain("pb-16");
      const dock = classesOf(tagOf(render(fit, "de", "page", "dock").markup, "aside"));
      expect(dock, fit).toContain("pb-24");
      expect(dock, fit).not.toContain("pb-16");
    }
    for (const foot of ["plain", "dock"] as const) {
      const column = classesOf(tagOf(render("column", "de", "page", foot).markup, "aside"));
      expect(column.filter((name) => name.startsWith("pb-")), foot).toEqual([]);
    }
  });

  it("speaks the page's language: the title, the hint and the code's label", () => {
    for (const locale of ["de", "ar"] as const) {
      const { markup, url, t } = render("column", locale, "page");
      expect(markup).toContain(`>${t("title")}</p>`);
      expect(markup).toContain(`>${t("hint")}</p>`);
      expect(attrOf(tagOf(markup, "svg"), "aria-label")).toBe(t("label", { address: desktopQrAddress(url) }));
    }
    expect(attrOf(tagOf(render("column", "de", "page").markup, "svg"), "aria-label")).toBe("QR-Code zu link-web-one.vercel.app/mila");
  });
});

describe("DesktopQrView in the dashboard's preview", () => {
  const visibility = new Set(
    FITS.flatMap((fit) => [...DESKTOP_QR_SHOWN[fit].split(" "), DESKTOP_QR_SIDE[fit].ltr, DESKTOP_QR_SIDE[fit].rtl]).concat(Object.values(DESKTOP_QR_FOOT)).filter(Boolean),
  );

  for (const fit of FITS) {
    it(`draws the ${fit} card in a plain div: no id, no landmark, always shown`, () => {
      for (const locale of ["de", "ar"] as const) {
        const { markup, url } = render(fit, locale, "preview", "dock");
        expect(markup.startsWith("<div data-desktop-qr-preview=")).toBe(true);
        const root = tagOf(markup, "div");
        expect(attrOf(root, "class")).toBeUndefined();
        expect(attrOf(root, "lang")).toBe(locale);
        expect(attrOf(root, "dir")).toBe(locale === "ar" ? "rtl" : "ltr");
        expect(attrOf(root, "style")).toContain("--creator-bg:");
        expect(markup).not.toMatch(/\sid="/);
        expect(markup).not.toContain("<aside");
        expect(markup).not.toContain("aria-labelledby");
        expect(markup).not.toContain("data-desktop-qr=");
        expect(allClasses(markup).filter((name) => visibility.has(name)), locale).toEqual([]);
        // The same code and words as on the page.
        expect(attrOf(tagOf(markup, "path"), "d")).toBe(qrModules(url).path);
        expect(attrOf(tagOf(markup, "svg"), "role")).toBe("img");
      }
    });
  }
});
