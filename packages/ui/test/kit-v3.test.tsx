import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { CalendarClock } from "lucide-react";
import * as RadixUi from "radix-ui";
import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Banner } from "../src/banner";
import { Button } from "../src/button";
import { Card } from "../src/card";
import { EmptyState } from "../src/empty-state";
import { TextField } from "../src/field";
import { describeField, FieldShell } from "../src/field-shell";
import { FilterSheet } from "../src/filter-sheet";
import { IconButton } from "../src/icon-button";
import { TRACK, TRACK_ITEM } from "../src/lib/track";
import { RadioCard } from "../src/radio-card";
import { Segmented } from "../src/segmented";
import { Select } from "../src/select";
import { DISMISS_SHARE, dragCloses, dragOffset, Sheet, STILL_FOR } from "../src/sheet";
import { Skeleton } from "../src/skeleton";
import { Tabs } from "../src/tabs";
import { TooltipProvider } from "../src/tooltip";
import { TextArea } from "../src/text-area";

// A portal draws nothing on the server: the sheet is rendered in place here, so its markup can be read.
vi.mock("radix-ui", async (original) => {
  const radix = await original<typeof RadixUi>();
  return { ...radix, Dialog: { ...radix.Dialog, Portal: ({ children }: { children?: ReactNode }) => children } };
});

const SRC = path.resolve(import.meta.dirname, "../src");
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");
/** The code without its comments (block, JSX and line comments). */
const code = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
/** The pieces D2.2 added or changed (first half). */
const V3_FILES = ["banner.tsx", "card.tsx", "empty-state.tsx", "field.tsx", "field-shell.tsx", "filter-sheet.tsx", "radio-card.tsx", "select.tsx", "sheet.tsx", "skeleton.tsx", "tabs.tsx", "text-area.tsx", "button.tsx", "lib/track.ts"];
/** The class attribute of every element whose class list contains `marker`. */
const classesWith = (html: string, marker: string) => [...html.matchAll(/class="([^"]*)"/g)].map(([, value]) => value ?? "").filter((value) => value.split(" ").includes(marker));

