import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { Activity } from "./activity/use-activity";
import type { ActivityEvent, Permission, Role } from "./types";

/*
 * The Activity screen for each answer the log can give: a failure is never "Noch keine Einträge", and "Das ist der ganze
 * Verlauf" stands only under the whole log. What a press does is in e2e/admin-team-app.spec.ts and, with real accounts,
 * in e2e/admin-team-failures-app.spec.ts.
 */
const NOW = Date.parse("2026-12-24T12:00:00Z");
interface World {
  log: unknown;
  wishes: unknown[];
  query: string;
  text: string;
  role: Role;
  accounts: boolean;
  bookings: boolean;
  membersFailed: boolean;
  prepared: "device" | "team";
}
const world = vi.hoisted((): World => ({ log: {}, wishes: [], query: "", text: "", role: "owner", accounts: true, bookings: false, membersFailed: false, prepared: "device" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(world.query) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>, usePathname: () => "/admin/activity", useRouter: () => ({}) }));
vi.mock("@/features/directions/poster/live-island", () => ({ useNow: () => NOW }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return world.accounts;
  },
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return world.bookings;
  },
}));
vi.mock("./live", () => ({ withTeam: (store: object) => store }));
vi.mock("./url-state", async (importOriginal) => ({ ...(await importOriginal<object>()), useSearchText: () => [world.text, () => undefined] }));
vi.mock("./activity/use-activity", () => ({
  useActivity: (wish: unknown) => {
    world.wishes.push(wish);
    return world.log;
  },
}));
vi.mock("./session", async () => {
  const { can } = await import("./types");
  return { useAdmin: () => ({ db: { members: [{ email: "mara@example.com", name: "Mara" }] }, membersFailed: world.membersFailed, prepared: world.prepared, can: (permission: Permission) => can(world.role, permission) }) };
});

const { ActivityScreen } = await import("./activity-screen");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];
const event = (id: string, at: string, change: Partial<ActivityEvent> = {}): ActivityEvent => ({ id, at, actor: "mara@example.com", action: "customer.note", target: `cust-${id}`, targetId: null, ...change });
const EVENTS = [event("3", "2026-12-24T10:00:00Z"), event("2", "2026-12-24T09:00:00Z"), event("1", "2026-12-23T09:00:00Z")];
const log = (change: Partial<Activity>): Activity => ({ status: "ready", events: EVENTS, more: "none", partial: null, loadMore: () => undefined, reload: () => undefined, ...change });

