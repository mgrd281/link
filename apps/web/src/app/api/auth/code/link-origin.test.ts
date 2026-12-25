import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Auth from "@/features/account/server/auth";

/**
 * Where the sign-in e-mail's link leads (ADR 0125, decision 5a): the API answers on a creator's own domain as on
 * linkyo.app, so a code asked for there must not name that domain in the link (it carries the sign-in token). The
 * route's own work is stubbed; only the `emailRedirectTo` it hands to Supabase Auth is under test.
 */
const otp = vi.hoisted(() => ({ calls: [] as { email: string; options: { emailRedirectTo?: string } }[] }));

vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  anonServerSupabase: () => ({
    auth: {
      signInWithOtp: (args: { email: string; options: { emailRedirectTo?: string } }) => {
        otp.calls.push(args);
        return Promise.resolve({ error: null });
      },
    },
  }),
  serviceSupabase: () => ({ rpc: () => Promise.resolve({ data: "ok", error: null }) }),
}));
vi.mock("@/features/account/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  isBlocked: () => Promise.resolve(false),
}));

vi.mock("@/features/previews/server/claim-anywhere", () => ({ findPreparedAnywhere: () => Promise.resolve({ kind: "none" }) }));
vi.mock("@/lib/server/shared-limit", () => ({
  sharedLimit: () => ({ take: () => Promise.resolve({ ok: true }), hold: () => ({ count: () => Promise.resolve(), release: () => undefined }) }),
}));

const { POST } = await import("./route");

let sent = 0;
/** Asks for a code at `origin` (each request from its own address and e-mail, clear of the limits); the link it names. */
async function linkFrom(origin: string, signUp = false): Promise<string> {
  sent += 1;
  const response = await POST(
    new Request(`${origin}/api/auth/code`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${String(sent)}` },
      body: JSON.stringify({ email: `mira${String(sent)}@example.com`, locale: "de", ...(signUp ? { signUp: { username: `mira${String(sent)}x` } } : {}) }),
    }),
  );
  expect(response.status).toBe(200);
  return otp.calls.at(-1)?.options.emailRedirectTo ?? "";
}

describe("/api/auth/code: the e-mail link's origin (ADR 0125)", () => {
  const switchedOn = () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://linkyo.app");
    vi.stubEnv("VERCEL_API_TOKEN", "token");
    vi.stubEnv("VERCEL_PROJECT_ID", "prj_1");
    vi.stubEnv("VERCEL_API_BASE", "");
    vi.stubEnv("LINKYO_APP_HOSTS", "");
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("on Linkyo's own hosts keeps the request's origin (previews and local servers keep working)", async () => {
    switchedOn();
    expect(await linkFrom("https://linkyo.app")).toBe("https://linkyo.app/api/auth/confirm?next=/de/app");
    expect(await linkFrom("https://linkyo-web-git-main.vercel.app")).toBe("https://linkyo-web-git-main.vercel.app/api/auth/confirm?next=/de/app");
    expect(await linkFrom("http://localhost:3100", true)).toBe("http://localhost:3100/api/auth/confirm?next=/de/app/welcome");
  });

  it("on a creator's own domain names the site instead, for sign-in and sign-up", async () => {
    switchedOn();
    expect(await linkFrom("https://www.mila-musik.de")).toBe("https://linkyo.app/api/auth/confirm?next=/de/app");
    expect(await linkFrom("https://www.mila-musik.de", true)).toBe("https://linkyo.app/api/auth/confirm?next=/de/app/welcome");
  });

  it("switched off (no Vercel token), keeps every request's origin as before", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://linkyo.app");
    vi.stubEnv("VERCEL_API_TOKEN", "");
    vi.stubEnv("VERCEL_PROJECT_ID", "");
    vi.stubEnv("LINKYO_SUBDOMAINS", "");
    expect(await linkFrom("https://www.mila-musik.de")).toBe("https://www.mila-musik.de/api/auth/confirm?next=/de/app");
    expect(await linkFrom("https://linkyo.app")).toBe("https://linkyo.app/api/auth/confirm?next=/de/app");
  });
});
