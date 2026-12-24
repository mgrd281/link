import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const report = (extra: Record<string, unknown> = {}) => ({
  "csp-report": { "document-uri": "https://linkyo.app/de/login?next=%2Fapp&email=a@b.c", "blocked-uri": "https://evil.example/a.js?token=1", "effective-directive": "script-src-elem", ...extra },
});
const request = (body: string, ip = "203.0.113.7") => new Request("http://localhost/api/csp-report", { method: "POST", headers: { "x-forwarded-for": ip, "content-type": "application/csp-report" }, body });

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

  it("leaves the word out without a mode, or with one it does not know", async () => {
    await POST(request(JSON.stringify(report())));
    await POST(request(JSON.stringify(report({ disposition: "enforce\nforged" }))));
    expect(lines.join("\n")).not.toContain("mode=");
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
