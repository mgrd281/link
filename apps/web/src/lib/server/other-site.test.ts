import { describe, expect, it } from "vitest";

import { fromAnotherSite } from "./other-site";

const request = (headers: Record<string, string>) => new Request("http://127.0.0.1:3000/api/auth/code", { method: "POST", headers: { "x-forwarded-host": "linkyo.app", ...headers } });

describe("fromAnotherSite", () => {
  it.each<[string, Record<string, string>]>([
    ["another website", { "sec-fetch-site": "cross-site", origin: "https://evil.example" }],
    ["another website that keeps its name to itself", { "sec-fetch-site": "cross-site" }],
    ["a neighbour under the same domain", { "sec-fetch-site": "same-site", origin: "https://other.linkyo.app" }],
    ["another website in a browser without fetch metadata", { origin: "https://evil.example" }],
    ["a frame without an origin of its own, in such a browser", { origin: "null" }],
    ["another port or host on the way", { origin: "http://127.0.0.1:3000" }],
    ["a page that says it is ours and names another", { "sec-fetch-site": "same-origin", origin: "https://evil.example" }],
    ["an origin that is no address", { origin: "linkyo" }],
  ])("%s: yes", (_name, headers) => {
    expect(fromAnotherSite(request(headers))).toBe(true);
  });

  it.each<[string, Record<string, string>]>([
    ["our own page", { "sec-fetch-site": "same-origin", origin: "https://linkyo.app" }],
    ["our own page in a browser that names it alone", { origin: "https://linkyo.app" }],
    ["our own page that sends no referrer, so no origin either", { "sec-fetch-site": "same-origin" }],
    ["the iPhone app or a script: neither header", {}],
    ["the person themselves, no page", { "sec-fetch-site": "none" }],
  ])("%s: no", (_name, headers) => {
    expect(fromAnotherSite(request(headers))).toBe(false);
  });

  it("without a forwarded host the request's own counts", () => {
    const direct = (origin: string) => fromAnotherSite(new Request("http://localhost:3100/api/reports", { method: "POST", headers: { origin, host: "localhost:3100" } }));
    expect([direct("http://localhost:3100"), direct("http://localhost:3101")]).toEqual([false, true]);
  });
});
