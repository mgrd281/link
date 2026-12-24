import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { bdi, ltr } from "./bidi";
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

  it("keeps its letters: what is copied and searched is the address", () => {
    for (const address of ["mila.kovac@example.com", "..odd..@x.y.", "m…@example.com"]) {
      expect(html(<EmailText>{address}</EmailText>).replaceAll("<wbr/>", "")).toBe(address);
    }
  });

  it("finds the address in a sentence and leaves the rest of it alone", () => {
    expect(html(<EmailText>Mit lena@example.com gibt es noch kein Konto. Frag nach.</EmailText>)).toBe("Mit lena@<wbr/>example.<wbr/>com gibt es noch kein Konto. Frag nach.");
    expect(html(<EmailText>{["Lena hat ", <b key="b">mila.kovac</b>, " entfernt."]}</EmailText>)).toBe("Lena hat <b>mila.kovac</b> entfernt.");
  });

  it("finds it between the isolates of an Arabic sentence too", () => {
    expect(html(<EmailText>{["أضاف ", <bdi key="a">lena@example.com</bdi>, " دعوة"]}</EmailText>)).toBe("أضاف <bdi>lena@<wbr/>example.<wbr/>com</bdi> دعوة");
    // As t.rich hands it over: the isolated run is a list of its own.
    expect(html(<EmailText>{["حسابك ", bdi(["mila.kovac@example.com"]), " هنا"]}</EmailText>)).toBe("حسابك <bdi>mila.<wbr/>kovac@<wbr/>example.<wbr/>com</bdi> هنا");
    expect(html(<EmailText>{[ltr(["2001:db8::7"]), " محظور"]}</EmailText>)).toBe('<bdi dir="ltr">2001:db8::7</bdi> محظور');
  });

  it("no name, page address or number is an address", () => {
    for (const text of ["Lena Brandt", "@mila.kovac", "linkyo.example/mila", "2.480 €", ""]) expect(html(<EmailText>{text}</EmailText>)).toBe(text);
  });
});

/** The words that hold an address where the team area prints one. */
const HOLDS_ONE = /^(?:[\w.]*\.)?(?:email|accountEmail|reporterEmail)$|^(?:item\.kind === "withdrawal" \? item\.email : item\.accountEmail|event\.actor|order\.assignee\.label|invite|subject)$/;

/** The widths from which an element keeps its text on one line with an ellipsis: "" (always), "xl:". */
const truncatesFrom = (tag: string): string[] => [...tag.matchAll(/(?<=[\s"])((?:[\w-]+:)*)truncate(?=[\s"])/g)].map(([, from = ""]) => from);

describe("every team screen prints an address through EmailText", () => {
  it("no element prints one itself, unless it keeps it on one line at every width", () => {
    const bare: string[] = [];
    let through = 0;
    for (const file of screens) {
      for (const [, before = "", value = ""] of source(file).matchAll(/(<\w+(?:[^<>]|=>)*>)\s*\{([^{}]+)\}\s*</g)) {
        if (!HOLDS_ONE.test(value.trim())) continue;
        if (before.startsWith("<EmailText")) through++;
        else if (truncatesFrom(before).includes("")) continue;
        else bare.push(`${file}: {${value.trim()}}`);
      }
    }
    expect(bare).toEqual([]);
    expect(through).toBeGreaterThanOrEqual(9);
  });

  // A browser takes a `<wbr>` also where the text may not wrap: with the break points left in, the address stood on two
  // lines instead of ending in an ellipsis, and its column in the customers list was only as wide as its longest part.
  it("an address that is kept on one line has no break points there", () => {
    const boxes = screens.flatMap((file) => [...source(file).matchAll(/(<\w+(?:[^<>]|=>)*>)\s*<EmailText>/g)].flatMap(([, box = ""]) => truncatesFrom(box).map((from) => ({ file, from, box }))));
    expect(boxes.filter(({ from, box }) => from === "" || !box.includes(`${from}[&_wbr]:hidden`))).toEqual([]);
    expect(boxes.map(({ file, from }) => `${from}${file}`)).toEqual(["xl:customers-list-screen.tsx"]);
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
