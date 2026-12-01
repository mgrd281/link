import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ltrIslands, ltrRuns } from "./ltr-islands";

const markup = (text: string | undefined): string => renderToStaticMarkup(createElement("p", { dir: "auto" }, ltrIslands(text)));

/** Marks that steer direction without showing: the data must never need them (audit item 63). */
const INVISIBLE = /[‎‏‪-‮⁦-⁩]/u;

describe("ltrIslands (audit item 63)", () => {
  it("isolates the handle in an Arabic line, so its @ stays in front", () => {
    expect(ltrRuns("678 ألف متابع · @buchan")).toEqual([
      { text: "678 ألف متابع · ", ltr: false },
      { text: "@buchan", ltr: true },
    ]);
    expect(markup("678 ألف متابع · @buchan")).toBe('<p dir="auto">678 ألف متابع · <bdi dir="ltr">@buchan</bdi></p>');
  });

  it("isolates an e-mail address whole, without the full stop that ends the sentence", () => {
    expect(ltrRuns("راسلنا على info@buchan-official.com.")).toEqual([
      { text: "راسلنا على ", ltr: false },
      { text: "info@buchan-official.com", ltr: true },
      { text: ".", ltr: false },
    ]);
    // The "@" inside an address is no handle of its own.
    expect(ltrRuns("info@buchan-official.com").filter((run) => run.ltr)).toEqual([{ text: "info@buchan-official.com", ltr: true }]);
  });

  it("finds handles at the start, after signs and with dots and underscores inside, never inside a word", () => {
    expect(ltrRuns("@elijah_buchan و(@buchan.official)، تابعونا").filter((run) => run.ltr).map((run) => run.text)).toEqual(["@elijah_buchan", "@buchan.official"]);
    expect(ltrRuns("Tickets @ 20 €, name@ und a@b").every((run) => !run.ltr)).toBe(true);
    expect(ltrRuns("Folgt @buchan.").map((run) => run.text)).toEqual(["Folgt ", "@buchan", "."]);
  });

  it("leaves text without either exactly as it was, markup included", () => {
    for (const text of ["Founder of BUCHAN · Ghent", "مؤسس BUCHAN · غنت", "", undefined]) expect(ltrIslands(text)).toBe(text);
    expect(markup("مؤسس BUCHAN · غنت")).toBe('<p dir="auto">مؤسس BUCHAN · غنت</p>');
  });

  it("keeps the words as typed: no invisible direction marks are added", () => {
    const html = markup("للتعاون: info@buchan-official.com أو @buchan");
    expect(html).not.toMatch(INVISIBLE);
    expect(html).toBe('<p dir="auto">للتعاون: <bdi dir="ltr">info@buchan-official.com</bdi> أو <bdi dir="ltr">@buchan</bdi></p>');
  });
});
