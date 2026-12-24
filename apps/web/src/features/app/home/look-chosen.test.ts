import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { lookChosen, lookChosenKey, rememberLookChosen } from "./look-chosen";

/** The mark of "this account chose a look", kept on this device; who sets it, read from the sources. */

function browser(storage: Partial<Storage>) {
  vi.stubGlobal("window", { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
}

const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, "..", file), "utf8");

describe("the mark of a chosen look", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("belongs to one account", () => {
    const kept = new Map<string, string>();
    browser({ getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) });
    expect(lookChosen("one")).toBe(false);
    rememberLookChosen("one");
    expect([...kept.keys()]).toEqual([lookChosenKey("one")]);
    expect(lookChosen("one")).toBe(true);
    expect(lookChosen("two")).toBe(false);
  });

  it("does without storage: nothing breaks, and nothing counts as chosen", () => {
    const refuse = () => {
      throw new Error("SecurityError");
    };
    browser({ getItem: refuse, setItem: refuse });
    expect(() => {
      rememberLookChosen("one");
    }).not.toThrow();
    expect(lookChosen("one")).toBe(false);
  });
});

describe("who sets it", () => {
  it("Design does for every template, colour and typeface, also the one that is on already", () => {
    const design = source("design-screen.tsx");
    // A radio that is on fires no change when it is picked again: the tap and the key themselves count (radio-tap.ts).
    expect(design).toMatch(/<TemplatePicker [^>]*onTap=\{chosen\}/);
    const radios = [design, readFileSync(path.resolve(import.meta.dirname, "../../directions/poster/template-picker.tsx"), "utf8")].flatMap((text) => text.match(/<input type="radio".*\/>/g) ?? []);
    expect(radios).toHaveLength(3);
    for (const input of radios) expect(input).toContain("{...radioTap(onTap)}");
    // Only the dashboard: the team's creator view changes a page for somebody else.
    expect(design).toMatch(/if \(inShell\) rememberLookChosen\(account\.id\)/);
  });

  it("the welcome flow does for a tap on a look and when its look step is passed, not when it is skipped untouched", () => {
    const welcome = source("welcome-screen.tsx");
    expect(welcome).toMatch(/if \(step === "look"\) rememberLookChosen\(account\.id\)/);
    // Tapped and then skipped: the look is kept, so it was chosen.
    expect(welcome).toMatch(/<TemplatePicker[^/]*onTap=\{\(\) => rememberLookChosen\(account\.id\)\}/);
    expect(welcome.match(/rememberLookChosen\(/g)).toHaveLength(2);
  });
});
