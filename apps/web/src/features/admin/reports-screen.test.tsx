import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LoadStatus } from "@/features/moderation/team";
import type { YearCounts } from "@/features/moderation/types";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { ROLE_PERMISSIONS, type Permission, type Role } from "./types";

/*
 * The team's queue of reports as it is drawn: the open tab out of the address, and a queue or a year that could not be
 * read is said to be so, never left out or shown as empty. Decisions are in e2e/reports-app.spec.ts.
 */
interface World {
  role: Role;
  search: string;
  open: LoadStatus;
  decided: LoadStatus;
  year: { status: LoadStatus; counts: YearCounts | null };
}
const world = vi.hoisted(() => ({}) as World);

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(world.search) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>, usePathname: () => "/admin/reports" }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("./live", () => ({ refreshLive: () => Promise.resolve(true), withTeam: <T,>(store: T) => store }));
vi.mock("./session", () => ({
  useAdmin: () => ({ me: { email: "mara@example.com" }, can: (permission: Permission) => ROLE_PERMISSIONS[world.role].includes(permission) }),
}));
vi.mock("./bookings/cancel-future", () => ({ useCancelFuture: () => ({ field: null, counting: false }) }));
vi.mock("@/features/moderation/team", () => ({
  moderationTeam: {},
  useReports: (state: "open" | "decided") => ({ status: world[state], reports: [], reload: () => undefined }),
  useYearCounts: () => ({ ...world.year, reload: () => undefined }),
  useModerationTarget: () => ({ status: "unavailable", target: null, reload: () => undefined }),
}));

const { ReportsScreen } = await import("./reports-screen");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;

function draw(lang: (typeof LANGS)[number] = "de"): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      <ReportsScreen />
    </NextIntlClientProvider>,
  )
    .replaceAll("&#x27;", "'")
    .replace(/[⁨⁩]/g, "");
}
/** The panel of the year's figures, "" when it is not there. */
const yearPanel = (html: string) => /<section aria-labelledby="reports-year"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
const title = (lang: (typeof LANGS)[number], year: number) => FILES[lang].admin.reports.year.title.replace("{year}", String(year)).replace(/<\/?bdi>/g, "");
const COUNTS: YearCounts = { year: 2025, received: 7, byCategory: {}, byAction: { dismiss: 3 }, byGround: {}, fromReports: 3, lifted: 0, medianHours: null, openNow: 4 };

beforeEach(() => {
  Object.assign(world, { role: "owner", search: "", open: "ready", decided: "ready", year: { status: "ready", counts: COUNTS } } satisfies World);
});

describe("the year's figures", () => {
  it.each(LANGS)("say that they could not be read, under this year's title (%s)", (lang) => {
    world.year = { status: "error", counts: null };
    const panel = yearPanel(draw(lang));
    expect(panel).toContain(title(lang, new Date().getFullYear()));
    expect(panel).toContain("data-load-failed");
    expect(panel).not.toContain("<dl");
  });

  it("hold their place while they load, without a number", () => {
    world.year = { status: "loading", counts: null };
    const panel = yearPanel(draw());
    expect(panel).toContain(title("de", new Date().getFullYear()));
    expect(panel).toContain("aria-busy");
    expect(panel).not.toContain("<dl");
    expect(panel).not.toContain("data-load-failed");
  });

  it("carry the year the database counted", () => {
    const panel = yearPanel(draw());
    expect(panel).toContain(title("de", 2025));
    expect(panel).toContain(">7</dd>");
  });

  it("are not there on a database that does not know them", () => {
    world.year = { status: "unavailable", counts: null };
    expect(yearPanel(draw())).toBe("");
  });
});

describe("the queue", () => {
  it("says that it could not be read, and counts nothing", () => {
    world.open = "error";
    const html = draw().replace(yearPanel(draw()), "");
    expect(html).toContain("data-load-failed");
    expect(html).toContain(de.admin.reports.loadFailed);
    expect(html).toContain(de.app.crash.retry);
    expect(html).not.toContain(de.admin.reports.empty.open);
    expect(html).not.toMatch(/tabular-nums[^>]*>0</);
  });

  it("opens the tab the address names", () => {
    expect(draw()).toContain(de.admin.reports.empty.open);
    world.search = "tab=decided";
    expect(draw()).toContain(de.admin.reports.empty.decided);
    world.search = "tab=nonsense";
    expect(draw()).toContain(de.admin.reports.empty.open);
  });

  it.each(["editor", "viewer"] as const)("is hidden from an %s, with the reason and the way out", (role) => {
    world.role = role;
    const html = draw();
    expect(html).toContain(`${de.admin.reports.title}</h1>`);
    expect(html).toContain(de.admin.reports.hidden);
    expect(html).toContain('href="/admin"');
    expect(html).not.toContain("role=\"tablist\"");
  });
});
