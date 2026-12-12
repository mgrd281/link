import { describe, expect, it } from "vitest";

import { isApex, normalizeHostname, txtName } from "./hostname";

const host = (input: string, own: readonly string[] = []) => {
  const check = normalizeHostname(input, own);
  return check.ok ? check.host : `!${check.problem}`;
};

describe("normalizeHostname (ADR 0125)", () => {
  it("takes what people paste and stores one form", () => {
    expect(host("www.mila-musik.de")).toBe("www.mila-musik.de");
    expect(host("  WWW.Mila-Musik.DE  ")).toBe("www.mila-musik.de");
    expect(host("https://www.mila-musik.de/")).toBe("www.mila-musik.de");
    expect(host("HTTP://mila-musik.de")).toBe("mila-musik.de");
    expect(host("mila-musik.de.")).toBe("mila-musik.de");
    expect(host("musik.mila.co.uk")).toBe("musik.mila.co.uk");
  });

  it("turns an internationalised name into its punycode form", () => {
    expect(host("bücher.de")).toBe("xn--bcher-kva.de");
    expect(host("Müller-Musik.de")).toBe("xn--mller-musik-thb.de");
    expect(host("مثال.example")).toMatch(/^xn--[a-z0-9-]+\.example$/);
  });

  it("says what is wrong", () => {
    expect(host("")).toBe("!empty");
    expect(host("   ")).toBe("!empty");
    expect(host("mila-musik.de:8080")).toBe("!port");
    expect(host("mila-musik.de/musik")).toBe("!path");
    expect(host("mila-musik.de?x=1")).toBe("!path");
    expect(host("ftp://mila-musik.de")).toBe("!format");
    expect(host("user@mila-musik.de")).toBe("!format");
    expect(host("127.0.0.1")).toBe("!ip");
    expect(host("0x7f.1")).toBe("!ip");
    expect(host("[::1]")).toBe("!ip");
    expect(host("2001:db8::1")).toBe("!ip");
    expect(host("localhost")).toBe("!format");
    expect(host("de")).toBe("!format");
    expect(host("mi la.de")).toBe("!format");
    expect(host("-mila.de")).toBe("!format");
    expect(host("mila_musik.de")).toBe("!format");
    expect(host("*.mila.de")).toBe("!format");
    expect(host("mila.123")).toBe("!format");
    expect(host(`${"a".repeat(64)}.de`)).toBe("!format");
    expect(host(`${"abcdefghi.".repeat(25)}abcd`)).toBe("!long");
  });

  it("refuses Linkyo's own hosts, the platforms' and this deployment's", () => {
    for (const name of ["linkyo.app", "mila.linkyo.app", "www.linkyo.app", "web.vercel.app", "vercel.com", "cname.vercel-dns.com", "abc.supabase.co"]) {
      expect(host(name), name).toBe("!linkyo");
    }
    expect(host("preview.linkyo.dev", ["linkyo.dev"])).toBe("!linkyo");
    expect(host("linkyo.dev", ["LINKYO.dev"])).toBe("!linkyo");
    expect(host("notlinkyo.dev", ["linkyo.dev"])).toBe("notlinkyo.dev");
  });

  it("refuses names that never reach the public DNS, and keeps the test names", () => {
    for (const name of ["printer.local", "nas.internal", "x.onion", "router.home", "mila.localhost", "mila.invalid"]) expect(host(name), name).toBe("!reserved");
    expect(host("mila.example.test")).toBe("mila.example.test");
    expect(host("mila.example")).toBe("mila.example");
  });
});

describe("the records' names", () => {
  it("knows a domain's root from a name below it", () => {
    expect(isApex("mila-musik.de")).toBe(true);
    expect(isApex("mila.co.uk")).toBe(true);
    expect(isApex("www.mila-musik.de")).toBe(false);
    expect(isApex("www.mila.co.uk")).toBe(false);
    expect(isApex("musik.mila-musik.de")).toBe(false);
  });

  it("names the TXT record", () => {
    expect(txtName("www.mila-musik.de")).toBe("_linkyo.www.mila-musik.de");
  });
});
