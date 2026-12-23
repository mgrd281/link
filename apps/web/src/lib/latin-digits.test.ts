import { describe, expect, it } from "vitest";

import { latinDigits } from "./latin-digits";

describe("latinDigits", () => {
  it("writes the digits of an Arabic and of a Persian keyboard as 0 to 9", () => {
    expect(latinDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(latinDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
  });

  it("leaves everything else as it is", () => {
    expect(latinDigits("0123456789")).toBe("0123456789");
    expect(latinDigits("الرمز ٤٢ / 7")).toBe("الرمز 42 / 7");
    expect(latinDigits("")).toBe("");
  });
});
