import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import de from "@/messages/de.json";

import { axis, RankedBars } from "./charts";

/* The scale beside a chart's columns: every line with a number of its own, and none that nobody can have. */
const whole = String;
const euros = (cents: number) => `${String(Math.round(cents / 100))} €`;
const labels = (values: number[], format: (value: number) => string) => axis(values.map((value) => ({ value })), format).ticks.map(({ label }) => label);

describe("the axis", () => {
  it("has one 0 while there is no money, not three", () => {
    expect(labels([0, 0, 0], euros)).toEqual(["0 €"]);
    expect(labels([], euros)).toEqual(["0 €"]);
  });

  it("counts people whole", () => {
    expect(labels([0, 1], whole)).toEqual(["0", "1"]);
    for (const most of [1, 2, 3, 4, 5, 7, 9, 13, 26, 120, 999]) for (const label of labels([most], whole)) expect(label, String(most)).toMatch(/^\d+$/);
  });

  it("ends above the highest column, with a round number and its half", () => {
    expect(labels([7], whole)).toEqual(["0", "4", "8"]);
    expect(labels([10_00, 49_00], euros)).toEqual(["0 €", "25 €", "50 €"]);
    for (const most of [1, 3, 9, 11, 99, 101, 7_301]) expect(axis([{ value: most }], whole).top, String(most)).toBeGreaterThanOrEqual(most);
  });
});

it("bars of nothing say so, instead of an empty panel", () => {
  const drawn = (items: { key: string; label: string; value: number }[]) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
        <RankedBars label="Länder" items={items} format={whole} />
      </NextIntlClientProvider>,
    );
  expect(drawn([])).toContain(de.admin.charts.none);
  expect(drawn([{ key: "DE", label: "Deutschland", value: 3 }])).not.toContain(de.admin.charts.none);
});
