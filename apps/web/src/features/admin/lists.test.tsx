import { NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReferralQueue } from "@/features/referrals/types";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { Customer } from "./customers/model";
import { ROLE_PERMISSIONS, type Permission, type Role } from "./types";

/*
 * The console's lists as they are drawn (customers, security, subscriptions, analytics, referrals): no number and no
 * "nothing here" while something is read or could not be, no money where Linkyo takes none, no section a role may not
 * see, and the place the address names. The presses are in e2e/admin-place-app.spec.ts and admin-failures-app.spec.ts.
 */
const NOW = Date.parse("2026-12-23T12:00:00Z");

interface World {
  role: Role;
  money: boolean;
  search: string;
  path: string;
  data: { ready: boolean; failed: boolean; customers: Customer[]; viewsMeasured: boolean; viewsFailed: boolean };
  referrals: { status: "loading" | "ready" | "error"; queue: ReferralQueue };
}
const world = vi.hoisted(() => ({}) as World);

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(world.search) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>, usePathname: () => world.path }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("./money-shown", () => ({
  get moneyShown() {
    return world.money;
  },
}));
vi.mock("./live", () => ({ refreshLive: () => Promise.resolve(true), withTeam: <T,>(store: T) => store }));
vi.mock("./session", () => ({
  useAdmin: () => ({ role: world.role, me: { email: "mara@example.com" }, can: (permission: Permission) => ROLE_PERMISSIONS[world.role].includes(permission) }),
}));
vi.mock("./actions", () => ({ useConsoleActions: () => ({}) }));
vi.mock("./customers/data", () => ({
  useCustomers: () => ({ ...world.data, now: world.data.ready ? NOW : 0, blockedIps: [], signedOut: () => [], withheld: () => false, pageViews: null, rewards: world.referrals.status }),
}));
vi.mock("@/features/account/store", () => ({ useAccount: () => ({ status: "signedOut" }) }));
vi.mock("@/features/referrals/team", () => ({ referralTeam: {}, useReferralQueue: () => ({ ...world.referrals, reload: () => undefined }) }));

const { CustomersListScreen } = await import("./customers-list-screen");
const { SecurityScreen } = await import("./security-screen");
const { SubscriptionsScreen } = await import("./subscriptions-screen");
const { AdminAnalyticsScreen } = await import("./analytics-screen");
const { ReferralsScreen } = await import("./referrals-screen");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];

const SCREENS = {
  customers: { screen: <CustomersListScreen />, words: (lang: Lang) => FILES[lang].admin.customers.title },
  security: { screen: <SecurityScreen />, words: (lang: Lang) => FILES[lang].admin.security.title },
  subscriptions: { screen: <SubscriptionsScreen />, words: (lang: Lang) => FILES[lang].admin.subscriptions.title },
  analytics: { screen: <AdminAnalyticsScreen />, words: (lang: Lang) => FILES[lang].admin.analytics.title },
} satisfies Record<string, { screen: ReactElement; words: (lang: Lang) => string }>;
type Name = keyof typeof SCREENS;
const NAMES = Object.keys(SCREENS) as Name[];

function html(node: ReactElement, lang: Lang = "de"): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      {node}
    </NextIntlClientProvider>,
  )
    .replaceAll("&#x27;", "'")
    .replace(/[⁨⁩]/g, "");
}
function draw(name: Name, lang: Lang = "de"): string {
  world.path = `/admin/${name}`;
  return html(SCREENS[name].screen, lang);
}
const words = (drawn: string) => drawn.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const times = (text: string, part: string) => text.split(part).length - 1;

const customer = (index: number, change: Partial<Customer> = {}): Customer => ({
  id: `cus_${String(index)}`,
  source: "live",
  name: `Kundin ${String(index)}`,
  email: `k${String(index)}@example.com`,
  username: `k${String(index)}`,
  locale: "de",
  country: "DE",
  createdAt: new Date(NOW - index * 3_600_000).toISOString(),
  lastSeenAt: new Date(NOW - index * 60_000).toISOString(),
  status: "active",
  verified: false,
  subscription: { plan: "free", status: null, invoices: [] },
  usage: { kind: "musician", template: "nocturne", blocks: 4, onboarded: true, views30: 0, clicks30: 0 },
  logins: [],
  notes: [],
  ...change,
});
const pro = (index: number, status: "active" | "trialing" = "active"): Customer =>
  customer(index, { subscription: { plan: "pro", status, source: "stripe", startedAt: new Date(NOW - index * 86_400_000).toISOString(), invoices: [] } });

beforeEach(() => {
  Object.assign(world, {
    role: "owner",
    money: true,
    search: "",
    path: "/admin",
    data: { ready: true, failed: false, customers: [customer(1), customer(2), pro(3)], viewsMeasured: false, viewsFailed: false },
    referrals: { status: "ready", queue: { verifications: [], held: [], rewards: [] } },
  } satisfies World);
});

