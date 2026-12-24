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
const repeater = (items: Item[], max: number, extra: { fold?: RepeaterFold<Item>; limitNote?: string; itemBadge?: (item: Item, index: number) => ReactNode } = {}) =>
  html(h(Repeater<Item>, { ...common, items, max, ...extra }));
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
          { key: index, className: "border rounded-card border-line bg-surface text-fg p-4 grid grid-cols-1 gap-4" },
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
});

describe("a Repeater with a fold, below fold.from items", () => {
  const fold = { from: FOLD_FROM, detail: () => "Sa., 3. Juli 2027", problem: () => "Datum fehlt", attempt: 2 };
  const markup = repeater(names(5), 12, { fold });
  const rows = markup.split(/<li\b(?!ne)/).slice(1);

  it("looks as without a fold: every item open in today's row, no toggle, no second line, no problem line", () => {
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row.startsWith(' class="border rounded-card border-line bg-surface text-fg p-4 grid grid-cols-1 gap-4"')).toBe(true);
    expect(markup).not.toContain("aria-expanded");
    expect(markup).not.toContain("Sa., 3. Juli 2027");
    expect(markup).not.toContain("Datum fehlt");
    expect(markup.match(/<input/g)).toHaveLength(5);
    // The same small up, down and remove, with the same names.
    expect(markup.match(/aria-label="Stadt 3 nach oben"/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Stadt 3 entfernen"');
    expect(markup).not.toContain("size-icon-button");
    expect(repeater(names(1), 12, { fold, limitNote: "Voll." })).not.toContain("Voll.");
  });

  it("keeps each item's fields in one group and its buttons in another, so they stay mounted when the list folds", () => {
    // The folded rows have the same two groups in the same places: React keeps the fields (and the focus in them).
    const folded = repeater(names(6), 12, { fold: { from: FOLD_FROM, show: { index: 0, seq: 1 } } });
    const firstRow = (html: string) => html.split(/<li\b(?!ne)/)[1] ?? "";
    for (const row of [firstRow(markup), firstRow(folded)]) {
      expect(row).toMatch(/^[^>]*><div class="flex flex-wrap items-center gap-1">/);
      expect(row).toContain('<div class="ms-auto flex shrink-0 items-center gap-1">');
      expect(row).toMatch(/<div id="[^"]+" data-fields="true" class="grid grid-cols-1 gap-4"><div/);
    }
  });

  it("lets the row's name take focus (after a removal), with the focus ring", () => {
    expect(markup.match(/<p dir="auto" data-row-name="true" tabindex="-1" class="[^"]*focus-visible:focus-ring[^"]*">Stadt \d<\/p>/g)).toHaveLength(5);
  });
});

describe("a change made in a row", () => {
  it("reaches the form as a function too, which puts it on the form's latest list (a batch added photos since)", () => {
    const shown = names(3);
    const updates: ((item: Item) => void)[] = [];
    const received: { next: Item[]; edit: (current: readonly Item[]) => Item[] }[] = [];
    html(
      h(Repeater<Item>, {
        ...common,
        items: shown,
        max: 0,
        fold: { from: FOLD_FROM },
        onItems: (next, edit) => received.push({ next, edit }),
        render: (item, update) => {
          updates.push(update);
          return h("span", null, item.name);
        },
      }),
    );
    // Item 2 replaced long after this render (its picture uploaded for seconds), while two items arrived.
    updates[1]?.({ name: "Neu" });
    const latest = [...shown, { name: "Stadt 4" }, { name: "Stadt 5" }];
    expect(received[0]?.next.map((item) => item.name)).toEqual(["Stadt 1", "Neu", "Stadt 3"]);
    expect(received[0]?.edit(latest).map((item) => item.name)).toEqual(["Stadt 1", "Neu", "Stadt 3", "Stadt 4", "Stadt 5"]);
    // A second change from the same old render finds the item by what it became.
    updates[1]?.({ name: "Neuer" });
    const now = received[0]?.edit(latest) ?? [];
    expect(received[1]?.edit(now).map((item) => item.name)).toEqual(["Stadt 1", "Neuer", "Stadt 3", "Stadt 4", "Stadt 5"]);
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
    // An address outside the list is loaded as it is, without the referrer (remoteImageProps).
    expect(html(h(ItemThumb, { image: { src: "https://media.example.com/m/a.jpg", alt: "" } }))).toContain('referrerPolicy="no-referrer"');
    // A platform's picture comes through our own optimizer (H2.2: the enforced policy names no platform).
    const platform = html(h(ItemThumb, { image: { src: "https://i.ytimg.com/vi/x/hqdefault.jpg", alt: "" } }));
    expect(platform).toContain("/_next/image?url=https%3A%2F%2Fi.ytimg.com");
    expect(platform).not.toContain('src="https://i.ytimg.com');
  });

  it("shows a calm tile without a picture", () => {
    expect(html(h(ItemThumb, { image: { src: "", alt: "" } }))).not.toContain("<img");
  });
});

describe("a Repeater with item marks (ADR 0097: the events editor's Past)", () => {
  /** Stadt 2 and Stadt 5 are marked, the others are not. */
  const itemBadge = (item: Item) => (/ [25]$/.test(item.name) ? h("span", { className: "mark" }, "Vorbei") : null);
  const mark = '<span class="flex shrink-0"><span class="mark">Vorbei</span></span>';

  it("puts the mark right after the name in a plain row, kept whole while the name truncates", () => {
    const markup = repeater(names(3), 12, { itemBadge });
    expect(markup).toContain(`<div class="flex min-w-0 flex-1 items-center gap-2"><p dir="auto" class="min-w-0 truncate text-small font-semibold">Stadt 2</p>${mark}</div>`);
    // A row without a mark has the same structure, and nothing after its name.
    expect(markup).toContain('<div class="flex min-w-0 flex-1 items-center gap-2"><p dir="auto" class="min-w-0 truncate text-small font-semibold">Stadt 1</p></div>');
    expect(markup.match(/Vorbei/g)).toHaveLength(1);
    // Up, down and remove keep naming the item alone.
    expect(markup).toContain('aria-label="Stadt 2 entfernen"');
  });

  it("puts it after the row's name below fold.from, which can still take focus, in the row's same two groups", () => {
    const markup = repeater(names(5), 12, { fold: { from: FOLD_FROM }, itemBadge });
    expect(markup).toMatch(new RegExp(`<p dir="auto" data-row-name="true" tabindex="-1" class="[^"]*focus-visible:focus-ring[^"]*">Stadt 2</p>${mark}</div>`));
    expect(markup.match(/<p dir="auto" data-row-name="true"/g)).toHaveLength(5);
    const row = markup.split(/<li\b(?!ne)/)[2] ?? "";
    expect(row).toMatch(/^[^>]*><div class="flex flex-wrap items-center gap-1"><div class="flex min-w-0 grow basis-32 items-center gap-2">/);
    expect(row).toContain('<div class="ms-auto flex shrink-0 items-center gap-1">');
    expect(row).toMatch(/<div id="[^"]+" data-fields="true" class="grid grid-cols-1 gap-4">/);
  });

  it("puts it inside a folded row's toggle, after the name and before the second line, so the toggle says it", () => {
    const markup = repeater(names(6), 100, { fold: { from: FOLD_FROM, detail: (item) => `Zeile ${item.name}` }, itemBadge });
    const toggles = markup.split('<button type="button" aria-expanded="false"').slice(1);
    expect(toggles).toHaveLength(6);
    expect(toggles[1]).toMatch(new RegExp(`<span dir="auto" class="min-w-0 truncate text-small font-semibold">Stadt 2</span>${mark}</span><span class="truncate text-small text-fg-secondary">Zeile Stadt 2</span>`));
    expect(toggles[4]).toContain(mark);
    expect(toggles[0]).not.toContain("Vorbei");
    expect(markup.match(/Vorbei/g)).toHaveLength(2);
  });

  it("changes nothing for a list without marks and without a fold (socials, music links, brands); a folded list without marks draws no mark", () => {
    expect(repeater(names(2), 4)).toBe(legacy(names(2), 4));
    const folded = repeater(names(6), 100, { fold: { from: FOLD_FROM } });
    expect(folded).toContain('<span class="grid min-w-0 flex-1 gap-0.5"><span class="flex min-w-0 items-center gap-2"><span dir="auto" class="min-w-0 truncate text-small font-semibold">Stadt 1</span></span>');
    expect(folded).not.toContain("flex shrink-0\"><span");
  });
});

describe("an item's name in a list with a fold or with marks", () => {
  // A Latin show name in an Arabic row ("Release night" beside "انتهى" at 320 px) keeps its own direction: it sits at
  // the row's start and is cut at its own end ("Release n…"), not at its first letters ("…lease night").
  const looks = {
    "a plain row with marks": repeater(names(3), 12, { itemBadge: () => null }),
    "a row below fold.from": repeater(names(5), 12, { fold: { from: FOLD_FROM } }),
    "a folded row": repeater(names(6), 100, { fold: { from: FOLD_FROM } }),
    "a folded row with marks": repeater(names(6), 100, { fold: { from: FOLD_FROM }, itemBadge: () => null }),
  };

  it.each(Object.entries(looks))("keeps its own direction and only the width its words need: %s", (_, markup) => {
    const tags = [...markup.matchAll(/<(p|span) dir="auto"[^>]*>Stadt \d<\/\1>/g)].map((match) => match[0]);
    expect(tags).toHaveLength((markup.match(/<li\b(?!ne)/g) ?? []).length);
    // The group around it grows; the name itself does not, so a short name sits at the row's start in either direction.
    for (const tag of tags) {
      expect(tag).toContain("truncate");
      expect(tag).not.toMatch(/\b(?:grow|flex-1|basis-32)\b/);
    }
  });
});
