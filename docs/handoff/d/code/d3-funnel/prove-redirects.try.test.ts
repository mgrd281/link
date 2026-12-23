/** Proof, not for the repository: the redirects of next.config.ts as Next's own matcher answers them. Copy into src/i18n and run once. */
import { AsyncLocalStorage } from "node:async_hooks";
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { localizedSlugRedirects } from "./pathnames";
it("the config's redirects, as Next matches them", async () => {
  (globalThis as Record<string, unknown>)["AsyncLocalStorage"] = AsyncLocalStorage;
  const { unstable_getResponseFromNextConfig } = await import("next/experimental/testing/server");
  const nextConfig = { redirects: () => Promise.resolve(localizedSlugRedirects()) };
  const ask = async (path: string) => { const r = await unstable_getResponseFromNextConfig({ url: `https://x.example${path}`, nextConfig }); return `${String(r.status)} ${r.headers.get("location") ?? ""}`; };
  const out: Record<string, string> = {};
  for (const p of ["/en/funktionen","/en/funktionen?a=1&b=x%26y","/ar/hilfe","/de/features","/de/help?q=1","/en/features","/de/funktionen","/en/funktionen/opengraph-image-1","/en/hilfe/x","/EN/hilfe","/en/Hilfe","/en/hilfe/"]) out[p] = await ask(p);
  writeFileSync("/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d3-funnel/redirects.json", JSON.stringify({ rules: localizedSlugRedirects().map((r) => `${r.source} -> ${r.destination}`), out }, null, 1));
  expect(out["/en/funktionen"]).toBe("308 https://x.example/en/features");
});