describe.each(NAMES)("%s", (name) => {
  it("shows the room of its figures while they load, and no number", () => {
    world.data = { ...world.data, ready: false, customers: [] };
    const drawn = draw(name);
    expect(drawn).toContain("aria-busy");
    expect(drawn).not.toContain("data-kpis=");
    expect(drawn).not.toMatch(/>0</);
    expect(drawn).not.toContain("data-load-failed");
  });

  it.each(LANGS)("says that nothing could be read, never that there is nothing (%s)", (lang) => {
    world.data = { ...world.data, ready: false, failed: true, customers: [] };
    const drawn = draw(name, lang);
    expect(drawn).toContain(`${SCREENS[name].words(lang)}</h1>`);
    expect(times(drawn, "data-load-failed")).toBe(1);
    expect(drawn).not.toContain("data-kpis=");
    expect(drawn).not.toMatch(/>0</);
    for (const nothing of [FILES[lang].admin.customers.empty, FILES[lang].admin.subscriptions.empty, FILES[lang].admin.security.empty]) expect(drawn).not.toContain(nothing);
  });

  it("keeps the figures from before under a note", () => {
    world.data = { ...world.data, failed: true };
    const drawn = draw(name);
    expect(times(drawn, "data-load-failed")).toBe(1);
    expect(drawn).toContain(de.admin.customers.stale);
    if (name === "customers") expect(drawn).toContain("Kundin 1");
    else expect(drawn).toContain("data-kpis=");
  });
});

it.each([
  ["customers", "editor", de.admin.customers.noAccessTitle],
  ["security", "editor", de.admin.security.title],
  ["subscriptions", "editor", de.admin.subscriptions.title],
] as const)("%s is hidden from an %s, with its title and the way out", (name, role, title) => {
  world.role = role;
  const drawn = draw(name);
  expect(drawn).toContain(`${title}</h1>`);
  expect(drawn).toContain('href="/admin"');
  expect(drawn).not.toContain("aria-busy");
  expect(drawn).not.toContain("data-kpis=");
  expect(drawn).not.toContain("Kundin");
});

describe("customers", () => {
  const exportButton = (drawn: string) => /<button[^>]*>(?:(?!<\/button>)[\s\S])*CSV(?:(?!<\/button>)[\s\S])*<\/button>/.exec(drawn)?.[0] ?? "";

  it("keeps the search in every state, counts only what is there, and exports only a list that is whole", () => {
    const ready = draw("customers");
    expect(ready).toContain("data-customer-search");
    expect(words(ready)).toContain("3 Kunden");
    expect(exportButton(ready)).not.toMatch(/ disabled=/);
    for (const state of [{ ready: false, failed: false, customers: [] }, { ready: false, failed: true, customers: [] }, { ready: true, failed: true }]) {
      world.data = { ...world.data, customers: [customer(1)], ...state };
      const drawn = draw("customers");
      expect(drawn, JSON.stringify(state)).toContain("data-customer-search");
      expect(exportButton(drawn), JSON.stringify(state)).toMatch(/ disabled=/);
      expect(words(drawn).includes("1 Kunde "), JSON.stringify(state)).toBe(state.ready);
      expect(drawn, JSON.stringify(state)).not.toContain("Keine Kunden</");
    }
  });

  it("reads filters, order and page from the address", () => {
    world.data.customers = Array.from({ length: 30 }, (_, index) => customer(index + 1));
    world.search = "page=2";
    const second = words(draw("customers"));
    expect(second).toContain("Seite 2 von 2");
    expect(second).toContain("Kundin 26");
    expect(second).not.toContain("Kundin 25 ");
    // Past the end is the last page; words it does not know change nothing.
    world.search = "page=9&plan=gold&country=xx";
    expect(words(draw("customers"))).toContain("Seite 2 von 2");
    world.data.customers = [customer(1), pro(2), customer(3, { status: "suspended" }), customer(4, { country: "AT" })];
    for (const [search, names] of [["plan=pro", "2"], ["status=suspended", "3"], ["country=AT", "4"], ["plan=pro&country=AT", ""]] as const) {
      world.search = search;
      const drawn = words(draw("customers"));
      expect([1, 2, 3, 4].filter((index) => drawn.includes(`Kundin ${String(index)}`)).join(), search).toBe(names);
    }
  });

  it("offers revenue as a column and an order only where Linkyo takes payments and the role may see it", () => {
    world.search = "sort=revenue";
    const shown = words(draw("customers"));
    expect(shown).toContain(de.admin.customers.columns.mrr);
    expect(shown).toContain(`· ${de.admin.customers.sorts.revenue}`);
    world.money = false;
    const hidden = words(draw("customers"));
    expect(hidden).not.toContain(de.admin.customers.columns.mrr);
    expect(hidden).not.toContain("€");
    expect(hidden).not.toContain(`· ${de.admin.customers.sorts.revenue}`);
  });

  it("says once that views could not be loaded, and sorts by none", () => {
    Object.assign(world, { money: false, search: "sort=views" });
    // Without money the phone's card has room for the views, for a role that may see no billing.
    world.role = "viewer";
    world.data = { ...world.data, viewsFailed: true };
    const failed = words(draw("customers"));
    expect(times(failed, de.admin.customers.viewsFailed)).toBe(1);
    expect(failed).not.toContain(`· ${de.admin.customers.sorts.views}`);
    world.data = { ...world.data, viewsFailed: false, viewsMeasured: true };
    const measured = words(draw("customers"));
    expect(measured).not.toContain(de.admin.customers.viewsFailed);
    expect(measured).toContain(`· ${de.admin.customers.sorts.views}`);
  });
});

