import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { hasProForLife, type Customer } from "./model";
import { useCustomersPage } from "./queries";
import { sampleCustomers } from "./sample";

/* The demo counts every number of the console from its sample customers: a reward that sits on one of them counts too. */
const world = vi.hoisted(() => ({
  customers: [] as unknown[],
  rewards: [] as { kind: string; customerId: string; username: string; source: string; at: string; revokedAt: string | null; counted: number }[],
}));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin", useRouter: () => ({}) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: false }));
vi.mock("@/features/referrals/team", () => ({ useReferralQueue: () => ({ status: "ready", queue: { verifications: [], held: [], rewards: world.rewards } }) }));
vi.mock("./data", () => ({
  closedDevices: {},
  useCustomers: () => ({ customers: world.customers, ready: true, failed: false, now: NOW, viewsMeasured: true, viewsFailed: false, withheld: () => false }),
}));

const NOW = Date.parse("2026-12-23T12:00:00Z");
const samples: Customer[] = sampleCustomers(NOW);

function counted(): number {
  let count = -1;
  const Probe = () => {
    count = useCustomersPage({ search: "", plans: ["pro"], statuses: [], country: "", sort: "started", page: 1 }).proForLife;
    return null;
  };
  renderToStaticMarkup(<Probe />);
  return count;
}

describe("Pro for life in the demo", () => {
  beforeEach(() => {
    world.customers = samples;
    world.rewards = [];
  });

  it("counts the sample customer who has it, though no reward is in the queue", () => {
    expect(samples.filter(hasProForLife)).toHaveLength(1);
    expect(counted()).toBe(1);
  });

  it("counts nobody twice, and nobody whose reward was taken back", () => {
    const holder = samples.find(hasProForLife);
    if (!holder) throw new Error("no holder");
    const reward = { kind: "pro_for_life", customerId: holder.id, username: holder.username, source: "referrals", at: holder.createdAt, revokedAt: null, counted: 10 };
    world.rewards = [reward];
    expect(counted()).toBe(1);
    world.rewards = [{ ...reward, revokedAt: new Date(NOW).toISOString() }];
    expect(counted()).toBe(0);
  });
});
