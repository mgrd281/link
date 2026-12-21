import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Stats } from "./hero";

// The hero's figures: each value over its label, in columns of one row. A label that wraps to two lines must not lift
// its value above the others: every column packs from the top, so the values share one line.

describe("the hero's figures", () => {
  it("keep their values on one line when a label wraps", () => {
    const markup = renderToStaticMarkup(
      createElement(Stats, {
        stats: [
          { value: "ab 39 €", label: "pro Massage" },
          { value: "20 km", label: "Hausbesuch-Radius" },
          { value: "6", label: "Sprachen" },
        ],
      }),
    );
    const columns = [...markup.matchAll(/<div class="([^"]*)"><dt/g)].map((match) => match[1] ?? "");
    expect(columns).toHaveLength(3);
    // The value is drawn first (column-reverse), so the column's end is its top.
    for (const column of columns) expect(column.split(" ")).toEqual(expect.arrayContaining(["flex-col-reverse", "justify-end"]));
  });
});
