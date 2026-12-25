import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * An error nobody catches in the dashboard or the team area ends in a failure report (ADR 0128), and scrubbing cannot
 * see a person's word in a sentence of ours: "no page mila" has no quotes, no "@" and no digits. So every error whose
 * message is put together from values is listed here, by file and count, in what /app and /admin load. A new one fails
 * until somebody has looked at what the value can be: a code, a status or a name of ours is fine, a username, a title,
 * an address or a file's name is not. Put such a value into a field of the error instead (as `BookingsError.detail`).
 */
const ROOT = path.resolve(import.meta.dirname, "../../../../..");
const FEATURES = [
  ...["account", "admin", "ai", "analytics", "app", "app-mode", "bookings", "creator", "directions", "documents", "errors", "event-feeds"],
  ...["media-kit", "moderation", "previews", "publishing", "pwa", "referrals", "search", "share"],
];
const FOLDERS = [...FEATURES.map((name) => `apps/web/src/features/${name}`), "apps/web/src/lib", "packages/blocks/src", "packages/tokens/src", "packages/ui/src"];

/** File → how many, and what the values are. Read on 22 December 2026: none is a person's word. */
const KNOWN: Readonly<Record<string, readonly [count: number, values: string]>> = {
  "apps/web/src/features/account/supabase-store.ts": [2, "a sync code; the database's message"],
  "apps/web/src/features/admin/billing.ts": [2, "server: the database's message; Stripe's status"],
  "apps/web/src/features/admin/data.ts": [1, "an HTTP status"],
  "apps/web/src/features/admin/orders/orders-data.ts": [5, "the database's message; the route's code; a word of ours"],
  "apps/web/src/features/admin/system/read.ts": [1, "an HTTP status"],
  "apps/web/src/features/app-mode/store-bridge.ts": [2, "the store's own message; a reason of the app's bridge"],
  "apps/web/src/features/app/assistants/data.ts": [3, "the database's message"],
  "apps/web/src/features/app/bookings/calendars-group.tsx": [1, "a code of ours"],
  "apps/web/src/features/app/bookings/real-client.ts": [3, "codes; Postgres' DETAIL only in the field"],
  "apps/web/src/features/app/bookings/types.ts": [1, "a code and one word of ours (error-message.test.ts)"],
  "apps/web/src/features/app/fans/api.ts": [2, "an HTTP status"],
  "apps/web/src/features/app/media-upload.ts": [1, "a bucket's name; Storage's message"],
  "apps/web/src/features/app/proposals/proposal-screen.tsx": [1, "the route's code"],
  "apps/web/src/features/bookings/build-guard.ts": [5, "the build only: names of variables and sizes"],
  "apps/web/src/features/bookings/slots.ts": [1, "days"],
  "apps/web/src/features/bookings/visitor/island/date-times.tsx": [1, "an HTTP status"],
  "apps/web/src/features/creator/jpeg-luma.ts": [1, "a table's number"],
  "apps/web/src/features/creator/public-page.ts": [1, "the database's message"],
  "apps/web/src/features/documents/font/ttf.ts": [1, "a font table's name"],
  "apps/web/src/features/documents/pdf/inspect.ts": [1, "a number"],
  "apps/web/src/features/documents/pdf/writer.ts": [1, "a number"],
  "apps/web/src/features/documents/print-tokens.ts": [1, "a token's name"],
  "apps/web/src/features/moderation/team.ts": [1, "the database's message"],
  "apps/web/src/features/referrals/team.ts": [1, "the database's message"],
  "apps/web/src/features/search/people-store.ts": [1, "an HTTP status"],
  "apps/web/src/features/share/jpeg.ts": [1, "a symbol of the JPEG tables"],
  "apps/web/src/lib/client-closure.ts": [2, "tests only: files of ours and the names they import"],
  "apps/web/src/lib/ics.ts": [3, "a role; a line and a component of a calendar read back, which only tests do"],
  "apps/web/src/lib/link-metadata.ts": [1, "an HTTP status"],
  "apps/web/src/lib/time/zoned-core.ts": [1, "a time zone"],
  "apps/web/src/lib/time/zoned.ts": [1, "a date and a time"],
  "packages/tokens/src/creator/color.ts": [1, "a colour, checked before it is kept"],
  "packages/ui/src/lib/days.ts": [3, "a day or a month"],
};

