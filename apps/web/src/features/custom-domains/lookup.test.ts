import { describe, expect, it } from "vitest";

import { createDomainLookup, DomainLookupFailed } from "./lookup";

/** A lookup whose fetch answers with `respond`, on a clock the test moves, and the hosts it asked about. */
function setup(respond: (host: string) => Response | Promise<Response>, options: { max?: number } = {}) {
  let clock = 0;
  const asked: string[] = [];
  const lookup = createDomainLookup({
    url: "https://x.supabase.co/",
    key: "publishable",
    now: () => clock,
    ...options,
    fetch: (async (url: string, init: RequestInit) => {
      expect(url).toBe("https://x.supabase.co/rest/v1/rpc/domain_page");
      expect(new Headers(init.headers).get("apikey")).toBe("publishable");
      expect(new Headers(init.headers).get("authorization")).toBeNull();
      const { host } = JSON.parse(init.body as string) as { host: string };
      asked.push(host);
      return respond(host);
    }) as typeof fetch,
  });
  return { lookup, asked, wait: (ms: number) => (clock += ms) };
}

describe("createDomainLookup (ADR 0125)", () => {
  it("answers a page, or none", async () => {
    const { lookup } = setup((host) => Response.json(host === "mila.de" ? [{ username: "mila", action: "serve" }] : []));
    expect(await lookup("mila.de")).toEqual({ kind: "page", username: "mila", action: "serve" });
    expect(await lookup("nobody.de")).toEqual({ kind: "none" });
  });

  it("remembers answers, empty ones too, for a minute", async () => {
    const { lookup, asked, wait } = setup(() => Response.json([]));
    await lookup("nobody.de");
    await lookup("nobody.de");
    wait(59_999);
    await lookup("nobody.de");
    expect(asked).toEqual(["nobody.de"]);
    wait(1);
    await lookup("nobody.de");
    expect(asked).toEqual(["nobody.de", "nobody.de"]);
  });

  it("asks once for requests that arrive together", async () => {
    const { lookup, asked } = setup(() => Response.json([{ username: "mila", action: "forward" }]));
    const answers = await Promise.all([lookup("mila.de"), lookup("mila.de"), lookup("mila.de")]);
    expect(answers.every((answer) => answer.kind === "page" && answer.action === "forward")).toBe(true);
    expect(asked).toEqual(["mila.de"]);
  });

  it("forgets the oldest host past its bound", async () => {
    const { lookup, asked } = setup(() => Response.json([]), { max: 2 });
    for (const host of ["a.de", "b.de", "c.de", "a.de"]) await lookup(host);
    expect(asked).toEqual(["a.de", "b.de", "c.de", "a.de"]);
  });

  it("knows a database without domain_page()", async () => {
    const { lookup } = setup(() => Response.json({ code: "PGRST202", message: "Could not find the function public.domain_page(host)" }, { status: 404 }));
    expect(await lookup("mila.de")).toEqual({ kind: "missing" });
  });

  it("fails without remembering on an error, a strange answer or no answer", async () => {
    let answer: () => Response | Promise<Response> = () => new Response("oops", { status: 502 });
    const { lookup, asked } = setup(() => answer());
    await expect(lookup("mila.de")).rejects.toBeInstanceOf(DomainLookupFailed);
    answer = () => Response.json([{ username: "<script>", action: "serve" }]);
    await expect(lookup("mila.de")).rejects.toBeInstanceOf(DomainLookupFailed);
    answer = () => Response.json([{ username: "mila", action: "delete" }]);
    await expect(lookup("mila.de")).rejects.toBeInstanceOf(DomainLookupFailed);
    answer = () => Promise.reject(new TypeError("fetch failed"));
    await expect(lookup("mila.de")).rejects.toBeInstanceOf(DomainLookupFailed);
    expect(asked).toHaveLength(4);
  });
});