describe("kit v3: the rules every piece keeps (ADR 0127, D2.2)", () => {
  it("reads real files (the checks would pass on nothing)", () => {
    for (const file of V3_FILES) expect(read(file).length, file).toBeGreaterThan(100);
  });

  it("uses no palette, tint or disabled-grey class, no shadow, no underline and no console marker", () => {
    for (const file of V3_FILES) {
      const text = code(file);
      expect(text, file).not.toMatch(/\b(?:bg|text|border|ring|outline|fill|stroke)-(?:teal|gray|graphite|night|lime|ink|white|paper)(?:-\d+)?\b/);
      expect(text, file).not.toMatch(/\btint-/);
      expect(text, file).not.toMatch(/\b(?:drop-|inset-|text-)?shadow-(?!none)/);
      expect(text, file).not.toMatch(/\bunderline\b|decoration-/);
      expect(text, file).not.toMatch(/data-console/);
      // Unavailable items in a creator's tone are creator-fg-muted plus a word, never the product's disabled grey.
      expect(text, file).not.toMatch(/fg-disabled/);
    }
  });

  it("moves only where motion is allowed: every animation is motion-safe", () => {
    for (const file of V3_FILES) {
      for (const match of code(file).matchAll(/(\S*)animate-[a-z-]+/g)) expect(match[0], file).toMatch(/motion-safe:/);
    }
  });

  it("names no German, English or Arabic word: all words are props", () => {
    for (const file of ["banner.tsx", "empty-state.tsx", "field-shell.tsx", "radio-card.tsx", "sheet.tsx", "tabs.tsx", "text-area.tsx"]) {
      // Text between a tag and a closing tag, the only place JSX keeps literal words.
      const jsxText = [...code(file).matchAll(/>([^<>{};=]*[A-Za-zÄÖÜäöüß\u0600-\u06FF][^<>{};=]*)<\//g)].map(([, words]) => (words ?? "").trim()).filter(Boolean);
      expect(jsxText, file).toEqual([]);
    }
  });
});

describe("FieldShell (label, hint, error, live region)", () => {
  it("ties the message and the note to the control, the message first", () => {
    expect(describeField("f", { hint: "Kurz" })).toMatchObject({ describedBy: "f-message", hasMessage: true, showNote: false });
    expect(describeField("f", { note: "83.1K" })).toMatchObject({ describedBy: "f-note", hasMessage: false, showNote: true });
    expect(describeField("f", { hint: "Kurz", note: "83.1K" }).describedBy).toBe("f-message f-note");
    // An error takes the note's place.
    expect(describeField("f", { error: "Fehlt", note: "83.1K" }).describedBy).toBe("f-message");
    expect(describeField("f", {}).describedBy).toBeUndefined();
    expect(describeField("f", { live: true }).describedBy).toBe("f-message");
  });

  it("keeps one polite live message for hint and error, and says an error with a glyph and words", () => {
    const hint = renderToStaticMarkup(
      <FieldShell id="f" label="Name" hint="So heißt du auf der Seite">
        <input id="f" />
      </FieldShell>,
    );
    expect(hint).toContain('<label for="f"');
    expect(hint).toMatch(/<div id="f-message" aria-live="polite"[^>]*>.*So heißt du/);
    const error = renderToStaticMarkup(
      <FieldShell id="f" label="Name" hint="So heißt du" error="Gib deinen Namen ein.">
        <input id="f" />
      </FieldShell>,
    );
    expect(error).toMatch(/<div id="f-message" aria-live="polite"[^>]*><span[^>]*><svg/);
    expect(error).toContain("Gib deinen Namen ein.");
    expect(error).not.toContain("So heißt du");
  });

  it("is the shell of TextField, Select and TextArea alike", () => {
    const field = renderToStaticMarkup(<TextField id="a" label="Name" hint="Kurz" />);
    const select = renderToStaticMarkup(<Select id="b" label="Rolle" value="" onValueChange={() => undefined} options={[]} hint="Kurz" />);
    const area = renderToStaticMarkup(<TextArea id="c" label="Bio" hint="Kurz" />);
    for (const [html, id] of [
      [field, "a"],
      [select, "b"],
      [area, "c"],
    ] as const) {
      expect(html).toContain(`<label for="${id}" class="text-small font-medium text-fg">`);
      expect(html).toContain(`aria-describedby="${id}-message"`);
      expect(html).toContain(`<div id="${id}-message" aria-live="polite" class="text-small empty:-mt-2">`);
    }
  });

  it("keeps the product fields as they were: framed in line-input, focus inside the edge", () => {
    const field = renderToStaticMarkup(<TextField label="Name" />);
    expect(field).toMatch(/class="[^"]*border-line-input bg-surface-elevated[^"]*focus-within:focus-field/);
    expect(field).toContain("rounded-md");
    const filled = renderToStaticMarkup(<TextField label="E-Mail" variant="filled" />);
    expect(filled).toMatch(/rounded-lg[^"]*bg-canvas-muted/);
    const invalid = renderToStaticMarkup(<TextField label="E-Mail" error="Fehlt" />);
    expect(invalid).toContain("border-danger-strong bg-danger-subtle");
    expect(invalid).toContain('aria-invalid="true"');
  });

  it('draws tone="creator" in the creator roles only', () => {
    for (const html of [
      renderToStaticMarkup(<TextField tone="creator" label="Name" hint="Kurz" icon={CalendarClock} />),
      renderToStaticMarkup(<Select tone="creator" label="Dauer" value="" onValueChange={() => undefined} options={[]} placeholder="—" hint="Kurz" />),
      renderToStaticMarkup(<TextArea tone="creator" label="Nachricht" hint="Kurz" />),
    ]) {
      expect(html).toContain("border-creator-line-strong");
      expect(html).toContain("bg-creator-surface");
      expect(html).toMatch(/rounded-creator-(?:button|card)/);
      expect(html).toContain("text-creator-fg-muted");
      expect(html).not.toMatch(/\b(?:text|bg|border)-(?:fg|surface|line|danger|canvas)\b/);
    }
    const invalid = renderToStaticMarkup(<TextField tone="creator" label="Name" error="Gib deinen Namen ein." />);
    // No danger colour that may fail on a creator's surface: a glyph, words and the creator's text colour.
    expect(invalid).toContain("border-creator-fg");
    expect(invalid).not.toContain("danger");
    expect(invalid).toMatch(/<svg[^>]*lucide-circle-alert/);
  });
});

describe("TextArea", () => {
  const area = (value: string, extra: Partial<Parameters<typeof TextArea>[0]> = {}) =>
    renderToStaticMarkup(<TextArea id="bio" label="Kurze Bio" value={value} onChange={() => undefined} maxLength={20} count={{ limitLabel: "Limit erreicht" }} {...extra} />);

  it("grows with its text from its rows to eight, then scrolls", () => {
    expect(area("")).toContain('rows="3"');
    expect(area("a\nb\nc\nd")).toContain('rows="5"');
    expect(area("\n".repeat(20))).toContain('rows="8"');
    expect(area("", { maxRows: 4 })).toContain('rows="3"');
  });

  it("counts near the limit only, hidden from screen readers, and says the limit in words once it is reached", () => {
    expect(area("kurz")).not.toContain("4/20");
    expect(area("x".repeat(16))).toMatch(/<span aria-hidden="true" class="flex"><span[^>]*>16\/20<\/span><\/span>/);
    expect(area("x".repeat(16))).not.toContain("Limit erreicht");
    expect(area("x".repeat(20))).toContain('<span class="sr-only">Limit erreicht</span>');
    expect(area("ab", { count: { limitLabel: "Limit erreicht", always: true } })).toContain("2/20");
  });

  it("runs free text in its own direction, and code left to right", () => {
    expect(area("")).not.toContain('dir="auto"');
    expect(area("Hallo")).toContain('dir="auto"');
    expect(area("<a>", { mono: true })).toContain('dir="ltr"');
    expect(area("<a>", { mono: true })).toContain('wrap="off"');
  });
  it("takes the card radius in a creator's tone (several lines are a card, never a pill)", () => {
    const html = area("", { tone: "creator" });
    expect(html).toContain("rounded-creator-card");
    expect(html).not.toContain("rounded-creator-button");
  });
});

describe("Sheet (moved from the dashboard, behaviour unchanged)", () => {
  it("closes on a pull past a quarter of its height, or on a flick while the finger still moves", () => {
    expect(DISMISS_SHARE).toBe(0.25);
    expect(dragCloses({ delta: 101, height: 400, speed: 0, stillFor: 0 })).toBe(true);
    expect(dragCloses({ delta: 99, height: 400, speed: 0, stillFor: 0 })).toBe(false);
    expect(dragCloses({ delta: 30, height: 400, speed: 0.8, stillFor: 10 })).toBe(true);
    // A finger that stood still before letting go has no speed left: a hold, not a flick.
    expect(dragCloses({ delta: 30, height: 400, speed: 0.8, stillFor: STILL_FOR + 1 })).toBe(false);
    // Upward never closes.
    expect(dragCloses({ delta: -300, height: 400, speed: 2, stillFor: 0 })).toBe(false);
  });

  it("follows the finger downward and gives way only a little upward", () => {
    expect(dragOffset(120)).toBe(120);
    expect(dragOffset(-100)).toBe(-20);
  });

  const sheet = (props: Partial<Parameters<typeof Sheet>[0]> = {}, dir: "ltr" | "rtl" = "ltr") =>
    renderToStaticMarkup(
      <TooltipProvider>
        <RadixUi.Direction.Provider dir={dir}>
          <Sheet open onOpenChange={() => undefined} title="Profil" closeLabel="Schließen" {...props}>
            <p>Inhalt</p>
          </Sheet>
        </RadixUi.Direction.Provider>
      </TooltipProvider>,
    );

  it("is a dialog with its title, a grabber and the close button named by its words", () => {
    const html = sheet({ description: "Der Kopf deiner Seite" });
    expect(html).toContain('role="dialog"');
    expect(html).toMatch(/<h2[^>]*>Profil<\/h2>/);
    expect(html).toContain('aria-label="Schließen"');
    expect(html).toContain("data-sheet-body");
    expect(html).toContain("touch-none");
    expect(html).not.toContain("data-console");
    expect(sheet({ console: true })).toContain('data-console="local"');
  });

  it("comes in from the end of the line: the start in Arabic, from the page's direction", () => {
    expect(sheet()).toContain("--step:1");
    expect(sheet({}, "rtl")).toContain("--step:-1");
  });

  it('draws tone="creator" in the creator roles, with their variables and a close button that needs no tooltip layer', () => {
    // No TooltipProvider around it: a creator's page has none, and the creator close button must not ask for one.
    const html = renderToStaticMarkup(
      <Sheet open onOpenChange={() => undefined} title="Datum wählen" closeLabel="Schließen" tone="creator" style={{ "--creator-bg": "var(--test-bg)" } as CSSProperties}>
        <p>Inhalt</p>
      </Sheet>,
    );
    expect(html).toContain("bg-creator-bg font-creator-body text-creator-fg");
    expect(html).toContain("border-creator-line");
    expect(html).toContain("font-creator-display");
    expect(html).toContain("--creator-bg:var(--test-bg)");
    expect(html).toMatch(/<button[^>]*aria-label="Schließen"[^>]*class="[^"]*border-creator-line-strong/);
    expect(html).not.toMatch(/\b(?:bg-surface-elevated|border-line|bg-line-strong|text-fg-secondary)\b/);
    expect(html).not.toContain("data-console");
  });

  it("puts the confirming action in the phone's navigation row, focusable while it waits", () => {
    const html = sheet({ confirm: { label: "Sichern", onConfirm: () => undefined, disabled: true }, cancel: { label: "Abbrechen", onCancel: () => undefined } });
    expect(html).toContain(">Sichern<");
    expect(html).toContain(">Abbrechen<");
    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>/);
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*<span[^>]*>Sichern/);
  });
});

describe("FilterSheet on the kit's Sheet", () => {
  it("opens a sheet with the filters, a reset and a done button, and reads its title out on open", () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <FilterSheet title="Filter" activeCount={1} activeLabel={(count) => `${String(count)} Filter aktiv`} resetLabel="Zurücksetzen" doneLabel="12 zeigen" closeLabel="Schließen" onReset={() => undefined} open>
          <span>chips</span>
        </FilterSheet>
      </TooltipProvider>,
    );
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain(">Zurücksetzen<");
    expect(html).toContain(">12 zeigen<");
    expect(html).toContain("chips");
  });
});

