import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const report = (extra: Record<string, unknown> = {}) => ({
  "csp-report": { "document-uri": "https://linkyo.app/de/login?next=%2Fapp&email=a@b.c", "blocked-uri": "https://evil.example/a.js?token=1", "effective-directive": "script-src-elem", ...extra },
});
const request = (body: string, ip = "203.0.113.7", headers: Record<string, string> = { "x-forwarded-host": "linkyo.app" }) =>
  new Request("http://localhost/api/csp-report", { method: "POST", headers: { "x-forwarded-for": ip, "content-type": "application/csp-report", ...headers }, body });

describe("/api/csp-report", () => {
  let lines: string[];
  let POST: (request: Request) => Promise<Response>;

  beforeEach(async () => {
    vi.resetModules();
    lines = [];
    vi.spyOn(console, "warn").mockImplementation((line: string) => void lines.push(line));
    ({ POST } = await import("./route"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("says whether it was blocked, and keeps no query of any address", async () => {
    expect((await POST(request(JSON.stringify(report({ disposition: "enforce" }))))).status).toBe(204);
    expect(lines).toEqual(["csp-report script-src-elem mode=enforce blocked=https://evil.example/a.js page=https://linkyo.app/de/login"]);
  });

  it("says mode=unknown without a mode (older Safari), or with one it does not know: a filter for the word misses none", async () => {
    await POST(request(JSON.stringify(report())));
    await POST(request(JSON.stringify(report({ disposition: "enforce\nforged" }))));
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).toMatch(/^csp-report script-src-elem mode=unknown blocked=/);
  });

  it("drops a report about a page of another website, or about none", async () => {
    const pages = ["https://foreign.example/words-the-sender-chose", "https://linkyo.app.foreign.example/de", "https://linkyo.app:8443/de", "https://foreign.example/?https://linkyo.app/de", "//linkyo.app/de", "linkyo.app", "about:srcdoc", "", 42, undefined];
    for (const page of pages) await POST(request(JSON.stringify([report({ "document-uri": page }), { type: "csp-violation", body: { documentURL: page, effectiveDirective: "img-src" } }])));
    expect(lines).toEqual([]);
  });

  it("knows its own website by the host the request names, in front of a proxy or without one", async () => {
    const about = (page: string) => JSON.stringify(report({ "document-uri": page }));
    await POST(request(about("http://localhost:3210/de/login"), undefined, { host: "localhost:3210" }));
    await POST(request(about("https://linkyo.app/de/login"), undefined, { "x-forwarded-host": "Linkyo.App", host: "10.0.0.1:3000" }));
    expect(lines).toHaveLength(2);
    // The host of the machine behind the proxy is nobody's website.
    await POST(request(about("http://10.0.0.1:3000/de"), undefined, { "x-forwarded-host": "linkyo.app", host: "10.0.0.1:3000" }));
    expect(lines).toHaveLength(2);
  });

  it("logs ten lines at most, refuses a huge body and the 61st request of a minute", async () => {
    await POST(request(JSON.stringify(Array.from({ length: 12 }, () => report()))));
    expect(lines).toHaveLength(10);
    expect((await POST(request("x".repeat(70 * 1024)))).status).toBe(204);
    expect(lines).toHaveLength(10);
    let last = 0;
    for (let n = 0; n < 61; n++) last = (await POST(request("{}", "203.0.113.8"))).status;
    expect(last).toBe(429);
  });
});
