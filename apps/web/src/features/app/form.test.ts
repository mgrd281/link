import { Button, IconButton, TooltipProvider } from "@linkyo/ui";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));

import { ItemThumb, Repeater, TextInput, type RepeaterFold } from "./form";
import { FOLD_FROM } from "./repeater-fold";

// The shared Repeater folds long lists only when a form asks for it (ADR 0096): the gallery and the events
// editor. Socials, music links, brands and project pictures pass no fold and keep today's markup, byte for byte.

interface Item {
  name: string;
}
const fail = (error: Error) => {
  throw error;
};
const html = (node: ReactNode) =>
  renderToStaticMarkup(h(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", onError: fail, children: h(TooltipProvider, { children: node }) }));

const common = {
  onItems: () => undefined,
  make: () => ({ name: "" }),
  itemLabel: (item: Item, index: number) => item.name || `Eintrag ${String(index + 1)}`,
  addLabel: "Eintrag hinzufügen",
  min: 1,
  render: (item: Item, update: (item: Item) => void) => h(TextInput, { label: "Name", value: item.name, onValue: (name: string) => update({ ...item, name }) }),
};
const repeater = (items: Item[], max: number, extra: { fold?: RepeaterFold<Item>; limitNote?: string } = {}) => html(h(Repeater<Item>, { ...common, items, max, ...extra }));
const names = (count: number): Item[] => Array.from({ length: count }, (_, index) => ({ name: `Stadt ${String(index + 1)}` }));

/** The Repeater as it was before ADR 0096 (8384284), drawn with the same kit, for the byte-for-byte check. */
function LegacyRepeater({ items, render, itemLabel, addLabel, max, min }: typeof common & { items: Item[]; max: number }) {
  const t = useTranslations("app.form");
  return h(
    "div",
    { className: "grid grid-cols-1 gap-3" },
    h(
      "ol",
      { className: "grid grid-cols-1 gap-3" },
      items.map((item, index) => {
        const name = itemLabel(item, index);
        return h(
          "li",
          { key: index, className: "grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-4" },
          h(
            "div",
            { className: "flex items-center gap-1" },
            h("p", { className: "min-w-0 flex-1 truncate text-small font-semibold" }, name),
            h(IconButton, { icon: ArrowUp, size: "sm", label: t("moveUp", { name }), disabled: index === 0 }),
            h(IconButton, { icon: ArrowDown, size: "sm", label: t("moveDown", { name }), disabled: index === items.length - 1 }),
            h(IconButton, { icon: Trash2, size: "sm", label: t("removeItem", { name }), disabled: items.length <= min, className: "text-danger-strong" }),
          ),
          render(item, () => undefined),
        );
      }),
    ),
    items.length < max ? h(Button, { icon: Plus, className: "justify-self-start" }, addLabel) : null,
  );
}
const legacy = (items: Item[], max: number) => html(h(LegacyRepeater, { ...common, items, max }));

describe("a Repeater without fold", () => {
  it("draws exactly today's markup, with room left and when full", () => {
    expect(repeater(names(2), 4)).toBe(legacy(names(2), 4));
    expect(repeater(names(3), 3)).toBe(legacy(names(3), 3));
    expect(repeater(names(8), 12)).toBe(legacy(names(8), 12));
  });

  it("draws the same markup with a fold while it has fewer items than fold.from", () => {
    const fold = { from: FOLD_FROM, detail: () => "Sa., 3. Juli 2027", problem: () => "Datum fehlt", attempt: 2 };
    expect(repeater(names(5), 12, { fold })).toBe(legacy(names(5), 12));
    expect(repeater(names(1), 12, { fold, limitNote: "Voll." })).toBe(legacy(names(1), 12));
  });
});

describe("a folded Repeater (from fold.from items)", () => {
  const fold: RepeaterFold<Item> = {
    from: FOLD_FROM,
    detail: (item) => `Zweite Zeile ${item.name}`,
    problem: (index) => (index === 2 ? "Datum und Stadt fehlen" : null),
  };
  const markup = repeater(names(6), 100, { fold });

  it("draws each item as one toggle row, its fields not mounted while folded", () => {
    expect(markup.match(/aria-expanded="false"/g)).toHaveLength(6);
    expect(markup).not.toContain("aria-expanded=\"true\"");
    // Nothing is named that is not on the page.
    expect(markup).not.toContain("aria-controls");
    expect(markup).not.toContain("<input");
    expect(markup).toContain("Zweite Zeile Stadt 4");
  });

  it("gives the toggle a 44 px target on touch and a chevron that holds still under reduced motion", () => {
    const toggle = /<button type="button" aria-expanded="false" class="([^"]*)"/.exec(markup)?.[1] ?? "";
    expect(toggle).toContain("min-h-control-md");
    expect(toggle).toContain("before:-inset-y-0.5");
    expect(toggle).toContain("pointer-fine:before:hidden");
    expect(toggle).toContain("text-start");
    expect(markup).toContain("lucide-chevron-down");
    expect(markup).toContain("motion-reduce:transition-none");
    // Up, down and remove stay beside each row, at the 40 px size that reaches 44 px on touch.
    expect(markup.match(/aria-label="Stadt 4 nach oben"/g)).toHaveLength(1);
    expect(markup).toContain("aria-label=\"Stadt 4 entfernen\"");
    expect(markup).toContain("size-icon-button");
  });

  it("says what a folded item still needs, in its row", () => {
    const row = markup.split(/<li\b(?!ne)/)[3] ?? "";
    expect(row).toContain("Datum und Stadt fehlen");
    expect(row).toContain("text-danger-strong");
    expect(row).toContain("lucide-circle-alert");
    expect(markup.match(/Datum und Stadt fehlen/g)).toHaveLength(1);
  });

  it("uses only the console's semantic classes (black and grey)", () => {
    expect(markup).not.toMatch(/\b(?:teal|gray|tint|white|ink)-/);
    expect(markup).not.toMatch(/shadow|underline/);
  });
});

