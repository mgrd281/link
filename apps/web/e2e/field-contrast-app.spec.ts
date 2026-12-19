import { expect, test, type Page } from "@playwright/test";

/**
 * Programme D1.6: a field is found by its frame (WCAG 1.4.11 Non-text Contrast, ADR 0007). On computed styles, light
 * and dark: the frame of TextField (outline and filled), of Select and of the homepage's claim form, at rest, has at
 * least 3:1 against what lies around it. The frame's colour is laid over the field's own fill (a border is drawn over
 * the element's background) and compared with the first opaque background outside the field. Where the fill itself
 * stands out more (the light claim box on the closing teal band), the fill is the edge that is measured.
 *
 * Before D1 the filled variant and the claim form had no frame: their fill against the page was 1.08:1 in light and
 * 1.03:1 in dark.
 */

interface Measured {
  name: string;
  ratio: number;
  edge: string;
  around: string;
}

/** The ratios of every field the selectors find on the page, at rest (no hover, no focus). */
async function measure(page: Page, fields: Record<string, string>): Promise<Measured[]> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return page.evaluate((selectors) => {
    type Rgba = [number, number, number, number];
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!probe) throw new Error("no canvas");
    /** Any CSS colour (rgb, oklch, color-mix…) as 0–255 RGBA, through the canvas. */
    const rgba = (color: string): Rgba => {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = "#000";
      probe.fillStyle = color;
      probe.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = probe.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: Rgba, below: Rgba): Rgba => {
      const a = top[3] + below[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    /** The colour behind an element: its ancestors' backgrounds laid over each other up to the first opaque one. */
    const behind = (element: Element | null): Rgba => {
      const layers: Rgba[] = [];
      for (let node = element; node; node = node.parentElement) {
        const color = rgba(getComputedStyle(node).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
      }
      // The canvas under everything is the page's own (light: white; dark: the document's colour scheme).
      let result: Rgba = rgba(getComputedStyle(document.documentElement).backgroundColor);
      if (result[3] < 1) result = matchMedia("(prefers-color-scheme: dark)").matches ? [0, 0, 0, 1] : [255, 255, 255, 1];
      for (const layer of layers.reverse()) result = over(layer, result);
      return result;
    };
    const luminance = ([r, g, b]: Rgba) => {
      const channel = (value: number) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const contrast = (a: Rgba, b: Rgba) => {
      const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
      return (high + 0.05) / (low + 0.05);
    };
    const css = ([r, g, b]: Rgba) => `rgb(${[r, g, b].map((v) => Math.round(v)).join(" ")})`;

    const results: { name: string; ratio: number; edge: string; around: string }[] = [];
    for (const [name, selector] of Object.entries(selectors)) {
      const elements = [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => element.getClientRects().length > 0);
      if (elements.length === 0) results.push({ name: `${name}: missing`, ratio: 0, edge: "", around: "" });
      elements.forEach((element, index) => {
        const style = getComputedStyle(element);
        const width = Number.parseFloat(style.borderTopWidth);
        const fill = over(rgba(style.backgroundColor), behind(element.parentElement));
        const around = behind(element.parentElement);
        const border = width > 0 && style.borderTopStyle !== "none" ? over(rgba(style.borderTopColor), fill) : fill;
        const [edge, ratio] = contrast(border, around) >= contrast(fill, around) ? [`frame ${css(border)}`, contrast(border, around)] : [`fill ${css(fill)}`, contrast(fill, around)];
        results.push({ name: `${name} #${String(index + 1)}`, ratio: Math.round(ratio * 100) / 100, edge, around: css(around) });
      });
    }
    return results;
  }, fields);
}

const FIELDS: Record<string, Record<string, string>> = {
  // TextField variant="filled" (the e-mail field).
  "/signup": { "TextField filled": "div:has(> input#signup-email)" },
  "/login": { "TextField filled": "div.group\\/field:has(> input)" },
  // The claim form's box, at the top and in the closing teal band.
  "": { "claim form": "form.group\\/claim > div:has(> div > input)" },
  // The design system page: TextField variant="outline" and Select.
  "/design": { "TextField outline": "div.group\\/field:has(> input:not(:disabled))", Select: "select:not(:disabled)" },
};

for (const scheme of ["light", "dark"] as const) {
  for (const locale of ["de", "ar"] as const) {
    test(`D1.6: field frames have at least 3:1 at rest (${locale}, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const failing: string[] = [];
      const all: string[] = [];
      for (const [route, fields] of Object.entries(FIELDS)) {
        await page.goto(`/${locale}${route}`);
        await page.waitForLoadState("networkidle");
        for (const field of await measure(page, fields)) {
          const line = `/${locale}${route} ${field.name}: ${String(field.ratio)}:1 (${field.edge} on ${field.around})`;
          all.push(line);
          if (field.ratio < 3) failing.push(line);
        }
      }
      test.info().annotations.push({ type: "field-contrast", description: all.join("\n") });
      expect(failing, all.join("\n")).toEqual([]);
    });
  }
}
