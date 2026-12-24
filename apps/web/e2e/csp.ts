import { randomUUID } from "node:crypto";

import { expect, type BrowserContext, type Page } from "@playwright/test";

/** What the specs of the Content-Security-Policy (lib/csp.ts) share. */

export interface Violation {
  page: string;
  directive: string;
  blocked: string;
  source: string;
  disposition: string;
}

/** A host no page may reach: `isEnforced` asks for a picture there, and its reports never count. */
const PROBE = "csp-probe.invalid";

/**
 * Collects every violation the policy reports in this page and its frames, from the first script on, across full loads.
 * Returns the list, which grows while the test runs.
 */
export async function collectViolations(page: Page): Promise<Violation[]> {
  const found: Violation[] = [];
  await page.exposeBinding("__csp", (_source, violation: Violation) => {
    if (!violation.blocked.includes(PROBE)) found.push(violation);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report = (window as unknown as { __csp?: (violation: Violation) => void }).__csp;
      report?.({ page: location.pathname + location.search, directive: event.effectiveDirective, blocked: event.blockedURI, source: `${event.sourceFile}:${String(event.lineNumber)}`, disposition: event.disposition });
    });
  });
  return found;
}

/** Prints the violations in the run's output (also when there are none), then expects none. */
export function expectNone(label: string, violations: Violation[]): void {
  console.warn(`[csp] ${label}: ${String(violations.length)} violation(s)${violations.map((v) => `\n[csp]   ${v.directive} ${v.disposition} blocked=${v.blocked} on ${v.page} (${v.source})`).join("")}`);
  expect(violations, label).toEqual([]);
}

/** Waits for the page to be loaded and quiet, scrolls it through (lazy pictures, islands) and waits again. */
export async function scrollThrough(page: Page): Promise<void> {
  // A signed-in dashboard keeps talking to Supabase: rest is not guaranteed there, the page is loaded.
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
}

/** Opens a page and scrolls it through. */
export async function sweep(page: Page, path: string): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), path).toBeLessThan(400);
  await scrollThrough(page);
}

/** Whether the open document's policy blocks: without this a green run could mean "no header". */
export function isEnforced(page: Page): Promise<boolean> {
  return page.evaluate(
    (host) =>
      new Promise<boolean>((resolve) => {
        const answer = (enforced: boolean) => {
          document.removeEventListener("securitypolicyviolation", seen);
          resolve(enforced);
        };
        const seen = (event: SecurityPolicyViolationEvent) => {
          if (event.disposition === "enforce" && event.blockedURI.includes(host)) answer(true);
        };
        document.addEventListener("securitypolicyviolation", seen);
        new Image().src = `https://${host}/x.png`;
        window.setTimeout(() => answer(false), 2000);
      }),
    PROBE,
  );
}

/** Marks the open document; `sameDocument` then says whether it is still the one, so a full load cannot pass for a step inside the site. */
export const mark = (page: Page): Promise<void> => page.evaluate(() => void ((window as unknown as { __mark?: true }).__mark = true));
export const sameDocument = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as { __mark?: true }).__mark === true);

// ─── Real accounts with the Supabase stand-in (E2E_STUB=1, its own build: e2e/stub-app.spec.ts) ───────

export const STUB_URL = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An onboarded account in the stand-in, with a project that moved from `tide-old` to `tidewatch`. */
export async function stubAccount(): Promise<{ id: string; username: string; email: string; token: string }> {
  const id = randomUUID();
  const username = `sec-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
  const email = `${username}@example.com`;
  const page = {
    profile: { username, displayName: "Mira Feld", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
    blocks: [{ id: "p1", type: "project", slug: "tidewatch", was: ["tide-old"], title: "Tidewatch", summary: "Eine Serie am Hafen.", visible: true, highlight: false, cover: { src: "none:", alt: "" } }],
  };
  const seeded = await fetch(`${STUB_URL}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      profiles: { [id]: { id, username, locale: "de", status: "active", created_at: "2026-11-01T00:00:00Z" } },
      sites: { [id]: { profile_id: id, kind: null, onboarded: true, prepared: null, page, theme: { template: "werkbogen" }, legal: { name: "", address: "", email, phone: "" }, updated_at: "2026-11-20T10:00:00Z" } },
    }),
  });
  expect(seeded.ok).toBe(true);
  return { id, username, email, token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp: 4_070_908_800 })}.stub` };
}

/** The session cookie the app's Supabase client reads (as e2e/stub-app.spec.ts signs in). */
export async function stubSignIn(context: BrowserContext, baseURL: string | undefined, who: Awaited<ReturnType<typeof stubAccount>>): Promise<void> {
  const session = {
    access_token: who.token,
    refresh_token: "stub-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4_070_908_800,
    user: { id: who.id, aud: "authenticated", role: "authenticated", email: who.email, app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" },
  };
  const host = new URL(STUB_URL).hostname.split(".")[0] ?? "127";
  await context.addCookies([{ name: `sb-${host}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: baseURL ?? "http://localhost:3100" }]);
}
