import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { ActivityState } from "./activity/use-activity";
import { figuresOf } from "./customers/figures";
import type { Customer } from "./customers/model";
import type * as QueuesModule from "./queues";
import { browserDraft } from "./prepared-today.fixtures";
import { ROLE_PERMISSIONS, type ActivityEvent, type Permission, type PreparedDraft, type Role } from "./types";

/*
 * The overview while something is still read, after something could not be read, and on a Linkyo that takes no payments:
 * no figure stands for "not known", what has a deadline is seen without the customers, and "nothing is waiting" is only
 * said when everything was asked. The clicks are in e2e/admin.spec.ts and e2e/admin-phone-app.spec.ts.
 */
const NOW = Date.parse("2026-12-23T12:00:00Z");
const HOUR = 3_600_000;
const iso = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

interface World {
  payments: boolean;
  accounts: boolean;
  role: Role;
  clock: number | null;
  customers: { ready: boolean; failed: boolean; now: number; customers: Customer[]; withheld: boolean; viewsMeasured: boolean; viewsFailed: boolean };
  /** What the next range asked brings, once these figures were drawn. */
  after: World["customers"] | null;
  queues: QueuesModule.Queues;
  log: ActivityState;
  published: "loading" | "ready" | "error";
  prepared: "device" | "loading" | "failed" | "team";
  /** The team's pages could not be read again. */
  old: boolean;
  drafts: Record<string, PreparedDraft>;
}
const world = vi.hoisted(() => ({}) as World);

vi.mock("@/lib/flags", () => ({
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
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  usePathname: () => "/admin",
  useRouter: () => ({}),
}));
vi.mock("@/features/directions/poster/live-island", () => ({ useNow: () => world.clock }));
vi.mock("@/features/app/plain-screen", () => ({
  Screen: ({ title, lead, actions, children }: { title: string; lead: ReactNode; actions: ReactNode; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      <p data-lead>{lead}</p>
      {actions}
      {children}
    </div>
  ),
  Panel: ({ id, title, className, action, children }: { id: string; title: string; className?: string; action?: ReactNode; children: ReactNode }) => (
    <section data-panel={id} className={className}>
      <h2>{title}</h2>
      {action}
      {children}
    </section>
  ),
}));
vi.mock("./live", () => ({ refreshLive: () => Promise.resolve(true), withTeam: () => undefined }));
vi.mock("./session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [], drafts: world.drafts, activity: [] },
    me: { name: "Mara Team", email: "mara@example.com", role: world.role, addedAt: "" },
    role: world.role,
    prepared: world.prepared,
    preparedOld: world.old,
    can: (permission: Permission) => ROLE_PERMISSIONS[world.role].includes(permission),
  }),
}));
// The answer of the console's own question, counted here from the customers of the case.
vi.mock("./customers/queries", () => ({
  useFigures: ({ range, months }: { range: number; months: number }) => {
    const { customers, withheld, ...state } = world.customers;
    if (world.after) world.customers = world.after;
    return { ...state, busy: false, value: state.ready ? figuresOf(customers, [], NOW, range, months) : null, withheld: () => withheld };
  },
}));
vi.mock("./queues", async (importOriginal) => ({ ...(await importOriginal<typeof QueuesModule>()), useQueues: () => world.queues }));
vi.mock("./activity/use-activity", () => ({ useActivity: () => ({ ...world.log, loadMore: () => undefined, reload: () => undefined }) }));
vi.mock("./data", async (original) => ({
  ...(await original<object>()),
  usePublished: () => (world.published === "ready" ? { status: "ready", pages: [], taken: [] } : { status: world.published }),
}));
vi.mock("./system/card", () => ({ SystemCard: () => <div data-system-card /> }));
vi.mock("./client-errors", () => ({ ClientErrors: () => <div data-client-errors /> }));

const OFF = { status: "off" } as const;
const LOADING = { status: "loading" } as const;
const FAILED = { status: "failed" } as const;
const ready = <T,>(data: T) => ({ status: "ready" as const, data });
const none = (): QueuesModule.Queues => ({ orders: OFF, contracts: OFF, referrals: ready({ verifications: 0, held: 0 }), reports: ready({ open: 0, overdue: 0 }) });
const order = (due: number) => ({ id: "o1", number: "LY-1", package: "start" as const, status: "in_progress" as const, withdrawalPending: false, customer: { id: null, username: null, email: "a@example.com" }, orderedAt: iso(-90), due: iso(due), assignee: null, revisionsLeft: 1 });

