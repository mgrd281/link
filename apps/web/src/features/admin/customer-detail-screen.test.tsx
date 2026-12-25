import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { Activity, ActivityWish } from "./activity/use-activity";
import type { Customer } from "./customers/model";
import type { Rewards } from "./customers/queries";
import type * as Live from "./live";
import { ROLE_PERMISSIONS, type ActivityEvent, type Permission, type Role } from "./types";

/*
 * One customer as the page is drawn: which tab the address opens, what stands there while nothing is read, after a
 * failure and for somebody who does not exist, the money only where Linkyo takes any, and the customer's history out of
 * the activity log. The way back and the presses are in e2e/admin-place-app.spec.ts.
 */
const NOW = Date.parse("2026-12-23T12:00:00Z");

interface World {
  role: Role;
  payments: boolean;
  accounts: boolean;
  /** The address behind the "?". */
  search: string;
  data: { ready: boolean; failed: boolean; customers: Customer[]; viewsMeasured: boolean; viewsFailed: boolean; rewards: Rewards };
  log: Pick<Activity, "status" | "events" | "more" | "partial">;
  asked: ActivityWish[];
}
const world = vi.hoisted(() => ({}) as World);

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(world.search) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  usePathname: () => "/admin/customers/cus_1",
  useRouter: () => ({}),
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  bookingsEnabled: false,
  get paymentsEnabled() {
    return world.payments;
  },
}));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return world.accounts;
  },
}));
// Computed once when it is loaded, as the build fixes it; here it follows the two switches above.
vi.mock("./money-shown", () => ({
  get moneyShown() {
    return world.payments || !world.accounts;
  },
}));
vi.mock("./session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [{ email: "mara@example.com", name: "Mara Team", role: "owner", addedAt: "" }], drafts: {}, activity: [] },
    me: { name: "Mara Team", email: "mara@example.com", role: world.role, addedAt: "" },
    role: world.role,
    can: (permission: Permission) => ROLE_PERMISSIONS[world.role].includes(permission),
  }),
}));
vi.mock("./actions", () => ({ useConsoleActions: () => ({}) }));
vi.mock("./bookings/cancel-future", () => ({ useCancelFuture: () => ({ field: null, counting: false }) }));
vi.mock("./bookings/here", () => ({ useBookingsHere: () => false }));
vi.mock("./live", async (importOriginal) => ({ ...(await importOriginal<typeof Live>()), refreshLive: () => Promise.resolve(true) }));
// The answer about one customer: nothing while it is on its way, "none" when nobody has this id.
vi.mock("./customers/queries", () => ({
  useCustomer: (id: string) => {
    const { customers, ...state } = world.data;
    const customer = customers.find((candidate) => candidate.id === id);
    // Nothing from before about somebody else: a failed read is one without a value.
    const ready = state.ready && (customer !== undefined || !state.failed);
    return { ...state, ready, busy: false, now: ready ? NOW : 0, value: ready ? (customer ?? "none") : null, signedOut: [], withheld: () => false };
  },
  useBlockedIps: () => ({ ready: world.data.ready, failed: world.data.failed, list: [] }),
}));
vi.mock("./activity/use-activity", () => ({
  useActivity: (wish: ActivityWish) => {
    world.asked.push(wish);
    return { ...world.log, loadMore: () => undefined, reload: () => undefined };
  },
}));

const { CustomerDetailScreen } = await import("./customer-detail-screen");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];

const LINA: Customer = {
  id: "cus_1",
  source: "live",
  name: "Lina Brandt",
  email: "lina@example.com",
  username: "lina",
  locale: "de",
  country: "DE",
  createdAt: "2026-11-02T09:00:00Z",
  lastSeenAt: "2026-12-22T09:00:00Z",
  status: "active",
  verified: false,
  subscription: { plan: "pro", status: "active", source: "team", startedAt: "2026-12-01T09:00:00Z", invoices: [] },
  usage: { kind: "musician", template: "nocturne", blocks: 4, onboarded: true, views30: 0, clicks30: 0 },
  logins: [],
  notes: [],
};
const event = (id: string, action: string, change: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id,
  at: "2026-12-23T10:00:00Z",
  actor: "mara@example.com",
  action: action as ActivityEvent["action"],
  target: "lina",
  ...change,
});

