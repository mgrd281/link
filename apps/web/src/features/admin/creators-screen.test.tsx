// The list and the sheet for a new page as they are while prepared pages live in this browser (H3.4, contract 6.2): the
// snapshot was drawn before the server-backed pages were built. With no migration they must stay exactly this.
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { browserDraft, codeCopy, codePage } from "./prepared-today.fixtures";
import { ROLE_PERMISSIONS, type Permission, type PreparedDraft, type Role } from "./types";

interface World {
  prepared: "device" | "loading" | "failed" | "team";
  /** The team's list could not be read again. */
  old: boolean;
  drafts: Record<string, PreparedDraft>;
  role: Role;
  published: "loading" | "ready" | "error";
  /** Pages whose last change is not stored. */
  unsaved: string[];
}
const world = vi.hoisted(() => ({}) as World);

vi.mock("@linkyo/ui", async (original) => ({
  ...(await original<object>()),
  // Closed, a sheet draws nothing on the server: its fields are part of what must not change.
  Sheet: ({ title, description, footer, children }: { title: string; description?: string; footer?: ReactNode; children: ReactNode }) => (
    <div data-sheet={title}>
      <p>{description}</p>
      {children}
      {footer}
    </div>
  ),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  usePathname: () => "/admin/creators",
  useRouter: () => ({}),
}));
vi.mock("@/features/directions/poster/live-island", () => ({ useNow: () => Date.parse("2026-12-24T12:00:00Z") }));
vi.mock("./url-state", () => ({ oneOf: () => ({}), useUrlState: () => [{ status: "all" }, () => undefined], useSearchText: () => ["", () => undefined] }));
vi.mock("./session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [], drafts: world.drafts, activity: [] },
    me: { name: "Mara Team", email: "mara@example.com", role: "owner", addedAt: "" },
    role: world.role,
    prepared: world.prepared,
    preparedOld: world.old,
    can: (permission: Permission) => ROLE_PERMISSIONS[world.role].includes(permission),
  }),
}));
vi.mock("./data", async (original) => ({ ...(await original<object>()), usePublished: () => ({ ...(world.published === "ready" ? { status: "ready", pages: [codePage], taken: ["nizar", "ronja-feldkamp"] } : { status: world.published }), reload: () => undefined }) }));

// The sheet comes with its first opening: here it stands as it is once it is there.
vi.mock("./new-page-lazy", () => import("./new-page-sheet"));

vi.mock("./prepared/pages", async (original) => ({ ...(await original<object>()), useUnsaved: (slug: string, wanted: boolean) => wanted && world.unsaved.includes(slug) }));

const { CreatorsScreen } = await import("./creators-screen");
const { slugProblem } = await import("./page-checks");

const draw = () =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de} timeZone="Europe/Berlin">
      <CreatorsScreen />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  Object.assign(world, { prepared: "device", old: false, drafts: { "mira-k7": browserDraft, nizar: codeCopy }, role: "owner", published: "ready", unsaved: [] } satisfies World);
});

describe("the list of prepared pages, today", () => {
  it("shows a draft of this browser, a copy of a page of the code and the sheet's fields", () => {
    const html = draw();
    expect(html).toContain("linkyo.app/mira");
    expect(html).toContain('id="new-email"');
    expect(html).toMatchSnapshot();
  });
});