const customer = (change: Partial<Customer> = {}): Customer => ({
  id: "cus_1",
  source: "live",
  name: "Lina Brandt",
  email: "lina@example.com",
  username: "lina",
  locale: "de",
  country: "DE",
  createdAt: iso(-48),
  lastSeenAt: iso(-2),
  status: "active",
  verified: false,
  subscription: { plan: "free", status: null, invoices: [] },
  usage: { kind: "musician", template: "nocturne", blocks: 1, onboarded: true, views30: 5, clicks30: 1 },
  logins: [],
  notes: [],
  ...change,
});
const onTrial = () => customer({ id: "cus_2", name: "Ole Sander", subscription: { plan: "pro", status: "trialing", source: "team", trialEndsAt: iso(20), invoices: [] } });

const read = (change: Partial<World["customers"]> = {}): World["customers"] => ({ ready: true, failed: false, now: NOW, customers: [customer()], withheld: false, viewsMeasured: false, viewsFailed: false, ...change });
const unread = (failed: boolean) => read({ ready: false, failed, now: 0, customers: [] });

// The first import compiles the screen, which takes longer than a case may on a busy machine.
beforeAll(async () => {
  await import("./overview-screen");
}, 60_000);
beforeEach(() => {
  Object.assign(world, {
    payments: false,
    accounts: true,
    role: "owner",
    clock: NOW,
    customers: read(),
    after: null,
    queues: none(),
    log: { status: "ready", events: [], more: "none", partial: null },
    published: "ready",
    prepared: "device",
    old: false,
    drafts: {},
  } satisfies World);
});

const FILES = { de, en, ar } as const;
/** The buttons for 7, 30 and 90 days. */
const ranges = (page: string) => page.includes(`aria-label="${de.admin.overview.range}"`);
type Lang = keyof typeof FILES;