describe("Tabs share Segmented's track", () => {
  const tabs = renderToStaticMarkup(
    <Tabs label="Was anpassen" value="look" onValueChange={() => undefined} tabs={[{ value: "look", label: "Aussehen" }, { value: "fonts", label: "Schrift" }]}>
      {(value) => <p>{value}</p>}
    </Tabs>,
  );
  const segmented = renderToStaticMarkup(<Segmented label="Gerät" value="a" onValueChange={() => undefined} options={[{ value: "a", label: "A" }, { value: "b", label: "B" }]} />);

  it("are real tabs: a named tablist, one selected tab and only the chosen panel's content", () => {
    expect(tabs).toContain('role="tablist"');
    expect(tabs).toContain('aria-label="Was anpassen"');
    expect(tabs.match(/role="tab"/g)).toHaveLength(2);
    expect(tabs).toMatch(/aria-selected="true"[^>]*>Aussehen</);
    expect(tabs).toContain("<p>look</p>");
    expect(tabs).not.toContain("<p>fonts</p>");
  });

  it("draw the same track and items as the segmented control", () => {
    for (const html of [tabs, segmented]) {
      for (const part of TRACK.split(" ")) expect(html, part).toContain(part);
      for (const part of TRACK_ITEM.split(" ")) expect(html, part).toContain(part);
    }
    // The chosen item is a raised tile with an input-strength frame; forced colours keep an outline.
    expect(tabs).toContain("data-[state=active]:border-line-input");
    expect(tabs).toContain("forced-colors:data-[state=active]:outline");
    expect(segmented).toContain("data-[state=on]:border-line-input");
  });

  it("carry one motion, the panel's fade, and only where motion is allowed", () => {
    expect(tabs.match(/animate-[a-z-]+/g)).toEqual(["animate-fade-in", "animate-fade-in"]);
    expect(classesWith(tabs, "motion-safe:animate-fade-in")).toHaveLength(2);
  });
});