describe("a folded Repeater asked to show one item (the gallery's Add descriptions)", () => {
  it("opens that item, and only that one, with its fields on the page", () => {
    const markup = repeater(names(8), 100, { fold: { from: FOLD_FROM, show: { index: 3, seq: 1 } } });
    expect(markup.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(markup.match(/aria-expanded="false"/g)).toHaveLength(7);
    const row = markup.split(/<li\b(?!ne)/)[4] ?? "";
    expect(row).toContain('aria-expanded="true"');
    expect(row).toContain("aria-controls");
    expect(row).toContain('value="Stadt 4"');
    expect(markup.match(/<input/g)).toHaveLength(1);
  });

  it("changes nothing below the fold, where every item is open", () => {
    const shown = repeater(names(3), 100, { fold: { from: FOLD_FROM, show: { index: 1, seq: 1 } } });
    expect(shown).toBe(repeater(names(3), 100, { fold: { from: FOLD_FROM } }));
  });
});

describe("the limit note", () => {
  it("takes the Add button's place once the list is full", () => {
    const full = repeater(names(3), 3, { limitNote: "Dieser Block ist voll." });
    expect(full).toContain("Dieser Block ist voll.");
    expect(full).not.toContain("Eintrag hinzufügen");
    const room = repeater(names(2), 3, { limitNote: "Dieser Block ist voll." });
    expect(room).not.toContain("Dieser Block ist voll.");
    expect(room).toContain("Eintrag hinzufügen");
  });

  it("is not said for a list that is filled another way (max 0: the gallery's Add photos)", () => {
    expect(repeater(names(2), 0, { limitNote: "Voll." })).not.toContain("Voll.");
  });
});

describe("ItemThumb", () => {
  it("is a 40 px picture the row's words describe, so the picture itself has no text", () => {
    // A picture our optimizer serves is asked for at 40 px.
    const thumb = html(h(ItemThumb, { image: { src: "/media/stage.webp", alt: "Bühne von oben" } }));
    expect(thumb).toContain("size-control-md");
    expect(thumb).toContain('alt=""');
    expect(thumb).toContain('sizes="40px"');
    expect(thumb).not.toContain("Bühne von oben");
    // A stored address is loaded as it is, without the referrer (remoteImageProps).
    expect(html(h(ItemThumb, { image: { src: "https://media.example.com/m/a.jpg", alt: "" } }))).toContain('referrerPolicy="no-referrer"');
  });

  it("shows a calm tile without a picture", () => {
    expect(html(h(ItemThumb, { image: { src: "", alt: "" } }))).not.toContain("<img");
  });
});
