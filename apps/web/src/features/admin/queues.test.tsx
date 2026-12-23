import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "./types";

/*
 * The queues before their first answer: a static render runs no effect, so it stands at exactly that moment. Something
 * with a deadline may be waiting then, so a queue that exists here loads; it is never "off", which reads as nothing.
 */
const world = vi.hoisted((): { payments: boolean; may: string[] } => ({ payments: true, may: [] }));
vi.mock("@/lib/flags", () => ({
  get paymentsEnabled() {
    return world.payments;
  },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/admin" }));
vi.mock("@/features/moderation/team", () => ({ useReports: () => ({ status: "unavailable", reports: [] }) }));
vi.mock("@/features/referrals/team", () => ({ useReferralQueue: () => ({ status: "loading", queue: { verifications: [], held: [], rewards: [] } }) }));
vi.mock("./orders/orders-data", () => ({ loadQueue: () => Promise.resolve([]), loadContracts: () => Promise.resolve([]) }));
vi.mock("./session", () => ({ useAdmin: () => ({ can: (permission: Permission) => world.may.includes(permission) }) }));

const { QueuesProvider, useQueues } = await import("./queues");

function Statuses() {
  const { orders, contracts } = useQueues();
  return `${orders.status} ${contracts.status}`;
}
const draw = () =>
  renderToStaticMarkup(
    <QueuesProvider>
      <Statuses />
    </QueuesProvider>,
  );

beforeEach(() => {
  world.payments = true;
  world.may = ["orders.view", "billing.view"];
});

describe("the order queues before the first answer", () => {
  it("load, for a member who may see them", () => {
    expect(draw()).toBe("loading loading");
  });

  it("leave out the withdrawals a role may not see", () => {
    world.may = ["orders.view"];
    expect(draw()).toBe("loading off");
  });

  it("do not exist without payments or without the right to see orders", () => {
    world.payments = false;
    expect(draw()).toBe("off off");
    world.payments = true;
    world.may = ["billing.view"];
    expect(draw()).toBe("off off");
  });
});
