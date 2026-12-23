import { describe, expect, it } from "vitest";

import { firstLoad } from "@/lib/client-closure";

import { mayBeAnonymous, pageFromInput, reportProblems, urlFromInput } from "./form";
import { reportInputSchema } from "./server/input";
import { LIMITS } from "./types";

const filled = { page: "linkyo.app/mila", category: "fraud" as const, explanation: "The ticket link sells tickets that do not exist.", name: "Kai Example", email: "kai@example.com", goodFaith: true };

describe("the page a visitor means", () => {
  it("reads a name, an @name, an address, a project address and the internal path", () => {
    expect(pageFromInput("mila")).toBe("mila");
    expect(pageFromInput("  @Mila ")).toBe("mila");
    expect(pageFromInput("linkyo.app/mila")).toBe("mila");
    expect(pageFromInput("https://linkyo.app/mila/hafenlicht?src=qr")).toBe("mila");
    expect(pageFromInput("http://localhost:3201/mila-berg")).toBe("mila-berg");
    expect(pageFromInput("https://linkyo.app/u/mila")).toBe("mila");
  });

  it("finds no page in an example address, a path without one or text that is no address", () => {
    expect(pageFromInput("https://linkyo.app/de/p/elena-novak")).toBeNull();
    expect(pageFromInput("https://linkyo.app/")).toBeNull();
    expect(pageFromInput("")).toBeNull();
    expect(pageFromInput("not a page")).toBeNull();
    expect(pageFromInput("../admin")).toBeNull();
  });

  it("keeps the exact address only when one was given", () => {
    expect(urlFromInput("https://linkyo.app/mila/hafenlicht")).toBe("https://linkyo.app/mila/hafenlicht");
    // Typed without https://, as people write one: "linkyo.app/mila/termin" says that the report is about her bookings.
    expect(urlFromInput(" linkyo.app/mila/termin ")).toBe("https://linkyo.app/mila/termin");
    for (const name of ["mila", "@mila", "/u/mila", "linkyo.app", "not a page", "a.b c/d"]) expect(urlFromInput(name), name).toBeNull();
    // 500 characters with the https:// it gets: as many as the database keeps.
    expect(urlFromInput(`linkyo.app/${"a".repeat(481)}`)).toHaveLength(500);
    expect(urlFromInput(`linkyo.app/${"a".repeat(482)}`)).toBeNull();
    expect(urlFromInput("javascript:alert(1)")).toBeNull();
    expect(urlFromInput(`https://linkyo.app/${"a".repeat(600)}`)).toBeNull();
  });
});

describe("the form's checks (as submit_report checks)", () => {
  it("accepts a complete report", () => {
    expect(reportProblems(filled)).toEqual([]);
  });

  it("names each field to correct, in the form's order", () => {
    expect(reportProblems({ page: "", category: "", explanation: "short", name: "", email: "x", goodFaith: false })).toEqual(["page", "category", "explanation", "name", "email", "goodFaith"]);
    expect(reportProblems({ ...filled, explanation: "x".repeat(4001) })).toEqual(["explanation"]);
    expect(reportProblems({ ...filled, name: "K" })).toEqual(["name"]);
  });

  it("lets a report about the abuse of minors come without a name and an address (Art. 16(2)(c) DSA)", () => {
    expect(mayBeAnonymous("minors")).toBe(true);
    expect(mayBeAnonymous("fraud")).toBe(false);
    expect(reportProblems({ ...filled, category: "minors", name: "", email: "" })).toEqual([]);
    expect(reportProblems({ ...filled, category: "minors", name: "", email: "not-an-address" })).toEqual(["email"]);
    expect(reportProblems({ ...filled, name: "", email: "" })).toEqual(["name", "email"]);
  });

  it("takes an e-mail address as long as the database keeps one, spaces around it left out", () => {
    const address = (length: number) => `${"a".repeat(length - "@example.com".length)}@example.com`;
    expect(reportProblems({ ...filled, email: ` ${address(LIMITS.email.max)} ` })).toEqual([]);
    expect(reportProblems({ ...filled, email: address(LIMITS.email.max + 1) })).toEqual(["email"]);
  });

  it("parses exactly the fields the form sends", () => {
    expect(reportInputSchema.safeParse({ ...filled, locale: "ar" }).success).toBe(true);
    expect(reportInputSchema.safeParse({ ...filled, ip: "192.0.2.1" }).success).toBe(false);
    expect(reportInputSchema.safeParse({ ...filled, category: "spam" }).success).toBe(false);
  });
});

describe("/melden without the schemas (programme H2.6)", () => {
  it("its first load carries no Zod: the route's schema stays on the server", () => {
    const reached = firstLoad("app/[locale]/melden/page.tsx");
    expect(reached.has("features/moderation/form.ts")).toBe(true);
    expect(reached.get("zod")).toBeUndefined();
    expect([...reached.keys()].filter((file) => file.includes("moderation/server/"))).toEqual([]);
  });
});
