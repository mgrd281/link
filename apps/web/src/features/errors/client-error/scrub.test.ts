import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { framesOf, scrubText } from "./scrub";

/** What browsers, React, Next, Postgres and our own code say when something fails, and what may leave the browser of it. */
const VECTORS: readonly (readonly [said: string, kept: string])[] = [
  ["Cannot read properties of undefined (reading 'map')", "Cannot read properties of undefined (reading map)"],
  ["Cannot read properties of undefined (reading 'mila')", "Cannot read properties of undefined (reading <text>)"],
  ["undefined is not an object (evaluating 'a.profile.displayName')", "undefined is not an object (evaluating <text>)"],
  ["Unexpected token 'H', \"Hallo Mila\"... is not valid JSON", "Unexpected token <text> is not valid JSON"],
  ["Unexpected token 'x', \"[\"Mila Sommer\", x]\" is not valid JSON", "Unexpected token <text> is not valid JSON"],
  ["Unexpected token ''', \"'Mila Sommer'\" is not valid JSON", "Unexpected token <text> is not valid JSON"],
  ["Cannot use 'in' operator to search for 'x' in Mila Sommer wohnt in Berlin", "Cannot use <text> operator to search for <text>"],
  ["Iterator value Mila Sommer is not an entry object", "Iterator value <text>"],
  ["Invalid time zone specified: Mila Sommer", "Invalid time zone specified: <text>"],
  ["Invalid currency code : Mila Sommer", "Invalid currency code : <text>"],
  ["Cannot create property 'a' on string 'I'm Mila Sommer'", "Cannot create property <text>"],
  ["Cannot define property Mila Sommer, object is not extensible", "Cannot define property <text>"],
  ["Class extends value Mila Sommer is not a constructor or null", "Class extends value <text>"],
  ["Promise resolver Mila Sommer is not a function", "Promise resolver <text>"],
  ["Object prototype may only be an Object or null: Mila Sommer", "Object prototype may only be an Object or null: <text>"],
  ["Cannot read properties of undefined (reading 'Seamus O'Brien')", "Cannot read properties of undefined (reading <text>)"],
  ["Cannot read properties of undefined (reading 'I'm Mila's friend Anna')", "Cannot read properties of undefined (reading <text>)"],
  ["can't access property \"map\", e is undefined", "can't access property <text>, e is undefined"],
  ["can't access property \"Mila's Freundin Anna\", e is undefined", "can<text>"],
  ["null value in column \"handle\" of relation \"profiles\" violates not-null constraint", "null value in column <text> of relation <text> violates not-null constraint"],
  ["Unexpected token 'H', \"Hallo Mila Sommer, wie", "Unexpected token <text>, <text>"],
  ["Failed to load https://linkyo.app/de/app/orders/3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f?email=mila@example.com#x now", "Failed to load <url> now"],
  ["Failed to load linkyo.app/mila?src=qr now", "Failed to load <url> now"],
  ["mila.sommer+x@example.co.uk is gone", "<email> is gone"],
  ["mila%40example.com is gone", "<text> is gone"],
  ["call +49 (0) 151 – 234 567 89 now", "call <number> now"],
  ["رقم ٠٥٠١٢٣٤٥٦٧ now", "<text> <number> now"],
  ["token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln bad", "token <token> bad"],
  ["row 3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f missing", "row <token> missing"],
  ["artist K8vZ9Tf0001 missing", "artist <id> missing"],
  ["user @mila.sommer missing", "user <name> missing"],
  ["saveFailed for Café Mündüng today", "saveFailed for <text> today"],
  ["order 20261223 and 12345 but 418", "order <number> and <number> but 418"],
  ["/de/mila/termin?day=2026-12-24 failed", "<path> failed"],
  ["GET (/api/bookings/mira) failed", "GET (<path>) failed"],
  ["Can't find variable: foo", "Can't find variable: foo"],
  ["Failed to load chunk /_next/static/chunks/0a1b2c3d4e5f6071.js from module 12345", "Failed to load chunk <path> from module <number>"],
  ["name=mila&email=x", "<query>"],
  ["Intl.ListFormat broke for mila@example.com, @mila-sommer, +49 151 23456789, https://linkyo.app/mila?token=abc123 and \"Mila Sommer\"", "Intl.ListFormat broke for <email>, <name> <number>, <url> and <text>"],
  ["bookings: failed (Failing row contains (3f2a9c1e, Anna Sommer, anna@example.com, 2026-12-24).)", "bookings: failed (<text>"],
  ["bookings: failed (Key (username)=(mila) already exists.)", "bookings: failed (<text>"],
  ["bookings: conflict", "bookings: conflict"],
  ["bookings: limit (calendar_adds)", "bookings: limit (calendar_adds)"],
  ["Request to www.mila-sommer.de failed", "Request to <url> failed"],
  ["Request to mila-sommer.de failed", "Request to <url> failed"],
  ["Request to Mila-Sommer.photography failed", "Request to <url> failed"],
  ["Request to www.mila-sommer.wedding failed", "Request to <url> failed"],
  ["Request to müller.de failed", "Request to <text> failed"],
  ["refused 91.12.3.4 now", "refused <ip> now"],
  ["refused 91.12.3.4:8080 now", "refused <ip> now"],
  ["refused 2a02:8109:9a40::1 now", "refused <ip> now"],
  ["refused ::1 now", "refused <ip> now"],
  ["URL constructor: mila-sommer.de is not a valid URL.", "<text> is not a valid URL."],
  ["URL constructor: Mila Sommer is not a valid URL.", "<text> is not a valid URL."],
  ["Mila Sommer is not a valid URL.", "<text> is not a valid URL."],
  ["Failed to execute 'querySelector' on 'Document': '#mila sommer' is not a valid selector.", "<text> is not a valid selector."],
  ["Invalid regular expression: /Mila Sommer(/: Unterminated group", "Invalid regular expression: <text>"],
  ["Cannot convert Mila Sommer to a BigInt", "Cannot convert <text> to a BigInt"],
  ["Failed to execute 'fetch' on 'Window': Failed to parse URL from http://mila sommer", "Failed to execute <text> on <text>: Failed to parse URL from <text>"],
  ["Cannot convert undefined or null to object", "Cannot convert undefined or null to object"],
  ["Cannot read properties of undefined (reading 'at')", "Cannot read properties of undefined (reading at)"],
  ["e.map is not a function", "e.map is not a function"],
  ["e.at is not a function", "e.at is not a function"],
  ["t.items.at is not a function", "t.items.at is not a function"],
  ["e.info is not iterable", "e.info is not iterable"],
  ["Intl.ListFormat is not a constructor", "Intl.ListFormat is not a constructor"],
  ["window.app is not defined", "window.app is not defined"],
  ["Element.animate: something odd", "Element.animate: something odd"],
  ["at 12:34:56 it broke", "at <ip> it broke"],
  ["Minified React error #418; visit https://react.dev/errors/418?args[]=HTML for the full message", "Minified React error #418; visit <url> for the full message"],
  ["Failed to load chunk /_next/static/chunks/x.js from module 1", "Failed to load chunk <path> from module 1"],
  ["Loading chunk 123 failed. (error: https://linkyo.app/_next/static/chunks/x.js)", "Loading chunk 123 failed. (error: <url>"],
  ["upload to media failed: new row violates row-level security policy", "upload to media failed: new row violates row-level security policy"],
  ["Unable to preload CSS for /_next/static/chunks/x.css", "Unable to preload CSS for <path>"],
  ["NetworkError when attempting to fetch resource.", "NetworkError when attempting to fetch resource."],
  ["The quota has been exceeded.", "The quota has been exceeded."],
  ["Cannot destructure property 'name' of 'e.data' as it is undefined.", "Cannot destructure property <text> of <text> as it is undefined."],
];

