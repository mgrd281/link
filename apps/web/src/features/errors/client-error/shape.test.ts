import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DIGEST, FRAMES, KINDS, localeOf, NAME, routeOf, ROUTES } from "./shape";

const SRC = path.resolve(import.meta.dirname, "../../..");
const MIGRATIONS = path.resolve(SRC, "../../../supabase/migrations");

/** The table's own checks (the client_errors migration), whose words the browser and the route share. */
const sql = readFileSync(path.join(MIGRATIONS, readdirSync(MIGRATIONS).find((name) => name.endsWith("_client_errors.sql")) ?? ""), "utf8");
const check = (name: string) => new RegExp(`constraint client_errors_${name} check \\(([\\s\\S]*?)\\),?\\n`).exec(sql)?.[1] ?? "";
/** The expression a check compares with, as the migration writes it. */
const expression = (name: string) => /~\s*'([^']+)'/.exec(check(name))?.[1] ?? "";

/** The address patterns of an area, from its `page.tsx` folders: groups left out, a dynamic part as `:id`. */
const pagesOf = (area: "app" | "admin") =>
  readdirSync(path.join(SRC, "app/[locale]", area), { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => {
      const parts = path.dirname(file).split(path.sep);
      return `/${[area, ...parts.filter((part) => part !== "." && !part.startsWith("("))].map((part) => (part.startsWith("[") ? ":id" : part)).join("/")}`;
    });

describe("the routes a report can name", () => {
  it("are the pages under /app and /admin, each once", () => {
    const pages = [...pagesOf("app"), ...pagesOf("admin")];
    expect(pages.length).toBeGreaterThan(30);
    expect([...ROUTES].sort()).toEqual(pages.sort());
  });

  it("all pass the table's check, the two for an unknown page too", () => {
    const route = new RegExp(expression("route"));
    expect(route.source).toContain("app|admin");
    for (const pattern of [...ROUTES, "/app/*", "/admin/*"]) {
      expect(pattern, pattern).toMatch(route);
      expect(pattern.length, pattern).toBeLessThanOrEqual(80);
    }
    for (const address of ["/mila", "/app/orders/3f2a9c1e", "/app/settings?tab=plan", "/de/app"]) expect(address, address).not.toMatch(route);
  });
});

describe("routeOf", () => {
  it("answers the pattern, never the address", () => {
    for (const [address, pattern] of [
      ["/app", "/app"],
      ["/de/app/", "/app"],
      ["/ar/app/settings/account", "/app/settings/account"],
      ["/de/app/settings/publishing", "/app/settings/publishing"],
      ["/app/orders/abc", "/app/orders/:id"],
      ["/en/app/orders/3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f", "/app/orders/:id"],
      ["/de/admin/orders/3f2a9c1e/proposal", "/admin/orders/:id/proposal"],
      ["/de/admin/creators/mila", "/admin/creators/:id"],
      ["/de/admin/bookings/LY-4K7QX2", "/admin/bookings/:id"],
      ["/de/admin/creators/mila/x", "/admin/*"],
      ["/app/settings/nowhere", "/app/*"],
      ["/app/mila%40example.com", "/app/*"],
    ] as const) {
      expect(routeOf(address), address).toBe(pattern);
    }
  });

  it("is null everywhere else: no other page reports", () => {
    for (const address of ["", "/", "/de", "/apple", "/administrator", "/de/apple", "/de/p/mila", "/mila", "/u/app", "/b/x", "/de/mila/termin", "/fr/app", "/de/de/app"]) {
      expect(routeOf(address), address).toBeNull();
    }
  });
});

describe("localeOf", () => {
  it("reads the address's language, German without one", () => {
    for (const [address, locale] of [["/de/app", "de"], ["/en/admin", "en"], ["/ar", "ar"], ["/app", "de"], ["/arab/app", "de"], ["/english", "de"]] as const) {
      expect(localeOf(address), address).toBe(locale);
    }
  });
});

describe("the parts of a report", () => {
  it("are checked as the table checks them", () => {
    expect([...check("kind").matchAll(/'(\w+)'/g)].map((match) => match[1])).toEqual([...KINDS]);
    // Postgres has no `\w`, `\d` inside a set and no groups without a number: written out, the expressions are the same.
    const written = (own: RegExp) => own.source.replaceAll("\\w", "A-Za-z0-9_").replaceAll("\\d", "[0-9]").replaceAll("(?:", "(");
    expect(written(NAME)).toBe(expression("name"));
    expect(written(DIGEST)).toBe(expression("digest"));
    expect(written(FRAMES)).toBe(expression("stack"));
  });

  it("take a name, a digest and five frames, and nothing more", () => {
    expect("ChunkLoadError").toMatch(NAME);
    for (const name of ["", "error", "Mila Sommer", "Error2", `E${"x".repeat(40)}`]) expect(name, name).not.toMatch(NAME);
    expect("1234567890").toMatch(DIGEST);
    for (const digest of ["", "a b", "a;b", "x".repeat(41)]) expect(digest, digest).not.toMatch(DIGEST);
    const frames = (count: number) => Array.from({ length: count }, () => "0a~b.js:1:2345").join("\n");
    for (const stack of ["", frames(1), frames(5)]) expect(stack).toMatch(FRAMES);
    for (const stack of [frames(6), `${frames(1)}\n`, "https://linkyo.app/a.js:1:2", "a.js:1", "a b.js:1:2"]) expect(stack, stack).not.toMatch(FRAMES);
  });
});
