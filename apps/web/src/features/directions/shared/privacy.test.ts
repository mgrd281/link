import type { Block } from "@linkyo/blocks";
import { contrastRatio, PRESET_IDS, resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { noticeGate, returnFocus } from "./privacy";
import { choiceButton, SETTINGS_CARD_BG } from "./privacy-classes";
import { externalProviders } from "./providers";

describe("privacy settings in the creator's colours", () => {
  // The palette role behind each background class the settings layer may use.
  const ROLE = { "bg-creator-bg": "bg", "bg-creator-surface": "surface", "bg-creator-surface-2": "surface2" } as const;

  it("draws the consent switch at 3:1 against its card in every template, preset and mode (WCAG 1.4.11)", () => {
    const role = ROLE[SETTINGS_CARD_BG as keyof typeof ROLE];
    expect(role).toBeDefined();
    const configs: CreatorThemeConfig[] = [
      ...TEMPLATE_IDS.map((template) => ({ template })),
      ...PRESET_IDS.flatMap((preset) => [{ preset }, { preset, mode: "light" as const }, { preset, mode: "dark" as const }]),
      ...["#00454C", "#E11D48", "#FACC15", "#22C55E", "#FFFFFF", "#000000"].flatMap((accent) => [{ accent, mode: "light" as const }, { accent, mode: "dark" as const }]),
    ];
    for (const config of configs) {
      const palette = resolveCreatorTheme(config).palette;
      const card = palette[role];
      const name = JSON.stringify(config);
      // Off: the line-strong track (the knob is the surface colour, close to the card); on: the accent.
      expect(contrastRatio(palette.lineStrong, card), `${name} off`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(palette.accent, card), `${name} on`).toBeGreaterThanOrEqual(3);
    }
  });

  it("draws both choices of the bar alike, outlined at 3:1 against the bar's surface, never filled (audit item 49)", () => {
    expect(choiceButton).toContain("border-creator-line-strong");
    expect(choiceButton).not.toMatch(/(^| )bg-creator-accent( |$)/);
    const configs: CreatorThemeConfig[] = [
      ...TEMPLATE_IDS.map((template) => ({ template })),
      ...PRESET_IDS.flatMap((preset) => [{ preset }, { preset, mode: "light" as const }, { preset, mode: "dark" as const }]),
      ...["#00454C", "#E11D48", "#FACC15", "#473A33", "#FFFFFF", "#000000"].flatMap((accent) => [{ accent, mode: "light" as const }, { accent, mode: "dark" as const }]),
    ];
    for (const config of configs) {
      const palette = resolveCreatorTheme(config).palette;
      expect(contrastRatio(palette.lineStrong, palette.surface), JSON.stringify(config)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(palette.fg, palette.surface), JSON.stringify(config)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("when the notice comes (audit item 49)", () => {
  it("never before the visitor scrolls, even with a card in the first screen", () => {
    let due = 0;
    const gate = noticeGate(() => (due += 1));
    gate.card("first", true);
    expect(due).toBe(0);
    gate.scrolled();
    expect(due).toBe(1);
  });

  it("only once a card is near after a scroll, and only once", () => {
    let due = 0;
    const gate = noticeGate(() => (due += 1));
    gate.scrolled();
    expect(due).toBe(0);
    gate.card("far", false);
    expect(due).toBe(0);
    gate.card("near", true);
    gate.card("other", true);
    gate.scrolled();
    expect(due).toBe(1);
  });

  it("not for a card that went out of range before the visitor scrolled", () => {
    let due = 0;
    const gate = noticeGate(() => (due += 1));
    gate.card("card", true);
    gate.card("card", false);
    gate.scrolled();
    expect(due).toBe(0);
  });
});

describe("focus after a choice (audit item 37)", () => {
  /** A stand-in for the document's focus: an element takes focus when it can. */
  function fakePage() {
    const page = { activeElement: null as unknown };
    const element = (name: string, { connected = true, focusable = true, insideNotice = false } = {}) => {
      const node = {
        name,
        isConnected: connected,
        ownerDocument: page,
        closest: (selector: string) => (selector === "[data-privacy-notice]" && insideNotice ? node : null),
        focus: () => {
          if (focusable) page.activeElement = node;
        },
      };
      return node as unknown as HTMLElement;
    };
    return { page, element };
  }

  it("goes back to the element it came from", () => {
    const { page, element } = fakePage();
    const from = element("card");
    expect(returnFocus(from, element("settings"), true)).toBe(from);
    expect(page.activeElement).toBe(from);
  });

  it("goes to \"Privacy settings\" when it came from nowhere, from a removed element or from one that takes no focus", () => {
    for (const from of [null, fakePage().element("gone", { connected: false })]) {
      const { page, element } = fakePage();
      const settings = element("settings");
      expect(returnFocus(from, settings, false)).toBe(settings);
      expect(page.activeElement).toBe(settings);
    }
    const { page, element } = fakePage();
    const settings = element("settings");
    expect(returnFocus(element("text", { focusable: false }), settings, true)).toBe(settings);
    expect(page.activeElement).toBe(settings);
  });

  it("never stays inside the notice that is about to close", () => {
    const { page, element } = fakePage();
    const settings = element("settings");
    expect(returnFocus(element("allow", { insideNotice: true }), settings, true)).toBe(settings);
    expect(page.activeElement).toBe(settings);
  });
});

const poster = { src: "none:", alt: "" };
const base = { visible: true, highlight: false };

describe("privacy notice", () => {
  it("lists only YouTube, the one player a page can load; TikTok, Instagram and Vimeo cards open the platform", () => {
    const blocks: Block[] = [
      { ...base, id: "l", type: "link", title: "Shop", url: "https://example.com" },
      { ...base, id: "v", type: "video", title: "Clip", provider: "youtube", url: "https://youtube.com/watch?v=x", poster },
      {
        ...base,
        id: "s",
        type: "shorts",
        items: [
          { title: "a", url: "https://www.tiktok.com/@x/video/1", poster },
          { title: "b", url: "https://youtube.com/shorts/y", poster },
        ],
      },
      { ...base, id: "u", type: "video", title: "Own", provider: "upload", url: "https://example.com/v.mp4", poster },
      { ...base, id: "t", type: "video", title: "Clip", provider: "tiktok", url: "https://www.tiktok.com/@x/video/2", poster },
      { ...base, id: "m", type: "video", title: "Clip", provider: "vimeo", url: "https://vimeo.com/1", poster },
    ];
    expect(externalProviders(blocks)).toEqual(["YouTube"]);
    expect(externalProviders(blocks.filter((block) => block.id !== "v" && block.id !== "s"))).toEqual([]);
  });

  it("is not needed on pages without players", () => {
    expect(externalProviders([{ ...base, id: "l", type: "link", title: "Shop", url: "https://example.com" }])).toEqual([]);
  });
});

describe("YouTube links", () => {
  it("finds the video in every kind of YouTube link and nothing elsewhere", async () => {
    const { youtubeId } = await import("./providers");
    expect(youtubeId("https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=12")).toBe("aqz-KE-bpKQ");
    expect(youtubeId("https://youtu.be/aqz-KE-bpKQ")).toBe("aqz-KE-bpKQ");
    expect(youtubeId("https://youtube.com/shorts/aqz-KE-bpKQ?feature=share")).toBe("aqz-KE-bpKQ");
    expect(youtubeId("https://m.youtube.com/embed/aqz-KE-bpKQ")).toBe("aqz-KE-bpKQ");
    expect(youtubeId("https://example.com/watch?v=aqz-KE-bpKQ")).toBeNull();
    expect(youtubeId("https://www.youtube.com/@channel")).toBeNull();
    expect(youtubeId("not a url")).toBeNull();
  });
});