describe("Card v3", () => {
  it("has a size, a tone and an interactive state", () => {
    expect(renderToStaticMarkup(<Card />)).toBe('<div class="border rounded-card border-line bg-surface text-fg p-5"></div>');
    expect(renderToStaticMarkup(<Card size="lg" />)).toContain("rounded-panel");
    expect(renderToStaticMarkup(<Card tone="muted" size="sm" />)).toContain("bg-canvas-muted");
    const creator = renderToStaticMarkup(<Card tone="creator" interactive />);
    expect(creator).toContain("rounded-creator-card border-creator-line bg-creator-surface text-creator-fg");
    expect(creator).toContain("hover:border-creator-line-strong");
    expect(creator).toContain("focus-visible:focus-ring");
  });

  it("stands apart by a frame, a step in the fill, or a dashed frame, and never by two of them (D2.3)", () => {
    const muted = renderToStaticMarkup(<Card tone="muted" />);
    expect(muted).toContain("border-0 bg-canvas-muted");
    expect(renderToStaticMarkup(<Card tone="elevated" />)).toContain("border-line bg-surface-elevated");
    expect(renderToStaticMarkup(<Card tone="empty" />)).toContain("border-dashed border-line-strong");
    expect(renderToStaticMarkup(<Card tone="empty" />)).not.toMatch(/\bbg-/);
    for (const tone of ["surface", "elevated", "muted", "empty"] as const) expect(renderToStaticMarkup(<Card tone={tone} size="lg" />), tone).toMatch(/\brounded-panel p-6|p-6 rounded-panel\b/);
  });

  it("keeps its element's meaning: a list, a section with its heading", () => {
    expect(renderToStaticMarkup(<Card as="ul" size="none" aria-label="Orte" />)).toMatch(/^<ul class="[^"]*" aria-label="Orte"><\/ul>$/);
    expect(renderToStaticMarkup(<Card as="section" aria-labelledby="x" className="lg:p-6" />)).toMatch(/^<section class="[^"]*\bp-5 lg:p-6" aria-labelledby="x">/);
  });

  it("can be one link, with the card's look (no control inside a card)", () => {
    const html = renderToStaticMarkup(
      <Card asChild interactive>
        <a href="/buchen/beratung">Beratung</a>
      </Card>,
    );
    expect(html).toMatch(/^<a href="\/buchen\/beratung" class="[^"]*hover:border-line-strong[^"]*">Beratung<\/a>$/);
  });
});