function draw(lang: Lang = "de", id = "cus_1"): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      <CustomerDetailScreen id={id} />
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");
}
/** The words alone, without tags and isolating signs. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/[⁨⁩]/g, "").replace(/\s+/g, " ");
const chosen = (html: string) => /data-tab="(\w+)"/.exec(/<button[^>]*aria-selected="true"[^>]*>/.exec(html)?.[0] ?? "")?.[1];
const link = (html: string, path: string) => html.includes(`href="${path}"`);

beforeEach(() => {
  Object.assign(world, {
    role: "owner",
    payments: false,
    accounts: true,
    search: "",
    data: { ready: true, failed: false, customers: [LINA], viewsMeasured: false, viewsFailed: false, rewards: "ready" },
    log: { status: "ready", events: [], more: "none", partial: null },
    asked: [],
  } satisfies World);
});

describe("the tab in the address", () => {
  it.each(["billing", "security", "notes", "invites"])("%s opens from a link", (tab) => {
    world.search = `tab=${tab}`;
    expect(chosen(draw())).toBe(tab);
  });

  it("is the overview for a word nobody knows, and for a tab this role or this Linkyo has not", () => {
    for (const search of ["", "tab=nonsense", "tab=bookings"]) {
      world.search = search;
      expect(chosen(draw()), search).toBe("overview");
      expect(words(draw()), search).toContain(de.admin.customer.account);
    }
  });
});

describe("while the customers are not there", () => {
  it.each(LANGS)("loads under its own name, with the way back (%s)", (lang) => {
    world.data = { ...world.data, ready: false, customers: [] };
    const html = draw(lang);
    expect(html).toContain("aria-busy");
    expect(words(html)).toContain(FILES[lang].admin.customer.loading);
    expect(words(html)).not.toContain(FILES[lang].admin.customer.notFound);
    expect(link(html, "/admin/customers")).toBe(true);
  });

  it.each(LANGS)("says that they could not be read, never that this one does not exist (%s)", (lang) => {
    world.data = { ...world.data, ready: false, failed: true, customers: [] };
    const html = draw(lang);
    expect(html).toContain("data-load-failed");
    expect(html).toContain(`${FILES[lang].admin.customer.loadFailedTitle}</h1>`);
    expect(words(html)).not.toContain(FILES[lang].admin.customer.notFound);
    expect(link(html, "/admin/customers")).toBe(true);
  });

  it("says the same of somebody who is not among the ones from before", () => {
    world.data = { ...world.data, failed: true };
    const html = draw("de", "cus_2");
    expect(html).toContain("data-load-failed");
    expect(words(html)).not.toContain(de.admin.customer.notFound);
  });

  it("shows the one from before under a note", () => {
    world.data = { ...world.data, failed: true };
    const html = draw();
    expect(html).toContain("Lina Brandt</h1>");
    expect(words(html)).toContain(de.admin.customers.stale);
    expect(chosen(html)).toBe("overview");
  });

  it("knows that somebody does not exist once the list is there", () => {
    const html = draw("de", "cus_2");
    expect(words(html)).toContain(de.admin.customer.notFound);
    expect(html).not.toContain("data-load-failed");
  });
});

describe("money and views", () => {
  it("leaves the monthly revenue out of the Abo tab where Linkyo takes no payments; the plan stays", () => {
    world.search = "tab=billing";
    const html = words(draw());
    expect(html).toContain(de.admin.customer.subscription);
    expect(html).toContain(de.admin.customer.facts.plan);
    expect(html).not.toContain(de.admin.customer.facts.mrr);
    expect(html).not.toContain("€");
    world.payments = true;
    expect(words(draw())).toContain(de.admin.customer.facts.mrr);
    // The demo keeps its sample money.
    Object.assign(world, { payments: false, accounts: false });
    expect(words(draw())).toContain(de.admin.customer.facts.mrr);
  });

  it("does not say that nobody gave Pro while the rewards could not be read", () => {
    world.search = "tab=billing";
    const source = (html: string) => /data-plan-source="(\w+)">([^<]*)/.exec(html)?.slice(1);
    const given: Customer = { ...LINA, subscription: { plan: "free", status: null, invoices: [] } };
    world.data = { ...world.data, customers: [given], rewards: "error" };
    expect(source(draw())).toEqual(["unread", de.admin.customer.sources.unread]);
    world.data = { ...world.data, rewards: "ready" };
    expect(source(draw())).toEqual(["none", "–"]);
    // Where the database says it itself, the rewards change nothing.
    world.data = { ...world.data, customers: [LINA], rewards: "error" };
    expect(source(draw())?.[0]).toBe("team");
  });

  it("tells views that could not be read from views nobody counts", () => {
    expect(words(draw())).toContain(de.admin.customer.notMeasured);
    world.data = { ...world.data, viewsFailed: true };
    const html = words(draw());
    expect(html.split(de.admin.customers.viewsFailed)).toHaveLength(3);
    expect(html).not.toContain(de.admin.customer.notMeasured);
  });
});

it.each(LANGS)("a device's dots end a line and never begin one (%s)", (lang) => {
  const device = { type: "mobile" as const, os: "Android", browser: "Samsung Internet" };
  // Without the button that blocks an address: its tooltip needs the page around it.
  Object.assign(world, { role: "viewer", search: "tab=security" });
  world.data.customers = [{ ...LINA, logins: [{ id: "l1", at: "2026-12-22T09:00:00Z", result: "success", ip: "203.0.113.7", deviceId: "dev_1", device, country: "AE", city: "Abu Dhabi" }] }];
  const line = /203\.0\.113\.7<\/span>.*?<\/li>/.exec(draw(lang))?.[0] ?? "";
  const dots = [...line.matchAll(/(.)·/gsu)].map(([, before]) => before);
  expect(dots.length).toBeGreaterThanOrEqual(3);
  expect(dots.every((before) => before === "\u00a0")).toBe(true);
});

describe("the history on the notes", () => {
  beforeEach(() => {
    world.search = "tab=notes";
  });

  it("asks the log about this customer, and only while the tab is open", () => {
    draw();
    expect(world.asked).toHaveLength(1);
    expect(world.asked[0]).toMatchObject({ about: { id: "cus_1", username: "lina" }, rows: 50 });
    expect(world.asked[0]?.kinds).toEqual(["customer.%", "referral.%", "reward.%", "verification.%", "moderation.%", "report.%", "booking.%"]);
    world.search = "";
    world.asked = [];
    draw();
    expect(world.asked).toEqual([]);
  });

  it("does not take a failure or a read on its way for an empty history", () => {
    world.log = { status: "loading", events: [], more: "none", partial: null };
    expect(words(draw())).not.toContain(de.admin.customer.noHistory);
    world.log = { status: "failed", events: [], more: "none", partial: null };
    const html = draw();
    expect(html).toContain("data-load-failed");
    expect(words(html)).not.toContain(de.admin.customer.noHistory);
  });

  it.each(LANGS)("says when only the newest entries were looked at (%s)", (lang) => {
    expect(words(draw(lang))).toContain(FILES[lang].admin.customer.noHistory);
    world.log = { ...world.log, partial: 300 };
    const html = words(draw(lang));
    expect(html).not.toContain(FILES[lang].admin.customer.noHistory);
    expect(html).toContain("300");
  });

  it("leads to the older entries only where there are any", () => {
    world.log = { ...world.log, events: [event("1", "customer.plan")] };
    expect(link(draw(), "/admin/activity?q=1")).toBe(false);
    world.log = { ...world.log, more: "yes" };
    const html = draw();
    expect(link(html, "/admin/activity?q=1")).toBe(true);
    // What is looked for is the customer's name, which no address holds.
    expect(html).not.toMatch(/href="[^"]*activity[^"]*lina/);
  });

  it.each(LANGS)("says what happened, also for an entry without a line of its own (%s)", (lang) => {
    world.log = { ...world.log, events: [event("3", "customer.plan"), event("2", "report.dismiss"), event("1", "customer.somethingNew")] };
    const html = words(draw(lang));
    expect(html).toContain("Mara Team");
    expect(html).toContain("customer.somethingNew");
    expect(html).not.toContain("historyLine");
  });
});