const isError = (name: string, classes: ReadonlySet<string>) => name.endsWith("Error") || classes.has(name);

/** The classes of ours that are errors under another name (`NotRecorded`). */
function errorClasses(files: readonly ts.SourceFile[]): Set<string> {
  const found = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isClassLike(node) && node.name && node.heritageClauses?.some((clause) => clause.types.some((type) => type.expression.getText().endsWith("Error")))) found.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  files.forEach(visit);
  return found;
}

/** Each `new SomeError(value)` whose first argument is no plain text, and each error class that builds its message from values. */
function interpolated(file: ts.SourceFile, classes: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isNewExpression(node) && isError(node.expression.getText(), classes)) {
      const message = node.arguments?.[0];
      if (message && !ts.isStringLiteralLike(message)) found.push(node.getText());
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword && node.arguments[0] && ts.isTemplateExpression(node.arguments[0])) found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found.map((text) => text.replace(/\s+/g, " ").slice(0, 160));
}

const parse = (name: string, text: string) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

describe("errors put together from values", () => {
  it("are the ones somebody has looked at", () => {
    const files = FOLDERS.flatMap((folder) =>
      readdirSync(path.join(ROOT, folder), { recursive: true, encoding: "utf8" })
        .map((file) => `${folder}/${file.split(path.sep).join("/")}`)
        // Tests and what runs on the server only: neither ever reports from a browser.
        .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|vitest|d)\.tsx?$/.test(file) && !file.includes("/server/")),
    )
      .map((name) => ({ name, text: readFileSync(path.join(ROOT, name), "utf8") }))
      .filter(({ text }) => !/["']server-only["']/.test(text));
    expect(files.length).toBeGreaterThan(700);
    // Only the files that can hold one are parsed: the test takes a second, not the whole suite's patience.
    const classes = errorClasses(files.filter(({ text }) => /\bextends\s+[\w$.]*Error\b/.test(text)).map(({ name, text }) => parse(name, text)));
    expect([...classes]).toEqual(expect.arrayContaining(["ApiError", "BookingsError", "NotRecorded"]));
    const candidate = new RegExp(`\\bnew\\s+(?:[\\w$.]*Error|${[...classes].join("|")})\\b|\\bsuper\\(\\s*\``);
    const found = new Map(
      files
        .filter(({ text }) => candidate.test(text))
        .map(({ name, text }) => [name, interpolated(parse(name, text), classes)] as const)
        .filter(([, hits]) => hits.length > 0),
    );
    const changed = [...new Set([...found.keys(), ...Object.keys(KNOWN)])].filter((name) => (found.get(name)?.length ?? 0) !== (KNOWN[name]?.[0] ?? 0));
    expect(Object.fromEntries(changed.map((name) => [name, { known: KNOWN[name]?.[0] ?? 0, now: found.get(name) ?? [] }]))).toEqual({});
  }, 20_000);

  it("are found however they are written, and plain sentences are not", () => {
    const hits = (text: string) => interpolated(parse("x.ts", text), new Set(["NotRecorded"]));
    for (const text of ["new Error(`no page ${username}`)", 'new Error("no page " + username)', "new TypeError(message)", "new BookingsError(code, detail)", "throw new NotRecorded(error.message)", "class A extends Error { constructor(c: string) { super(`a ${c}`); } }"]) {
      expect(hits(text), text).toHaveLength(1);
    }
    for (const text of ['new Error("saveFailed")', "new Error(`saveFailed`)", "new Error()", 'new BookingsError("invalid", field)', "new Map(entries)", 'class A extends Error { constructor() { super("a"); } }']) {
      expect(hits(text), text).toEqual([]);
    }
  });
});
