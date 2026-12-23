import { describe, expect, it } from "vitest";
import * as z from "zod";

import { isEmail } from "./is-email";

const long = (length: number) => `${"a".repeat(length - "@example.com".length)}@example.com`;

const GOOD = [
  "mila@example.com",
  "MILA@EXAMPLE.COM",
  "mila.hart@example.com",
  "mila+linkyo@example.com",
  "mila_hart@example.com",
  "mila-hart@example.com",
  "o'brien@example.com",
  "_@example.com",
  "1@example.com",
  "mila@studio.example.co.uk",
  "mila@xn--bcher-kva.example",
  "mila@1and1.example",
  "mila@a-b.de",
  long(100),
];
const BAD = [
  "",
  "mila",
  "mila@",
  "@example.com",
  "mila@example",
  "mila@example.c",
  "mila@example.c0m",
  "mila@@example.com",
  "mila@exam ple.com",
  "mila hart@example.com",
  ".mila@example.com",
  "mila.@example.com",
  "mila..hart@example.com",
  "mila'@example.com",
  "mila@.example.com",
  "mila@example..com",
  "mila@-example.com",
  "mila@example.com.",
  "mila@exa_mple.com",
  "mila@bücher.example",
  "müller@example.com",
  "ميلا@example.com",
  "Mila <mila@example.com>",
  "mailto:mila@example.com",
  "mila@example.com,hart@example.com",
  "mila@[127.0.0.1]",
  "mila@127.0.0.1",
  '"mila"@example.com',
];

describe("isEmail, the forms' e-mail check without Zod (ADR 0137)", () => {
  it("answers as Zod's own check on every address", () => {
    const schema = z.email();
    expect(GOOD.length + BAD.length).toBeGreaterThanOrEqual(40);
    for (const address of GOOD) expect([address, isEmail(address), schema.safeParse(address).success]).toEqual([address, true, true]);
    for (const address of BAD) expect([address, isEmail(address), schema.safeParse(address).success]).toEqual([address, false, false]);
  });

  it("does not mind the space a keyboard leaves around an address", () => {
    expect(isEmail("  mila@example.com ")).toBe(true);
    expect(isEmail("mila@example.com\n")).toBe(true);
    expect(isEmail("   ")).toBe(false);
  });

  it("takes an address of at most 254 characters, as mail does", () => {
    expect(isEmail(long(254))).toBe(true);
    expect(isEmail(long(255))).toBe(false);
  });
});