/** Whether money is shown is a constant of the build: the screen is loaded anew for each kind of build. */
async function html(lang: Lang = "de"): Promise<string> {
  vi.resetModules();
  const { OverviewScreen } = await import("./overview-screen");
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      <OverviewScreen />
    </NextIntlClientProvider>,
  );
}
const text = (value: string) =>
  value
    .replace(/<svg.*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/[⁨⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const count = (value: string, part: string) => value.split(part).length - 1;
/** One panel's markup, up to its end; nothing where it is not drawn. */
const panel = (page: string, id: string) => new RegExp(`<section data-panel="${id}".*?</section>`).exec(page)?.[0] ?? "";
/** The rows under "Braucht Aufmerksamkeit", as words, with the address each leads to. */
const rows = (page: string) => [...panel(page, "attention-title").matchAll(/<li><a href="([^"]+)".*?<\/a><\/li>/g)].map(([row, href]) => `${text(row)} > ${String(href)}`);

const NOTHING = de.admin.overview.nothingWaiting;

describe("the customers could not be read", () => {
  beforeEach(() => {
    world.customers = unread(true);
  });

  it("says so once, and shows no figure of theirs", async () => {
    const page = await html();
    expect(count(page, "data-load-failed")).toBe(1);
    expect(page).not.toMatch(/ data-kpis[ =>]|data-kpis-loading/);
    expect(text(page)).not.toMatch(/€|100 %|0 %/);
    for (const gone of ["signups-title", "mrr-title", "countries-title", "devices-title", "newest-title"]) expect(panel(page, gone), gone).toBe("");
    // The rest of the page needs no customers.
    expect(page).toContain("data-system-card");
    expect(page).toContain("data-client-errors");
    expect(panel(page, "team-work-title")).not.toBe("");
  });

  it("names them under what needs a look, and does not say that nothing waits", async () => {
    const page = await html();
    expect(rows(page)).toEqual(["Kunden nicht geladen – > /admin/customers"]);
    expect(text(page)).not.toContain(NOTHING);
    expect(panel(page, "attention-title")).toContain("lg:col-span-3");
  });

  it("still shows an order that is overdue", async () => {
    world.payments = true;
    world.queues = { ...none(), orders: ready([order(-26)]), contracts: ready([]) };
    expect(rows(await html())).toEqual(["Aufträge überfällig oder in 24 Stunden fällig 1 > /admin/orders", "Kunden nicht geladen – > /admin/customers"]);
  });

  it("keeps the figures from before under a note, and names the customers all the same", async () => {
    world.customers = read({ failed: true });
    const page = await html();
    expect(page).toMatch(/ data-kpis[ =>]/);
    expect(count(page, "data-load-failed")).toBe(1);
    expect(text(page)).toContain(de.admin.customers.stale);
    expect(rows(page)).toEqual(["Kunden nicht geladen – > /admin/customers"]);
  });

  it("leaves the way back to the other ranges once there were figures, never after a first failure", async () => {
    expect(ranges(await html())).toBe(false);
    world.customers = read();
    world.after = unread(true);
    const page = await html();
    expect(ranges(page)).toBe(true);
    expect(count(page, "data-load-failed")).toBe(1);
    expect(page).not.toMatch(/ data-kpis[ =>]/);
  });

  it.each(["en", "ar"] as const)("reads in %s", async (lang) => {
    const page = await html(lang);
    expect(rows(page)).toEqual([`${FILES[lang].admin.nav.customers} ${FILES[lang].admin.overview.queueFailed} – > /admin/customers`]);
    expect(text(page)).not.toMatch(/[{}]|bdi/);
  });
});

describe("while something is read", () => {
  it("shows the labels of the figures, no number, and the shape of the panels made of customers", async () => {
    world.customers = unread(false);
    const page = await html();
    expect(page).toContain("data-kpis-loading");
    expect(page).not.toMatch(/ data-kpis[ =>]/);
    expect(page).not.toContain("data-load-failed");
    expect(text(page)).toContain(de.admin.overview.kpi.active);
    expect(panel(page, "signups-title")).not.toMatch(/role="slider"/);
    expect(panel(page, "newest-title")).not.toContain("/admin/customers/");
    for (const gone of ["mrr-title", "countries-title", "devices-title"]) expect(panel(page, gone), gone).toBe("");
  });

  it("shows an overdue order at once, and never that nothing waits", async () => {
    world.payments = true;
    world.customers = unread(false);
    world.queues = { ...none(), orders: ready([order(-26)]), contracts: LOADING };
    const page = await html();
    expect(rows(page)).toEqual(["Aufträge überfällig oder in 24 Stunden fällig 1 > /admin/orders"]);
    expect(panel(page, "attention-title")).toMatch(/<ul[^>]*aria-busy="true"/);
    expect(text(page)).not.toContain(NOTHING);
  });

  it("counts no deadline before this browser's clock is known", async () => {
    world.payments = true;
    world.clock = null;
    world.queues = { ...none(), orders: ready([order(-26)]), contracts: ready([]) };
    const page = await html();
    expect(rows(page)).toEqual([]);
    expect(panel(page, "attention-title")).toMatch(/<ul[^>]*aria-busy="true"/);
    expect(text(page)).not.toContain(NOTHING);
  });

  it("holds the place of the rows while none is there yet", async () => {
    world.queues = { ...none(), reports: LOADING };
    const attention = panel(await html(), "attention-title");
    expect(attention).toContain("data-needs-look");
    expect(count(attention, "bg-skeleton")).toBe(2);
    expect(text(attention)).toBe(de.admin.overview.attention);
  });
});

describe("what needs a look", () => {
  it("lists only what waits: with nothing, a sentence", async () => {
    const page = await html();
    expect(rows(page)).toEqual([]);
    expect(text(panel(page, "attention-title"))).toBe(`${de.admin.overview.attention} ${NOTHING}`);
  });

  it("marks what is late, and a queue that could not be read, without a colour of its own", async () => {
    world.queues = { ...none(), reports: ready({ open: 2, overdue: 1 }), referrals: FAILED };
    const page = await html();
    expect(rows(page)).toEqual(["Offene Meldungen 2 > /admin/reports", "Verifizierungen und Einladungen zu prüfen nicht geladen – > /admin/referrals"]);
    const [late, failed] = panel(page, "attention-title").split("<li>").slice(1);
    expect(late).toContain("bg-danger-subtle");
    expect(failed).not.toMatch(/bg-(danger|warning)-subtle/);
    expect(text(page)).not.toContain(NOTHING);
  });

  it("counts what the badges of the navigation count: held invites too, and orders that are not due yet", async () => {
    world.payments = true;
    world.queues = { ...none(), orders: ready([order(200), order(300)]), contracts: ready([]), referrals: ready({ verifications: 1, held: 2 }) };
    expect(rows(await html())).toEqual(["Offene Aufträge 2 > /admin/orders", "Verifizierungen und Einladungen zu prüfen 3 > /admin/referrals"]);
    // Only invites: straight to their tab, the first one would be empty.
    world.queues = { ...none(), referrals: ready({ verifications: 0, held: 2 }) };
    expect(rows(await html())).toEqual(["Verifizierungen und Einladungen zu prüfen 2 > /admin/referrals?tab=held"]);
  });

  it("offers to read again what failed, only then", async () => {
    const again = (page: string) => text(panel(page, "attention-title")).includes(de.app.crash.retry);
    expect(again(await html())).toBe(false);
    world.queues = { ...none(), reports: FAILED };
    expect(again(await html())).toBe(true);
  });

  it("is no panel for a role nothing can wait for, and sign-ups take the row", async () => {
    world.role = "editor";
    world.queues = { ...none(), referrals: OFF, reports: OFF };
    const page = await html();
    expect(panel(page, "attention-title")).toBe("");
    expect(panel(page, "signups-title")).toContain("lg:col-span-3");
    expect(panel(page, "newest-title")).toBe("");
  });

  it("shows an owner who looks on as an editor what an editor is shown, though the whole answer is there", async () => {
    world.payments = true;
    world.customers = read({ customers: [customer(), onTrial(), customer({ id: "cus_3", name: "Ida Wolf", status: "suspended" })], viewsMeasured: true });
    expect(panel(await html(), "newest-title")).toContain("/admin/customers/cus_1");
    world.role = "editor";
    world.queues = { orders: OFF, contracts: OFF, referrals: OFF, reports: OFF };
    const page = await html();
    expect(page).toMatch(/ data-kpis[ =>]/);
    expect(text(page)).not.toMatch(/€|Umsatz|MRR|Zahlende|Lina|Ole/);
    for (const gone of ["attention-title", "mrr-title", "newest-title"]) expect(panel(page, gone), gone).toBe("");
    expect(page).not.toContain("/admin/customers/");
  });

  it("holds the queues of a role whose figures the database keeps back, and no row for the customers", async () => {
    world.role = "editor";
    world.payments = true;
    world.customers = { ...unread(false), ready: true, now: NOW, withheld: true };
    world.queues = { orders: ready([order(2)]), contracts: OFF, referrals: OFF, reports: OFF };
    const page = await html();
    expect(page).toContain("data-figures-withheld");
    expect(rows(page)).toEqual(["Aufträge überfällig oder in 24 Stunden fällig 1 > /admin/orders"]);
    expect(panel(page, "signups-title")).toBe("");
  });
});

describe("where Linkyo takes no payments", () => {
  it("shows an owner no money, and the trials the team gave", async () => {
    world.customers = read({ customers: [customer(), onTrial()] });
    const page = await html();
    expect(page).toMatch(/ data-kpis[ =>]/);
    expect(text(page)).not.toMatch(/€|Umsatz|MRR|Zahlende/);
    expect(page).not.toContain("data-revenue-orders");
    expect(text(/<p data-lead.*?<\/p>/.exec(page)?.[0] ?? "")).toBe(de.admin.overview.leadPlain);
    expect(rows(page)).toEqual(["Testphasen enden in 3 Tagen 1 > /admin/customers?status=trialing"]);
    // Three tiles fill their row on a laptop, and countries and devices theirs.
    expect(page).toMatch(/<dl data-kpis="true" class="[^"]*lg:[^"]*,30%/);
    expect(page.match(/<dt/g)?.length).toBe(3 + 3);
    expect(panel(page, "mrr-title")).toBe("");
  });

  it("shows views as soon as they are counted, and a failed count as a failure", async () => {
    world.customers = read({ viewsMeasured: true });
    const counted = await html();
    expect(text(counted)).toContain(`${de.admin.overview.kpi.views} 5 `);
    expect(counted).toMatch(/<dl data-kpis="true" class="[^"]*lg:[^"]*,22%/);
    world.customers = read({ viewsFailed: true });
    expect(text(await html())).toContain(`${de.admin.overview.kpi.views} – ${de.admin.customers.viewsFailed}`);
  });

  it("shows the five money tiles once it does", async () => {
    world.payments = true;
    world.customers = read({ customers: [customer(), onTrial()] });
    const page = await html();
    for (const tile of ["revenue", "paying"] as const) expect(text(page)).toContain(de.admin.overview.kpi[tile]);
    expect(page).toContain('data-revenue-orders="loading"');
    expect(page.match(/<dt/g)?.length).toBe(8 + 3);
    expect(page).toMatch(/<dl data-kpis="true" class="[^"]*lg:[^"]*,22%/);
    expect(panel(page, "mrr-title")).not.toBe("");
    expect(rows(page)).toEqual(["Testphasen enden in 3 Tagen 1 > /admin/subscriptions?status=trialing"]);
  });
});

describe("the demo", () => {
  it("keeps its sample money, nine tiles in rows of three", async () => {
    world.accounts = false;
    world.customers = read({ viewsMeasured: true });
    const page = await html();
    expect(page.match(/<dt/g)?.length).toBe(9 + 3);
    expect(page).toMatch(/<dl data-kpis="true" class="[^"]*lg:[^"]*,30%/);
    expect(text(/<p data-lead.*?<\/p>/.exec(page)?.[0] ?? "")).toBe(de.admin.overview.lead);
  });
});

describe("the team's latest work", () => {
  const entry: ActivityEvent = { id: "1", at: iso(-3), actor: "mara@example.com", action: "customer.note", target: "lina" };
  const work = async () => panel(await html(), "team-work-title");

  it("is said to be on its way, not readable, empty or there", async () => {
    world.log = { status: "loading", events: [], more: "none", partial: null };
    expect(count(await work(), "bg-skeleton")).toBe(3);
    world.log = { ...world.log, status: "failed" };
    const failed = await work();
    expect(failed).toContain("data-load-failed");
    expect(text(failed)).not.toContain(de.admin.overview.noActivity);
    world.log = { ...world.log, status: "ready" };
    expect(text(await work())).toContain(de.admin.overview.noActivity);
    world.log = { ...world.log, events: Array.from({ length: 6 }, (_, index) => ({ ...entry, id: String(index) })) };
    const there = await work();
    expect(count(there, "<time")).toBe(4);
    expect(text(there)).toContain("vor 3 Std.");
  });

  it("takes its time from this browser while the customers are not there", async () => {
    world.customers = unread(true);
    world.log = { ...world.log, events: [entry] };
    expect(text(await work())).toContain("vor 3 Std.");
  });

  it("says that drafts are those on this device", async () => {
    expect(text(await work())).toContain(de.admin.overview.draftsHere);
  });

  it("counts the team's pages where the database has them, and says nothing about this device", async () => {
    const server = { version: 1, read: 1, whole: false, changed: true, online: null, invites: [] };
    const online = { at: iso(-3), by: null, username: "nova" };
    world.prepared = "team";
    world.drafts = {
      "mira-k7": { ...browserDraft, server },
      "nova-k2": { ...browserDraft, slug: "nova-k2", status: "draft", server: { ...server, online } },
      "lina-k3": { ...browserDraft, slug: "lina-k3", status: "draft", server: { ...server, changed: false, online } },
    };
    const drawn = text(await work());
    expect(drawn).not.toContain(de.admin.overview.draftsHere);
    // Online are two, one of them with changes that are not; that one is a draft as well.
    expect(drawn).toContain(`${de.admin.overview.published} 2 ${de.admin.overview.ready} 1 ${de.admin.overview.drafts} 1`);
  });

  it("says that the numbers are from before when the team's pages could not be read again", async () => {
    world.prepared = "team";
    expect(text(await work())).not.toContain(de.admin.team.stale);
    world.old = true;
    expect(text(await work())).toContain(`${de.admin.overview.drafts} 0 ${de.admin.team.stale}`);
  });

  it("counts nothing before the team's pages are read, or when they cannot be", async () => {
    world.drafts = { "mira-k7": browserDraft };
    for (const [prepared, sign] of [["loading", "…"], ["failed", "–"]] as const) {
      world.prepared = prepared;
      const drawn = text(await work());
      expect(drawn).toContain(`${de.admin.overview.published} ${sign} ${de.admin.overview.ready} ${sign} ${de.admin.overview.drafts} ${sign}`);
    }
  });
});
