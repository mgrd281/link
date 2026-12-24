import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { LiveTeam } from "./live";
import { browserDraft, codeCopy } from "./prepared-today.fixtures";
import type { Prepared } from "./prepared/store";

/*
 * The gate in front of the console on real accounts: what it shows for each answer to "is this account on the team",
 * and that a failure to ask is never "Kein Zugang". A static render runs no effect; the gate's one effect, which asks for
 * the account's team, is run here by hand, and its question is answered at once (`asked`) or never.
 */
const world = vi.hoisted((): { team: unknown; account: unknown; answers: boolean; ran: boolean; asked: string[]; path: string; pages: Prepared; wanted: boolean[] } => ({
  team: { status: "loading" },
  account: null,
  answers: true,
  ran: false,
  asked: [],
  path: "/admin",
  pages: { status: "loading" },
  wanted: [],
}));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  // The gate's own: the only effect here that hangs on the account's id alone.
  useEffect: (effect: () => void, deps?: readonly unknown[]) => {
    if (world.ran || deps?.length !== 1 || deps[0] !== "u1") return;
    world.ran = true;
    effect();
  },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "http://127.0.0.1:9", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children: ReactElement }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  usePathname: () => world.path,
  useRouter: () => ({ replace: () => undefined }),
}));
vi.mock("@/features/account/store", () => ({
  accountStore: { logOut: () => undefined, reload: () => Promise.resolve() },
  useAccount: () => world.account,
}));
vi.mock("@/features/app/brand-splash", () => ({ BrandSplash: () => <i>splash</i> }));
const question = (name: string) => (account?: string) => {
  world.asked.push(account === undefined ? name : `${name} ${account}`);
  const then = (done: () => void) => {
    if (world.answers) done();
  };
  return { then };
};
vi.mock("./live", () => ({ refreshLive: question("refreshLive"), readTeamFor: question("readTeamFor"), liveTeam: () => world.team, useLiveTeam: () => world.team, withTeam: (store: object) => store }));
vi.mock("./store", () => ({ adminStore: {}, useAdminDb: () => ({ version: 1, members: [], drafts: { nizar: codeCopy }, activity: [] }) }));
vi.mock("./prepared/pages", () => ({
  usePrepared: (wanted: boolean) => {
    world.wanted.push(wanted);
    return world.pages;
  },
}));

const { AdminGate, answerFor, useAdmin } = await import("./session");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
const ELKE = { id: "u1", email: "elke@example.com", name: "Elke", role: "owner", addedAt: "2026-11-01T00:00:00Z" } as const;
const READY: LiveTeam = { status: "ready", account: "u1", me: ELKE, permissions: [], mfa: null, members: [ELKE], membersFailed: false };

const SIGNED_IN = { status: "signedIn", account: { id: "u1", email: "elke@example.com", username: "elke" } };

function Console() {
  const { me, membersFailed } = useAdmin();
  return (
    <p>
      {me.name}, {membersFailed ? "old list" : "whole list"}
    </p>
  );
}
/** What a screen under the gate hears of the prepared pages. */
const hear = vi.fn<(said: Pick<ReturnType<typeof useAdmin>, "prepared" | "db">) => void>();
const heard = () => hear.mock.lastCall?.[0];
function Listener() {
  const { prepared, db } = useAdmin();
  hear({ prepared, db });
  return null;
}
const draw = (team: LiveTeam, lang: (typeof LANGS)[number] = "de") => {
  world.team = team;
  world.ran = false;
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <AdminGate>
        <Console />
        <Listener />
      </AdminGate>
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");
};

beforeEach(() => {
  world.team = { status: "loading" };
  world.account = SIGNED_IN;
  Object.assign(world, { answers: true, asked: [], path: "/admin", pages: { status: "loading" }, wanted: [] });
  hear.mockReset();
});

