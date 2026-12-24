import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EmailText } from "./email-text";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = renderToStaticMarkup;
const screens = (readdirSync(HERE, { recursive: true }) as string[]).filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"));
const source = (file: string) => readFileSync(path.join(HERE, file), "utf8");

describe("an e-mail address on a team screen", () => {
  it("may break after @ and after a full stop, and nowhere else", () => {
    expect(html(<EmailText>mila.kovac@example.com</EmailText>)).toBe("mila.<wbr/>kovac@<wbr/>example.<wbr/>com");
    expect(html(<EmailText>a+b-c_d@sub.example.com</EmailText>)).toBe("a+b-c_d@<wbr/>sub.<wbr/>example.<wbr/>com");
  });

  it("keeps its letters: what is copied, searched and read out is the address", () => {
    for (const address of ["mila.kovac@example.com", "..odd..@x.y.", "m…@example.com"]) {
      expect(html(<EmailText>{address}</EmailText>).replaceAll("<wbr/>", "")).toBe(address);
    }
  });

  it("finds the address in a sentence and leaves the rest of it alone", () => {
    expect(html(<EmailText>Mit lena@example.com gibt es noch kein Konto. Frag nach.</EmailText>)).toBe("Mit lena@<wbr/>example.<wbr/>com gibt es noch kein Konto. Frag nach.");
    expect(html(<EmailText>{["Lena hat ", <b key="b">mila.kovac</b>, " entfernt."]}</EmailText>)).toBe("Lena hat <b>mila.kovac</b> entfernt.");
  });

  it("no name, page address or number is an address", () => {
    for (const text of ["Lena Brandt", "@mila.kovac", "linkyo.example/mila", "2.480 €", ""]) expect(html(<EmailText>{text}</EmailText>)).toBe(text);
  });
});

/** The words that hold an address where the team area prints one. */
const HOLDS_ONE = /^(?:[\w.]*\.)?(?:email|accountEmail|reporterEmail)$|^(?:item\.kind === "withdrawal" \? item\.email : item\.accountEmail|event\.actor|order\.assignee\.label|invite|subject)$/;

describe("every team screen prints an address through EmailText", () => {
  it("no element prints one itself", () => {
    const bare: string[] = [];
    let through = 0;
    for (const file of screens) {
      for (const [, before = "", value = ""] of source(file).matchAll(/(<\w+(?:[^<>]|=>)*>)\s*\{([^{}]+)\}\s*</g)) {
        if (!HOLDS_ONE.test(value.trim())) continue;
        if (before.startsWith("<EmailText")) through++;
        else bare.push(`${file}: {${value.trim()}}`);
      }
    }
    expect(bare).toEqual([]);
    expect(through).toBeGreaterThanOrEqual(12);
  });

  it("a sentence with one in it goes through it whole", () => {
    const sentences = screens.flatMap((file) =>
      source(file)
        .split("\n")
        .filter((line) => /\bt\w*(?:\.rich)?\([^)]*\{ (?:email|who)\b|\{describe\(event\)\}/.test(line) && !/toast\(|label=\{/.test(line))
        .map((line) => ({ file, line: line.trim() })),
    );
    expect(sentences.filter(({ line }) => !line.includes("<EmailText>"))).toEqual([]);
    expect(sentences).toHaveLength(6);
  });
});
