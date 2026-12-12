import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { BLOCKED_SUFFIXES, HOSTNAME_PATTERN, RESERVED_TLDS } from "./hostname";

/** The migration that holds domain_hostname_ok (ADR 0125): its lists and pattern must be the app's. */
const migrations = join(__dirname, "../../../../../supabase/migrations");
const sql = readFileSync(join(migrations, readdirSync(migrations).find((name) => name.endsWith("_custom_domains.sql")) ?? ""), "utf8");
const body = /create function public\.domain_hostname_ok[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql)?.[1] ?? "";

describe("the hostname rules in SQL and TypeScript", () => {
  it("use one pattern", () => {
    expect(body).toContain(`host ~ '${HOSTNAME_PATTERN.source}'`);
  });

  it("block the same hosts", () => {
    const list = /!~ '\(\^\|\\\.\)\(([^)]*)\)\$'/.exec(body)?.[1] ?? "";
    expect(list.split("|").map((name) => name.replaceAll("\\.", "."))).toEqual([...BLOCKED_SUFFIXES]);
  });

  it("refuse the same top-level names", () => {
    const list = /!~ '\\\.\(([^)]*)\)\$'/.exec(body)?.[1] ?? "";
    expect(list.split("|")).toEqual([...RESERVED_TLDS]);
  });
});