describe("the gate of the console with real accounts", () => {
  it("asks for this account's team, and for nothing else beside it", () => {
    draw(READY);
    expect(world.asked).toEqual(["readTeamFor u1"]);
  });

  it("says no \"no\" and no failure before this account was asked for: that answer may be another's, or is asked for again", () => {
    for (const status of ["none", "failed"] as const) {
      expect([answerFor({ status }, "u1", "u9"), answerFor({ status }, "u1", null), answerFor({ status }, "u1", "u1")]).toEqual(["loading", "loading", status]);
    }
  });

  it("opens at once with this account's team, but waits for a list that did not come: it is asked for again", () => {
    const listFailed: LiveTeam = { ...READY, membersFailed: true };
    expect([answerFor(READY, "u1", null), answerFor(READY, "u1", "u9"), answerFor(READY, "u1", "u1")]).toEqual(["ready", "ready", "ready"]);
    expect([answerFor(listFailed, "u1", null), answerFor(listFailed, "u1", "u9"), answerFor(listFailed, "u1", "u1")]).toEqual(["loading", "loading", "ready"]);
  });

  it("a first read that failed is not on the screen while the second one is on its way", () => {
    world.answers = false;
    expect(draw({ status: "failed" })).toBe("<i>splash</i>");
    expect(draw({ status: "none" })).toBe("<i>splash</i>");
    expect(draw({ ...READY, membersFailed: true })).toBe("<i>splash</i>");
    expect(draw(READY)).toContain("<p>Elke, whole list</p>");
  });

  it.each(LANGS)("says that it could not load, with the way to try again and the way back (%s)", (lang) => {
    const html = draw({ status: "failed" }, lang);
    const { crash } = FILES[lang].app;
    const { gate } = FILES[lang].admin;
    expect(html).toContain("data-load-failed");
    for (const words of [crash.title, crash.body, crash.retry, gate.backToApp]) expect(html).toContain(words);
    expect(html).toMatch(/<a href="\/app"/);
    expect(html).not.toContain(gate.noAccessTitle);
    // The heading takes the focus; an alert on top of it would say everything twice.
    expect(html).toMatch(/<h1[^>]* tabindex="-1"/);
    expect(html).not.toContain('role="alert"');
  });

  it("says \"no access\" only to an account the database answered is not on the team", () => {
    const html = draw({ status: "none" });
    expect(html).toContain(de.admin.gate.noAccessTitle);
    expect(html).not.toContain("data-load-failed");
  });

  it("shows the splash while it asks, and while the answer is still another account's", () => {
    expect(draw({ status: "loading" })).toBe("<i>splash</i>");
    world.answers = false;
    expect(draw({ ...READY, account: "u9" })).toBe("<i>splash</i>");
  });

  it("does not stay on the splash for ever when the new account's answer never came", () => {
    const other: LiveTeam = { ...READY, account: "u9" };
    expect([answerFor(other, "u1", null), answerFor(other, "u1", "u9"), answerFor(other, "u1", "u1")]).toEqual(["loading", "loading", "failed"]);
    // Everything else is said as it was answered.
    for (const team of [READY, { status: "none" }, { status: "failed" }, { status: "loading" }] as const satisfies LiveTeam[]) expect(answerFor(team, "u1", "u1")).toBe(team.status);
  });

  it.each(LANGS)("an account that could not be read: the way to read it again, and nobody is sent to the sign-in (%s)", (lang) => {
    world.account = { status: "loading", failed: true };
    const html = draw({ status: "loading" }, lang);
    const { crash } = FILES[lang].app;
    expect(html).toContain("data-load-failed");
    for (const words of [crash.title, crash.body, crash.retry]) expect(html).toContain(words);
    world.account = { status: "loading" };
    expect(draw({ status: "loading" }, lang)).toBe("<i>splash</i>");
  });

  it("opens the console, which hears whether the team's list is whole", () => {
    expect(draw(READY)).toContain("<p>Elke, whole list</p>");
    expect(draw({ ...READY, membersFailed: true })).toContain("<p>Elke, old list</p>");
  });
});

describe("the prepared pages under the gate", () => {
  const teamPage = { ...browserDraft, server: { version: 1, read: 1, whole: false, changed: true, online: null, invites: [] } };

  it("are read on the screens that show them, and nowhere else", () => {
    const asked = (path: string) => {
      world.path = path;
      world.wanted = [];
      draw(READY);
      return world.wanted;
    };
    for (const path of ["/admin", "/admin/creators", "/admin/creators/mira-k7", "/admin/preview/mira-k7", "/admin/activity"]) expect(asked(path), path).toEqual([true]);
    for (const path of ["/admin/customers", "/admin/orders/1", "/admin/creatorship", "/admin/team"]) expect(asked(path), path).toEqual([false]);
    // Nobody who is not on the team yet asks at all.
    world.wanted = [];
    draw({ status: "none" });
    expect(world.wanted).toEqual([]);
  });

  it("are the team's beside those of this browser", () => {
    world.pages = { status: "team", pages: { "mira-k7": teamPage } };
    draw(READY);
    expect(heard()).toMatchObject({ prepared: "team", db: { drafts: { nizar: codeCopy, "mira-k7": teamPage } } });
  });

  it("stay those of this browser in a database that has none yet, and are not called missing before the answer", () => {
    for (const [status, prepared] of [["missing", "device"], ["loading", "loading"], ["failed", "failed"]] as const) {
      world.pages = { status };
      draw(READY);
      expect(heard(), status).toMatchObject({ prepared });
      expect(Object.keys(heard()?.db.drafts ?? {})).toEqual(["nizar"]);
    }
  });
});
