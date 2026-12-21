import { describe, expect, it } from "vitest";

import { csvCell, csvText } from "./csv";

describe("csvCell (EG21)", () => {
  it("writes a cell that starts like a formula as text, with an apostrophe in front", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) expect(csvCell(`${start}HYPERLINK("x")`)).toBe(`"'${start}HYPERLINK(""x"")"`);
    expect(csvCell("=1+1")).toBe(`"'=1+1"`);
    expect(csvCell("a=b")).toBe(`"a=b"`);
  });

  it("quotes every cell and doubles inner quotes; numbers stay numbers, null is empty", () => {
    expect(csvCell("Mila Berg")).toBe(`"Mila Berg"`);
    expect(csvCell('say "hi"')).toBe(`"say ""hi"""`);
    expect(csvCell(12)).toBe(`"12"`);
    expect(csvCell(-3)).toBe(`"-3"`);
    expect(csvCell(null)).toBe(`""`);
    expect(csvCell(undefined)).toBe(`""`);
  });

  it("joins cells with commas and rows with CRLF unless asked for LF", () => {
    expect(csvText([["a", 1], ["=b", null]])).toBe(`"a","1"\r\n"'=b",""`);
    expect(csvText([["a"], ["b"]], "\n")).toBe(`"a"\n"b"`);
  });
});