const draw = (lang: Lang = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      <ActivityScreen />
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");
const plain = (text: string) => text.replace(/<\/?bdi>/g, "");
const status = (markup: string) => /<p role="status"[^>]*>(.*?)<\/p>/.exec(markup)?.[1];

beforeEach(() => {
  Object.assign(world, { log: log({}), wishes: [], query: "", text: "", role: "owner", accounts: true, bookings: false, membersFailed: false, prepared: "device" });
});

describe("the activity log on its screen", () => {
  it("shows the day's entries in one card, how many there are, and that this is all", () => {
    const drawn = draw();
    expect(drawn.match(/<section/g)).toHaveLength(2);
    expect(drawn.match(/<time/g)).toHaveLength(3);
    expect(status(drawn)).toBe("3 Einträge angezeigt");
    expect(drawn).toContain(de.admin.activity.end);
    expect(drawn).not.toContain(de.admin.activity.more);
    expect(drawn).toContain(de.admin.activity.noteReal);
    expect(drawn).not.toContain(de.admin.activity.note);
  });

  it("names the year of a day that is not in this one: the log reaches back as far as the team does", () => {
    world.log = log({ events: [...EVENTS, event("0", "2025-12-24T09:00:00Z")] });
    const days = [...draw().matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, day]) => day);
    expect(days).toEqual(["Donnerstag, 24. Dezember", "Mittwoch, 23. Dezember", "Mittwoch, 24. Dezember 2025"]);
  });

  it("while it is read: four lines on their way, nothing about how many", () => {
    world.log = log({ status: "loading", events: [] });
    const drawn = draw();
    expect(drawn).toContain('aria-busy="true"');
    expect(status(drawn)).toBe("");
    for (const gone of [de.admin.activity.empty, de.admin.activity.end, de.admin.activity.more]) expect(drawn).not.toContain(gone);
  });

  it.each(LANGS)("says that it could not be read, never that there are no entries (%s)", (lang) => {
    world.log = log({ status: "failed", events: [] });
    const drawn = draw(lang);
    const words = FILES[lang].admin.activity;
    expect(drawn).toContain("data-load-failed");
    expect(status(drawn)).toBe("");
    for (const gone of [words.empty, words.noMatch, words.end]) expect(drawn).not.toContain(gone);
  });

  it("an empty log, and one with nothing for what was chosen or typed", () => {
    const words = de.admin.activity;
    world.log = log({ events: [] });
    expect(draw()).toContain(words.empty);
    expect(draw()).not.toContain(words.end);
    for (const [query, text] of [["kind=money", ""], ["q=1", "mila"]] as const) {
      Object.assign(world, { query, text });
      expect(draw(), query).toContain(words.noMatch);
      expect(draw(), query).not.toContain(words.empty);
      expect(draw(), query).not.toContain(words.endFiltered);
      expect(status(draw())).toBe("0 Einträge angezeigt");
    }
    // Nothing on the pages so far is for this role to read ("Ansehen als"), and there are more: not empty yet.
    world.log = log({ events: [], more: "yes" });
    expect(draw()).not.toContain(words.noMatch);
    expect(draw()).toContain(words.more);
  });

  it.each(LANGS)("the next page: a button, one that works, a failure in its place, the last sentence (%s)", (lang) => {
    const words = FILES[lang].admin.activity;
    world.log = log({ more: "yes" });
    expect(draw(lang)).toContain(`>${words.more}<`);
    expect(draw(lang)).not.toContain(words.end);
    world.log = log({ more: "loading" });
    expect(draw(lang)).toMatch(new RegExp(`aria-busy="true"[^>]*data-loading=""[^>]*>.*${words.more}`));
    world.log = log({ more: "failed" });
    expect(draw(lang)).toContain("data-load-failed");
    expect(draw(lang)).toContain("cust-1");
    expect(draw(lang)).not.toContain(`>${words.more}<`);
    // The view stands there, and nobody read it again: only the older entries did not come.
    expect(draw(lang)).toContain(words.moreFailed);
    for (const other of [FILES[lang].app.crash.title, words.stale]) expect(draw(lang)).not.toContain(other);
    world.log = log({});
    expect(draw(lang)).toContain(words.end);
    world.query = "kind=customers";
    expect(draw(lang)).toContain(words.endFiltered);
    expect(draw(lang)).not.toContain(words.end);
  });

  it.each(LANGS)("a database that gives only its newest entries: says how many, and not that this is all (%s)", (lang) => {
    const words = FILES[lang].admin.activity;
    world.log = log({ partial: 300 });
    const drawn = plain(draw(lang));
    expect(drawn).toContain(words.notePartial.replace("{count}", "300"));
    expect(drawn).toContain(words.noteReal);
    expect(drawn).not.toContain(words.end);
  });

  it.each(LANGS)("entries from before stay on the screen and are said to be from before (%s)", (lang) => {
    expect(draw(lang)).not.toContain(FILES[lang].admin.activity.stale);
    world.log = log({ old: true });
    const drawn = draw(lang);
    expect(drawn).toContain(FILES[lang].admin.activity.stale);
    expect(drawn).toContain("data-load-failed");
    expect(drawn).toContain("cust-1");
  });

  it.each(LANGS)("a search while the team's list is missing: says that no name is found, only then (%s)", (lang) => {
    const words = FILES[lang].admin.activity;
    world.membersFailed = true;
    expect(draw(lang)).not.toContain(words.namesFailed);
    Object.assign(world, { query: "q=1", text: "mara", log: log({ events: [] }) });
    expect(draw(lang)).toContain(words.namesFailed);
    world.membersFailed = false;
    expect(draw(lang)).not.toContain(words.namesFailed);
  });

  it("an address in an Arabic log is read from left to right", () => {
    world.log = log({ events: [event("9", "2026-12-24T10:00:00Z", { action: "ip.block", target: "2001:db8::17" })] });
    expect(draw("ar")).toContain('<bdi dir="ltr">2001:db8::17</bdi>');
  });

  it("the demo keeps the note that is true there", () => {
    world.accounts = false;
    expect(draw()).toContain(de.admin.activity.note);
    expect(draw()).not.toContain(de.admin.activity.noteReal);
  });

  it.each(LANGS)("says since when changes to prepared pages stand here, once the team has them together (%s)", (lang) => {
    world.prepared = "team";
    const drawn = plain(draw(lang));
    expect(drawn).toContain(plain(FILES[lang].admin.activity.noteTeam));
    expect(drawn).not.toContain(plain(FILES[lang].admin.activity.noteReal));
  });
});

describe("the filter in the address", () => {
  const segments = (markup: string) => [...markup.matchAll(/<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*><span[^>]*>|<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*>([^<]*)/g)].map((match) => match[3]);

  it("asks the log for what the address says", () => {
    world.query = "kind=money&q=1";
    world.text = " mila ";
    draw();
    expect(world.wishes).toEqual([{ kinds: ["customer.plan", "customer.trial", "customer.cancel", "customer.resume", "customer.refund", "order.%", "withdrawal.%", "cancellation.%"], search: " mila " }]);
  });

  it("a kind that does not exist is every kind", () => {
    world.query = "kind=everything";
    draw();
    expect(world.wishes).toEqual([{ kinds: [], search: "" }]);
  });

  it("offers bookings only where Linkyo has them and the role sees them; their address then shows everything", () => {
    const words = de.admin.activity.filters;
    const all = [words.all, words.customers, words.money, words.pages, words.moderation, words.bookings, words.team, words.system];
    const without = all.filter((label) => label !== words.bookings);
    expect(segments(draw())).toEqual(without);
    world.bookings = true;
    expect(segments(draw())).toEqual(all);
    Object.assign(world, { role: "editor", query: "kind=bookings", wishes: [] });
    expect(segments(draw())).toEqual(without);
    expect(world.wishes).toEqual([{ kinds: [], search: "" }]);
  });
});