describe("RadioCard (promoted from the console's report decision)", () => {
  const card = (props: Partial<Parameters<typeof RadioCard>[0]> = {}) =>
    renderToStaticMarkup(<RadioCard name="d" value="hide" checked={false} onChange={() => undefined} label="Inhalt ausblenden" hint="Ein Block verschwindet" {...props} />);

  it("is a native radio inside its label: a tap anywhere chooses, and it holds no other control", () => {
    const html = card();
    expect(html).toMatch(/^<label[^>]*><input type="radio"[^>]*name="d"[^>]*value="hide"/);
    expect(html.match(/<(?:button|a|select|textarea)\b/g)).toBeNull();
    expect(html.match(/<input/g)).toHaveLength(1);
  });

  it("chooses with a 2 px primary frame, the fill and the system's radio in the primary role (no browser blue)", () => {
    const chosen = card({ checked: true });
    expect(chosen).toContain("border-emphasis border-primary bg-selected font-semibold");
    // The radio's dot is drawn in a token (it resolves to the console's palette in the dashboard), never the UA's blue.
    expect(chosen).toContain("mt-1 size-icon-sm shrink-0 accent-primary focus-visible:focus-ring");
    expect(card()).toContain("accent-primary");
    expect(card()).not.toContain("border-emphasis");
    expect(card()).toContain("border-line hover:bg-hover");
    expect(card({ disabled: true })).toContain("cursor-not-allowed opacity-secondary");
  });

  it('in tone="creator": a check glyph and a 2 px edge in creator-accent-edge on the accent, never colour alone', () => {
    const chosen = card({ tone: "creator", checked: true });
    expect(chosen).toContain("border-emphasis");
    expect(chosen).toContain("border-creator-accent-edge bg-creator-accent font-semibold text-creator-accent-fg");
    expect(chosen).toMatch(/<svg[^>]*class="lucide lucide-check[^"]*mt-0.5 shrink-0"/);
    expect(chosen).toContain('class="sr-only"');
    expect(chosen).toContain("has-focus-visible:focus-ring");
    const rest = card({ tone: "creator" });
    expect(rest).toContain("border-creator-line-strong");
    expect(rest).toMatch(/class="lucide lucide-check[^"]*invisible"/);
  });

  it("says why it cannot be chosen, in words, quiet in a creator's muted text", () => {
    const html = card({ tone: "creator", unavailableLabel: "ausgebucht" });
    expect(html).toContain("ausgebucht");
    expect(html).toContain("text-creator-fg-muted");
    expect(html).toMatch(/<input[^>]*disabled=""/);
    expect(card({ unavailableLabel: "ausgebucht" })).toContain("ausgebucht");
  });
});