describe("scrubText", () => {
  it.each(VECTORS)("%s", (said, kept) => {
    expect(scrubText(said)).toBe(kept);
  });

  it("keeps nothing of an address that crosses the 500 characters it reads", () => {
    const before = `"${"x".repeat(400)}" ${"word ".repeat(17)}`;
    const address = "mila.sommer@example.com";
    expect(before.length).toBeLessThan(500);
    expect(before.length + address.length).toBeGreaterThan(500);
    const kept = scrubText(`${before}${address} is gone`);
    expect(kept).toMatch(/^<text> word /);
    expect(kept).not.toMatch(/mila|sommer|example|@/);
  });

  it("answers one line of at most 200 characters", () => {
    expect(scrubText("saveFailed\n\tfor this\u0000page\u007f\r\n")).toBe("saveFailed for this page");
    expect(scrubText("word ".repeat(80))).toBe("word ".repeat(40).trim());
    expect(scrubText("a-b ".repeat(80)).length).toBeLessThanOrEqual(200);
  });

  it("keeps nothing of an empty text, and no key of ours", () => {
    for (const blank of ["", " ", " \n\t "]) expect(scrubText(blank)).toBe("");
    expect(scrubText(`key sb_secret_${"dummyDUMMY0123".repeat(3)} refused`)).toBe("key <token> refused");
  });

  it("is done after one pass, and the table takes every result", () => {
    const refused = tableRefusals();
    const random = seeded(20261224);
    const alphabet = Array.from("ab1 @?=/.:'\"%<>-_+()éش9,&#eyJ");
    for (let round = 0; round < 5000; round += 1) {
      const said = Array.from({ length: Math.floor(random() * 260) }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
      const once = scrubText(said);
      if (scrubText(once) !== once) expect(scrubText(once), said).toBe(once);
      const why = refused(once);
      if (why !== null) expect(why, `${said}\n→ ${once}`).toBeNull();
    }
  });

  it("reads a text of any length in no time", () => {
    for (const piece of ["a", "1 ", "a.", "a@", "/", "'", "(", ":", "é", "Key (", "a is not a valid ", "www."]) {
      const said = piece.repeat(Math.ceil(100_000 / piece.length));
      const start = performance.now();
      scrubText(said);
      expect(performance.now() - start, piece).toBeLessThan(50);
    }
  });
});

describe("framesOf", () => {
  it("keeps our own files only, without the address, at most five", () => {
    const stack = [
      "TypeError: Cannot read properties of undefined (reading 'mila')",
      "    at a (https://linkyo.app/_next/static/chunks/0a1b2c.js?dpl=dpl_9xYz:1:2345)",
      "    at https://linkyo.app/_next/static/chunks/zz~9.js:12:7",
      "    at b (chrome-extension://abcdefghijklmnop/content.js:3:14)",
      "foo@https://linkyo.app/_next/static/chunks/0a1b2c.js:1:99",
      "    at https://linkyo.app/de/app/orders/3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f:1:1",
    ].join("\n");
    expect(framesOf(stack)).toBe("0a1b2c.js:1:2345\nzz~9.js:12:7\n0a1b2c.js:1:99");
    expect(framesOf(Array.from({ length: 9 }, (_, at) => `at https://linkyo.app/_next/static/chunks/a.js:1:${String(at)}`).join("\n")).split("\n")).toHaveLength(5);
    expect(framesOf("")).toBe("");
    expect(framesOf("Error: Mila Sommer\n    at https://linkyo.app/mila:1:1")).toBe("");
  });

  it("reads a stack of any length in no time", () => {
    for (const piece of ["/_next/static/chunks/", "/_next/static/chunks/a.js?", "a.js:1:1 "]) {
      const start = performance.now();
      framesOf(piece.repeat(5000));
      expect(performance.now() - start, piece).toBeLessThan(50);
    }
  });
});

/** Why the table's own check on a message (the client_errors migration) refuses a text; null when it takes it. */
function tableRefusals(): (message: string) => string | null {
  const folder = path.resolve(import.meta.dirname, "../../../../../../supabase/migrations");
  const file = readdirSync(folder).find((name) => name.endsWith("_client_errors.sql")) ?? "";
  const sql = readFileSync(path.join(folder, file), "utf8");
  const check = /constraint client_errors_message check \(([\s\S]*?)\),\n/.exec(sql)?.[1] ?? "";
  // The three rules that are no expression, said here as the migration says them.
  for (const rule of ["char_length(message) <= 200", "octet_length(message) = char_length(message)", "position('://' in message) = 0"]) expect(check).toContain(rule);
  const never = [...check.matchAll(/message !~(\*?) '([^']*)'/g)].map(
    ([, anyCase, source = ""]) => new RegExp(source.replace("[[:cntrl:]]", "[\\x00-\\x1f\\x7f]"), anyCase ? "i" : ""),
  );
  expect(never).toHaveLength(5);
  return (message) => {
    if (message.length > 200) return "longer than 200";
    if (!/^\p{ASCII}*$/u.test(message)) return "not ASCII";
    if (message.includes("://")) return "an address";
    return never.find((expression) => expression.test(message))?.source ?? null;
  };
}

/** Numbers from 0 to 1 that are the same in every run (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