const words = de.admin.creators;
const server: NonNullable<PreparedDraft["server"]> = { version: 3, read: 3, whole: false, changed: true, online: null, invites: [{ id: "i1", at: "2026-12-23T09:00:00Z", by: null }] };
const online = { at: "2026-12-23T09:00:00Z", by: "mara@example.com", username: "mira" };
const page = (slug: string, change: Partial<PreparedDraft> = {}): PreparedDraft => ({ ...browserDraft, slug, invites: [], server, ...change });
/** The names under each heading of the list, by their links. */
const parts = (html: string) =>
  Object.fromEntries<(string | undefined)[]>(
    [...html.matchAll(/<section[^>]*>(.*?)<\/section>/g)].map(([, section = ""]) => [/<h2[^>]*>([^<]*)/.exec(section)?.[1] ?? "", [...section.matchAll(/href="\/admin\/creators\/([^"]+)"/g)].map((match) => match[1])]),
  );
const counts = (html: string) => [...html.matchAll(/role="radio"[^>]*>([^<]*)<span[^>]*>(\d+)</g)].map((match) => `${match[1] ?? ""} ${match[2] ?? ""}`);
const newPage = (html: string) => /<button[^>]*>(?:(?!<\/button>).)*Neue Seite/.exec(html)?.[0] ?? "";

describe("the list once the team has its pages together", () => {
  beforeEach(() => {
    world.prepared = "team";
    world.drafts = {
      "mira-k7": page("mira-k7"),
      "nova-k2": page("nova-k2", { status: "draft", server: { ...server, online, changed: false } }),
      "lina-k3": page("lina-k3", { status: "draft", server: { ...server, online } }),
      // It had the link of the first one, and moved when the list came (store.test.ts).
      "mira-k7-x2p9ab": { ...browserDraft, slug: "mira-k7-x2p9ab", updatedAt: "2026-12-20T09:00:00Z" },
      nizar: codeCopy,
    };
  });

  it("shows what is in work, what only this browser has, and what is online", () => {
    const html = draw();
    expect(parts(html)).toEqual({ [words.teamTitle]: ["lina-k3", "mira-k7"], [words.draftsTitle]: ["nizar", "mira-k7-x2p9ab"], [words.publishedTitle]: ["nova-k2"] });
    expect(counts(html)).toEqual(["Alle 5", "Entwurf 2", "Bereit 2", "Veröffentlicht 1"]);
    expect(html).toContain(words.teamLead);
    // Online with changes that are not: both badges.
    expect(/href="\/admin\/creators\/lina-k3".*?<\/a>/.exec(html)?.[0]).toContain(words.live);
    expect(html).toContain("1 Einladung");
    expect(html).toContain(words.create.slugHintTeam);
  });

  it("says above the lists that they are from before when they could not be read again", () => {
    expect(draw()).not.toContain("data-load-failed");
    world.old = true;
    const html = draw();
    expect(html).toContain(de.admin.team.stale);
    expect(html.indexOf(de.admin.team.stale)).toBeLessThan(html.indexOf(words.teamTitle));
    // They stay, and so do their numbers.
    expect(parts(html)[words.teamTitle]).toEqual(["lina-k3", "mira-k7"]);
    expect(counts(html)).toContain("Alle 5");
  });

  it("marks a page whose last change is not stored: its editor is closed, and nothing else says so", () => {
    expect(draw()).not.toContain(words.unsaved);
    world.unsaved = ["lina-k3", "nizar"];
    const html = draw();
    expect(/href="\/admin\/creators\/lina-k3".*?<\/a>/.exec(html)?.[0]).toContain(words.unsaved);
    expect(html.split(words.unsaved)).toHaveLength(2);
  });

  it("offers to save the drafts made here for the team; a copy of a page of the code is none", () => {
    expect(draw()).toContain(words.toTeam);
    expect(draw()).not.toContain(words.toTeamNoInvites);
    world.role = "editor";
    const editor = draw();
    expect(editor).toContain(words.toTeamNoInvites);
    // Who may not invite is not asked for an address either.
    expect(editor).not.toContain('id="new-email"');
    world.drafts = { nizar: codeCopy };
    expect(draw()).not.toContain(words.toTeam);
    world.prepared = "device";
    world.drafts = { "mira-k7": browserDraft };
    expect(draw()).not.toContain(words.toTeam);
  });

  it("has no empty part", () => {
    world.drafts = {};
    expect(parts(draw())).toEqual({ [words.publishedTitle]: ["nizar"] });
  });

  it("keeps the team's pages when the code's could not be read", () => {
    world.published = "error";
    const html = draw();
    expect(html).toContain(words.publishedError);
    expect(parts(html)).toMatchObject({ [words.publishedTitle]: ["nova-k2"] });
    expect(newPage(html)).toContain("disabled");
  });
});

describe("before the team's pages are there", () => {
  it.each(["loading", "failed"] as const)("nothing is counted, called empty or made (%s)", (prepared) => {
    Object.assign(world, { prepared, drafts: { "mira-k7": browserDraft } });
    const html = draw();
    expect(counts(html)).toEqual([]);
    expect(newPage(html)).toContain("disabled");
    expect(html.includes(words.teamError)).toBe(prepared === "failed");
    expect(html.includes('aria-busy="true"')).toBe(prepared === "loading");
    // What lies here is here.
    expect(parts(html)).toMatchObject({ [words.draftsTitle]: ["mira-k7"] });
    world.drafts = {};
    for (const gone of [words.emptyTitle, words.noMatch]) expect(draw()).not.toContain(gone);
  });
});

describe("the link of a new page", () => {
  it("is refused when a page, an example or an earlier link of the code has it", () => {
    expect(slugProblem("mira-k7x2p9", ["mira", "ronja-feldkamp"])).toBeNull();
    expect(slugProblem("ronja-feldkamp", ["mira", "ronja-feldkamp"])).toBe("taken");
    for (const link of ["", "a", "-mira", "Mira"]) expect(slugProblem(link, []), link).toBe("invalid");
  });
});