describe("What D2.3 added to the pieces", () => {
  const strip = (props: Partial<Parameters<typeof Tabs<"a" | "b">>[0]> = {}) =>
    renderToStaticMarkup(
      <Tabs label="Meldungen" value="a" onValueChange={() => undefined} tabs={[{ value: "a", label: "Offen", count: 1200 }, { value: "b", label: "Entschieden" }]} {...props}>
        {(value) => value}
      </Tabs>,
    );

  it("Tabs: a count after the label, and a strip that scrolls inside itself instead of sharing the width out", () => {
    expect(strip()).toMatch(/Offen<span class="[^"]*tabular-nums[^"]*">1200<\/span>/);
    expect(strip({ formatCount: (value) => new Intl.NumberFormat("de").format(value) })).toContain(">1.200</span>");
    expect(strip()).toContain("flex-1");
    // Shared out, a tab still keeps room for its words, and the strip scrolls once they are too wide together.
    expect(strip()).toContain("min-w-fit");
    expect(strip()).not.toContain("min-w-0 flex-1");
    expect(strip()).toContain("overflow-x-auto");
    const scrolls = strip({ scroll: true });
    expect(scrolls).toContain("overflow-x-auto");
    expect(scrolls).toContain("shrink-0");
    expect(scrolls).not.toContain("flex-1");
  });

  it("EmptyState: a screen's first step is a size up, in the chosen tile", () => {
    const html = renderToStaticMarkup(<EmptyState size="lg" framed icon={CalendarClock} title="Leer" description="Fang an." headingLevel={2} />);
    // The measure counts in the sentence's own letters, not in the box's larger ones: the lines break where they did.
    expect(html).toMatch(/class="text-small justify-self-center max-w-prose[^"]*">Fang an\./);
    expect(html).toContain("size-control-xl bg-selected text-selected-fg");
    expect(html).toMatch(/<h2 class="text-title text-fg">Leer<\/h2>/);
  });

  it("Select and TextField keep 16 px text on every screen in the size of a form (auto): no zoom on a phone, no jump on a laptop", () => {
    const html = renderToStaticMarkup(<Select size="auto" label="Land" value="a" onValueChange={() => undefined} options={[{ value: "a", label: "A" }]} />);
    expect(html).not.toContain("pointer-fine:text-small");
  });
});

