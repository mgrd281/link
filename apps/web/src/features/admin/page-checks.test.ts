import { describe, expect, it } from "vitest";

import { inviteProblem, newPageProblems, usernameProblem } from "./page-checks";

/** The checks of the two forms of a prepared page; that the forms show them: e2e/admin.spec.ts. */
const PAGES = [{ username: "mila-berg", slug: "mila" }];
const FINE = { name: "Nova", username: "nova", address: "nova", email: "" };

describe("a new page", () => {
  it("takes what is filled in, with or without an e-mail", () => {
    const nothing = { name: null, username: null, slug: null, email: null };
    expect(newPageProblems(FINE, PAGES)).toEqual(nothing);
    expect(newPageProblems({ ...FINE, email: "  Lina@Example.com " }, PAGES)).toEqual(nothing);
  });

  it("needs a name", () => {
    expect(newPageProblems({ ...FINE, name: "  " }, PAGES).name).toBe("missing");
  });

  it.each(["lina@", "lina", "lina@example", "a b@example.com", `${"a".repeat(250)}@example.com`])("takes no e-mail that is none: %s", (email) => {
    expect(newPageProblems({ ...FINE, email }, PAGES).email).toBe("invalid");
  });

  it("takes no address another page has, and none that is no address", () => {
    expect(newPageProblems({ ...FINE, address: "mila" }, PAGES).slug).toBe("taken");
    for (const address of ["", "ab", "-nova", "nova-", "a".repeat(65)]) expect(newPageProblems({ ...FINE, address }, PAGES).slug, address).toBe("invalid");
    expect(newPageProblems({ ...FINE, username: "mila-berg" }, PAGES).username).toBe("taken");
  });
});

describe("the creator's address", () => {
  const free = () => false;
  it.each([
    ["nova", null],
    ["a1-b", null],
    ["", "invalid"],
    ["ab", "invalid"],
    ["-nova", "invalid"],
    ["nova-", "invalid"],
    ["Nova", "invalid"],
    ["nova_b", "invalid"],
    ["a".repeat(30), null],
    ["a".repeat(31), "invalid"],
    ["admin", "reserved"],
  ] as const)("%s", (username, problem) => {
    expect(usernameProblem(username, free)).toBe(problem);
  });

  it("is taken when another page has it", () => {
    expect(usernameProblem("nova", (wanted) => wanted === "nova")).toBe("taken");
  });
});

describe("an invitation", () => {
  it("goes to an address, once", () => {
    expect(inviteProblem("lina@example.com", [])).toBeNull();
    expect(inviteProblem("lina@example.com", ["lina@example.com"])).toBe("duplicate");
    for (const email of ["", "lina", "lina@", "lina@example"]) expect(inviteProblem(email, []), email).toBe("invalid");
  });
});
