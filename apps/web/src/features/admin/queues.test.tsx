import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Moderation from "@/features/moderation/team";
import type * as Referrals from "@/features/referrals/team";

import type { Permission } from "./types";

/*
 * The queues before their first answer: a static render runs no effect, so it stands at exactly that moment. Something
 * with a deadline may be waiting then, so a queue that exists here loads; it is never "off", which reads as nothing.
 * And the two that come from elsewhere, for each answer they can give. That they are read again with "Neu laden" is in
 * e2e/admin-failures-app.spec.ts.
 */
interface World {
  payments: boolean;
  may: string[];
  reports: Partial<ReturnType<typeof Moderation.useOpenReports>>;
  referrals: Partial<ReturnType<typeof Referrals.useReferralQueue>>;
}
const world = vi.hoisted((): World => ({ payments: true, may: [], reports: {}, referrals: {} }));
vi.mock("@/lib/flags", () => ({
  get paymentsEnabled() {
    return world.payments;
  },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/features/directions/poster/live-island", () => ({ useNow: () => Date.parse("2026-12-23T12:00:00Z") }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/admin" }));
vi.mock("@/features/moderation/team", () => ({ useOpenReports: () => ({ reports: [], open: null, openFailed: false, ...world.reports }) }));
vi.mock("@/features/referrals/team", () => ({ useReferralQueue: () => ({ queue: { verifications: [], held: [], rewards: [] }, ...world.referrals }) }));
vi.mock("./orders/orders-data", () => ({ loadQueue: () => Promise.resolve([]), loadContracts: () => Promise.resolve([]) }));
vi.mock("./live", () => ({ withTeam: (store: object) => store }));
vi.mock("./session", () => ({ useAdmin: () => ({ can: (permission: Permission) => world.may.includes(permission) }) }));

const { QueuesProvider, useQueues } = await import("./queues");
import type { Queues } from "./queues";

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
  world.reports = { status: "unavailable" };
  world.referrals = { status: "loading" };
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

describe("the referrals and the reports", () => {
  /** Both queues as the shell and the overview get them. */
  const seen = (): Pick<Queues, "referrals" | "reports"> => {
    const drawn: Queues[] = [];
    const Screen = () => {
      drawn.push(useQueues());
      return null;
    };
    renderToStaticMarkup(
      <QueuesProvider>
        <Screen />
      </QueuesProvider>,
    );
    const [first] = drawn;
    if (!first) throw new Error("not drawn");
    return { referrals: first.referrals, reports: first.reports };
  };
  beforeEach(() => {
    world.may = ["orders.view", "customers.view", "reports.manage"];
  });

  it("that could not be read have failed: no number, and never nothing waiting", () => {
    world.referrals = { status: "error" };
    world.reports = { status: "error" };
    expect(seen()).toEqual({ referrals: { status: "failed" }, reports: { status: "failed" } });
  });

  it("have their number with the answer", () => {
    world.referrals = { status: "ready", queue: { verifications: [{ state: "requested" }, { state: "approved" }], held: [{}, {}, {}], rewards: [] } as never };
    world.reports = { status: "ready", open: 212, reports: [] };
    expect(seen()).toEqual({ referrals: { status: "ready", data: { verifications: 1, held: 3 } }, reports: { status: "ready", data: { open: 212, overdue: 0 } } });
  });

  it("longer than one read, without its number: not known yet, or not readable", () => {
    world.reports = { status: "ready", open: null };
    expect(seen().reports).toEqual({ status: "loading" });
    world.reports = { status: "ready", open: null, openFailed: true };
    expect(seen().reports).toEqual({ status: "failed" });
  });

  it("wait for nobody who decides nothing there: an editor sees orders, not customers", () => {
    world.may = ["orders.view"];
    world.referrals = { status: "error" };
    world.reports = { status: "error" };
    expect(seen()).toEqual({ referrals: { status: "off" }, reports: { status: "off" } });
  });
});