describe("Banner and EmptyState", () => {
  it("a banner says its status with a glyph and a title, and is announced politely unless asked", () => {
    const html = renderToStaticMarkup(
      <Banner status="warning" title="Diese Woche ist nichts mehr frei">
        Der nächste freie Tag ist Montag.
      </Banner>,
    );
    expect(html).toMatch(/^<div role="status" data-status="warning"/);
    expect(html).toContain("<svg");
    expect(html).toContain("bg-warning-subtle");
    expect(renderToStaticMarkup(<Banner status="danger" title="x" announce="assertive" />)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Banner title="x" announce="off" />)).not.toContain("role=");
  });

  it("a creator banner shows its status by glyph and words only, in the creator roles", () => {
    const html = renderToStaticMarkup(<Banner tone="creator" status="danger" title="Nicht gesendet" />);
    expect(html).toContain("bg-creator-surface");
    expect(html).toContain("border-creator-line-strong");
    expect(html).not.toContain("danger-");
    expect(html).toContain("lucide-circle-alert");
  });

  it("an empty state is calm: a glyph, a title at the asked level, one action", () => {
    const html = renderToStaticMarkup(<EmptyState icon={CalendarClock} title="Noch keine Buchungen" description="Teile deinen Link." headingLevel={2} action={<Button>Link teilen</Button>} framed />);
    expect(html).toMatch(/<h2 class="[^"]*">Noch keine Buchungen<\/h2>/);
    expect(html).toContain("border-dashed");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(renderToStaticMarkup(<EmptyState title="Leer" />)).toMatch(/<p class="[^"]*">Leer<\/p>/);
    const creator = renderToStaticMarkup(<EmptyState tone="creator" icon={CalendarClock} title="Leer" framed />);
    expect(creator).toContain("text-creator-fg");
    expect(creator).toContain("border-creator-line-strong");
  });
});

describe("Button, IconButton and Skeleton", () => {
  it("a secondary button and icon button fill on hover (D2.2)", () => {
    expect(renderToStaticMarkup(<Button>Kopieren</Button>)).toContain("hover:bg-hover hover:border-line-input");
    expect(
      renderToStaticMarkup(
        <TooltipProvider>
          <IconButton variant="secondary" icon={CalendarClock} label="Kalender" />
        </TooltipProvider>,
      ),
    ).toContain("hover:border-line-input hover:bg-hover");
  });

  it("a framed icon button keeps a 44 px hit area on touch (its extension starts inside the 1 px frame)", () => {
    const html = (variant: "secondary" | "ghost") =>
      renderToStaticMarkup(
        <TooltipProvider>
          <IconButton variant={variant} icon={CalendarClock} label="Kalender" />
        </TooltipProvider>,
      );
    expect(html("secondary")).toContain("pointer-coarse:before:-inset-1");
    expect(html("secondary")).not.toContain("pointer-coarse:before:-inset-0.5");
    expect(html("ghost")).toContain("pointer-coarse:before:-inset-0.5");
  });

  it('a creator button takes only creator roles, the creator radius and an overlay on hover', () => {
    for (const variant of ["primary", "secondary", "tinted", "ghost"] as const) {
      const html = renderToStaticMarkup(
        <Button tone="creator" variant={variant}>
          Abonnieren
        </Button>,
      );
      expect(html, variant).toContain("rounded-creator-button");
      expect(html, variant).toContain("hover:after:opacity-hover");
      expect(html, variant).not.toMatch(/\b(?:bg|text|border)-(?:primary|tinted|surface|fg|line|hover|pressed)\b/);
      expect(html, variant).not.toMatch(/\brounded-(?:md|sm)\b/);
    }
    expect(renderToStaticMarkup(<Button tone="creator" variant="primary">Abonnieren</Button>)).toContain("bg-creator-accent text-creator-accent-fg");
  });

  it("a creator skeleton is a step of the creator's surface and stands still", () => {
    const html = renderToStaticMarkup(<Skeleton tone="creator" className="h-4" />);
    expect(html).toContain("bg-creator-surface-2");
    expect(html).not.toContain("animate-");
    expect(renderToStaticMarkup(<Skeleton />)).toContain("motion-safe:animate-pulse");
  });
});

describe("floating surfaces stand apart by a stronger frame (D2.2)", () => {
  it("menus, the command palette, the confirmation dialog and tooltips are framed in line-strong", () => {
    for (const file of ["menu.tsx", "command-palette.tsx", "dialog.tsx", "tooltip.tsx"]) expect(read(file), file).toMatch(/border border-line-strong/);
  });

  it("every kit file still exists where the index exports it", () => {
    const exported = [...read("index.ts").matchAll(/from "\.\/([^"]+)"/g)].map(([, file]) => file ?? "");
    const present = new Set(readdirSync(SRC, { recursive: true, encoding: "utf8" }).map((file) => file.replace(/\.tsx?$/, "")));
    for (const file of exported) expect(present.has(file), file).toBe(true);
  });
});