describe("subscriptions", () => {
  it.each(LANGS)("do not exist before Linkyo takes payments (%s)", (lang) => {
    world.money = false;
    const drawn = draw("subscriptions", lang);
    expect(drawn).toContain(`${FILES[lang].admin.subscriptions.title}</h1>`);
    expect(words(drawn).replace(/ ([.،])/g, "$1")).toContain(FILES[lang].admin.subscriptions.noPayments.replace(/<\/?bdi>/g, "").split(".")[0] ?? "");
    expect(drawn).not.toContain("€");
    expect(drawn).not.toContain("data-kpis=");
  });

  it("say that the rewards could not be read, and count nobody without them", () => {
    world.referrals.status = "error";
    for (const name of ["subscriptions", "customers"] as const) {
      const drawn = draw(name);
      expect(times(words(drawn), words(de.admin.customers.rewardsFailed)), name).toBe(1);
      expect(times(drawn, "data-load-failed"), name).toBe(1);
    }
    const line = (count: string) => de.admin.subscriptions.proForLife.replace("{count}", count);
    expect(words(draw("subscriptions"))).toContain(line("–"));
    world.referrals.status = "loading";
    expect(words(draw("subscriptions"))).toContain(line("–"));
    expect(draw("subscriptions")).not.toContain("data-load-failed");
    world.referrals.status = "ready";
    expect(words(draw("subscriptions"))).toContain(line("0"));
  });

  it("stand 25 on a page, all of them within reach", () => {
    world.data.customers = Array.from({ length: 120 }, (_, index) => pro(index + 1, index % 2 ? "active" : "trialing"));
    expect(times(draw("subscriptions"), 'href="/admin/customers/cus_')).toBe(25);
    world.search = "page=5";
    const last = draw("subscriptions");
    expect(times(last, 'href="/admin/customers/cus_')).toBe(20);
    expect(words(last)).toContain("Seite 5 von 5");
    world.search = "status=trialing&page=3";
    const trials = draw("subscriptions");
    expect(times(trials, 'href="/admin/customers/cus_')).toBe(10);
    expect(words(trials)).toContain("Seite 3 von 3");
  });
});

it("security opens the pane and the page the address names", () => {
  const login = (index: number, result: "success" | "failed") => ({ id: `l${String(index)}`, at: new Date(NOW - index * 60_000).toISOString(), result, ip: "203.0.113.7", deviceId: "d", device: { type: "desktop" as const, os: "macOS", browser: "Safari" } });
  world.data.customers = [customer(1, { logins: Array.from({ length: 60 }, (_, index) => login(index, index < 30 ? "failed" : "success")) })];
  world.search = "filter=failed&page=2";
  const failed = draw("security");
  expect(times(failed, "data-login=")).toBe(5);
  expect(words(failed)).toMatch(/26–30 von 30/);
  world.search = "filter=blocked";
  expect(words(draw("security"))).toContain(de.admin.security.noBlocked);
});

it("analytics tells views that could not be read from views nobody counts", () => {
  expect(words(draw("analytics"))).toContain(de.admin.analytics.kpi.notMeasured);
  world.data = { ...world.data, viewsFailed: true };
  const failed = words(draw("analytics"));
  expect(failed).toContain(de.admin.customers.viewsFailed);
  expect(failed).not.toContain(de.admin.analytics.kpi.notMeasured);
  expect(failed).not.toContain(words(de.admin.analytics.visitedNotMeasured));
});

describe("referrals", () => {
  const referrals = (lang: Lang = "de") => {
    world.path = "/admin/referrals";
    return html(<ReferralsScreen />, lang);
  };
  const tabs = (drawn: string) => [...drawn.matchAll(/<button[^>]*role="tab"[\s\S]*?<\/button>/g)].map(([tab]) => words(tab).trim());

  it.each(LANGS)("count only a queue that was read (%s)", (lang) => {
    const { verifications, held } = FILES[lang].admin.referrals.tabs;
    expect(tabs(referrals(lang))).toEqual([`${verifications} 0`, `${held} 0`].map((tab) => (lang === "ar" ? tab.replace("0", new Intl.NumberFormat("ar").format(0)) : tab)));
    for (const status of ["loading", "error"] as const) {
      world.referrals.status = status;
      expect(tabs(referrals(lang)), status).toEqual([verifications, held]);
    }
  });

  it("say that the queue could not be read, and open the tab the address names", () => {
    world.referrals.status = "error";
    const failed = referrals();
    expect(times(failed, "data-load-failed")).toBe(1);
    expect(failed).not.toContain(de.admin.referrals.verifications.empty);
    world.referrals.status = "ready";
    expect(referrals()).toContain(de.admin.referrals.verifications.empty);
    world.search = "tab=held";
    expect(referrals()).toContain(de.admin.referrals.held.empty);
  });
});
