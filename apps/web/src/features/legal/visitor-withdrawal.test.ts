import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { earlyEndHint, EXCEPTION_LAW, NOTICE_VERSION, oneLine, withdrawalForm, withdrawalNotice, type Trader } from "./visitor-withdrawal";

const TRADER: Trader = { name: "Lea Sommer", address: "Musterstraße 1\n10115 Berlin", phone: "030 1234567", email: "hallo@example.org" };
const URL = "https://linkyo.app/de/termin?widerruf=lea";
const CREATE = "create or replace function public.booking_create(";
const MIGRATIONS = path.join(import.meta.dirname, "../../../../../supabase/migrations");

describe("the law's texts for the visitor of a paid appointment", () => {
  it("names the version that the database writes into every agreement", () => {
    const newest = readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(path.join(MIGRATIONS, name), "utf8"))
      .findLast((sql) => sql.includes(CREATE));
    const body = newest?.slice(newest.indexOf(CREATE)) ?? "";
    expect(/case when chosen ->> 'withdrawal' = 'standard' then '(\d{4}-\d{2}-\d{2})' end/.exec(body)?.[1]).toBe(NOTICE_VERSION);
  });

  it("fills in the creator's contact data and the address of the function, and nothing else", () => {
    const notice = withdrawalNotice(TRADER, URL).map((line) => line.text);
    expect(notice.join("\n")).toContain("müssen Sie uns (Lea Sommer, Musterstraße 1, 10115 Berlin, Telefon: 030 1234567, E-Mail: hallo@example.org) mittels");
    expect(notice.join("\n")).toContain(`auch online unter ${URL} ausüben`);
    const other = withdrawalNotice({ name: "A", address: "B", phone: "C", email: "D" }, "E").map((line) => line.text);
    expect(notice.filter((text, index) => text !== other[index])).toHaveLength(1);
    expect(withdrawalForm(TRADER).map((line) => line.text)).toContain("An Lea Sommer, Musterstraße 1, 10115 Berlin, hallo@example.org:");
    expect(earlyEndHint(TRADER.name)).toContain("wenn Lea Sommer die Dienstleistung vollständig erbracht hat");
    for (const text of [...notice, ...withdrawalForm(TRADER).map((line) => line.text), ...Object.values(EXCEPTION_LAW)]) expect(text).not.toMatch(/undefined|[[\]{}]| {2}/);
  });

  it("puts an address of several lines on one", () => {
    expect(oneLine("Musterstraße 1 \n\n 10115 Berlin\n")).toBe("Musterstraße 1, 10115 Berlin");
    expect(oneLine("Musterstraße 1, 10115 Berlin")).toBe("Musterstraße 1, 10115 Berlin");
  });
});
