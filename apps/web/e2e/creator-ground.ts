import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { Page } from "@playwright/test";

/** What a creator page stands on, read back from the browser: for the specs of its dark mode (D4 item 8). */

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => String(parseInt(hex.slice(at, at + 2), 16))).join(", ")})`;

/** The page colour of a theme in one scheme, as the browser words it. */
export const groundOf = (theme: CreatorThemeConfig, scheme: "light" | "dark") => rgb(resolveCreatorTheme({ ...theme, mode: scheme }).palette.bg);

/** What the page and every box with a creator theme stand on: their own colour, or the page's where they have none. */
export const grounds = (page: Page) =>
  page.evaluate(() => {
    const colour = (element: Element) => getComputedStyle(element).backgroundColor;
    const roots = [...document.querySelectorAll('[style*="--creator-bg:"]')];
    const probe = document.createElement("i");
    return {
      roots: roots.map((root) => {
        root.append(probe);
        probe.style.backgroundColor = "var(--creator-bg)";
        const palette = colour(probe);
        probe.remove();
        return { tag: root.localName, palette, painted: colour(root) };
      }),
      html: colour(document.documentElement),
      body: colour(document.body),
      scheme: getComputedStyle(document.documentElement).colorScheme,
    };
  });
