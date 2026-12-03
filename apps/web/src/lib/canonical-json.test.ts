import { describe, expect, it } from "vitest";

import { canonical } from "./canonical-json";

describe("canonical JSON", () => {
  it("spells an object the same whatever its key order (Postgres hands jsonb back in its own order)", () => {
    expect(canonical({ b: 1, a: { d: [1, 2], c: "x" } })).toBe(canonical({ a: { c: "x", d: [1, 2] }, b: 1 }));
    expect(canonical({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it("keeps the order of arrays", () => {
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
    expect(canonical([{ b: 1, a: 2 }])).toBe('[{"a":2,"b":1}]');
  });

  it("drops undefined properties, as JSON does, and writes undefined elsewhere as null", () => {
    expect(canonical({ a: 1, b: undefined })).toBe(canonical({ a: 1 }));
    expect(canonical([undefined])).toBe("[null]");
    expect(canonical(undefined)).toBe("null");
  });

  it("keeps null, numbers, booleans and strings as JSON spells them", () => {
    expect(canonical({ a: null })).toBe('{"a":null}');
    expect(canonical(1.5)).toBe("1.5");
    expect(canonical(false)).toBe("false");
    expect(canonical('he said "hi"')).toBe('"he said \\"hi\\""');
  });

  it("keeps Arabic text and right-to-left marks as they are", () => {
    expect(canonical({ title: "مرحبًا بكم", note: "⁨Linkyo⁩" })).toBe('{"note":"⁨Linkyo⁩","title":"مرحبًا بكم"}');
    expect(canonical({ title: "مرحبا" })).not.toBe(canonical({ title: "مرحبًا" }));
  });
});
