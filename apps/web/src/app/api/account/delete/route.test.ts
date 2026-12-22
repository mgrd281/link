import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/account/delete wakes the bookings job after the deletion (ADR 0110 §12, EG19), and only when it should: while
 * bookings are on, with a secret to send, and on the canonical deployment (`siteUrl()`), never on a preview that shares
 * the hosted database (B5 review R10: that preview's job would read its own reminders switch and its own site address).
 * The deletion, the cache and the files are faked; the wake is a fetch scheduled in `after()`.
 */
const state = vi.hoisted(() => ({ on: true, scheduled: [] as (() => Promise<void>)[], deleted: 0 }));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => state.scheduled.push(task) }));
vi.mock("@/features/bookings/server/guard", () => ({ bookingRoutesOn: () => state.on }));
vi.mock("@/features/creator/revalidate", () => ({
  usernameOf: () => Promise.resolve("mila"),
  projectSlugsOf: () => Promise.resolve([]),
  revalidateCreatorPages: () => undefined,
}));
vi.mock("@/lib/server/storage-purge", () => ({ removeAccountFiles: () => Promise.resolve() }));
vi.mock("@/lib/server/user", () => ({
  requireUser: () =>
    Promise.resolve({
      user: { id: "0f4c5a3e-1111-4222-8333-444455556666" },
      db: {
        rpc: () => {
          state.deleted += 1;
          return Promise.resolve({ data: null, error: null });
        },
      },
    }),
}));

const route = await import("./route");
const fetcher = vi.fn((_input: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 202 })));
const post = (origin: string) => new Request(`${origin}/api/account/delete`, { method: "POST" });
/** Runs what the route scheduled after its answer. */
const afterwards = async () => {
  for (const task of state.scheduled) await task();
};

beforeEach(() => {
  state.on = true;
  state.scheduled = [];
  state.deleted = 0;
  fetcher.mockClear();
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://linkyo.test");
  vi.stubEnv("MAINTENANCE_SECRET", "local-maint");
  vi.stubEnv("BOOKING_WORKER_SECRET", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/account/delete and the bookings job", () => {
  it("wakes the job on the canonical site after the deletion, with the secret, never in its own function", async () => {
    const response = await route.POST(post("https://linkyo.test"));
    expect(response.status).toBe(200);
    expect(state.deleted).toBe(1);
    expect(fetcher).not.toHaveBeenCalled();
    await afterwards();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("https://linkyo.test/api/maintenance/bookings");
    expect(init).toMatchObject({ method: "POST", headers: { authorization: "Bearer local-maint" } });
  });

  it("sends BOOKING_WORKER_SECRET when it is set (it opens the booking jobs only)", async () => {
    vi.stubEnv("BOOKING_WORKER_SECRET", "local-worker");
    await route.POST(post("https://linkyo.test"));
    await afterwards();
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ headers: { authorization: "Bearer local-worker" } });
  });

  it("wakes nothing on a deployment that is not the canonical site (a preview on the shared database)", async () => {
    const response = await route.POST(post("https://linkyo-git-feature.vercel.app"));
    expect(response.status).toBe(200);
    expect(state.deleted).toBe(1);
    await afterwards();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("wakes nothing while bookings are off, or without a secret to send (F4)", async () => {
    state.on = false;
    await route.POST(post("https://linkyo.test"));
    await afterwards();
    state.on = true;
    vi.stubEnv("MAINTENANCE_SECRET", "");
    await route.POST(post("https://linkyo.test"));
    await afterwards();
    expect(state.deleted).toBe(2);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
