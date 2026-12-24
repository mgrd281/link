import type { Page } from "@linkyo/blocks";
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Result } from "@/features/account/types";
import type { SiteDoc } from "@/features/app/site-context";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { browserDraft, codeCopy, codePage } from "./prepared-today.fixtures";
import { can, type Permission, type PreparedDraft, type Role } from "./types";

/*
 * The editor and the full-screen preview of a page of the team: what is said while it is read, that a closed editor never
 * writes over a page that was read anew since, and what its Settings say. A draft of this browser is in
 * creator-screen.test.tsx.
 */
interface World {
  prepared: "device" | "loading" | "failed" | "team";
  drafts: Record<string, PreparedDraft>;
  role: Role;
  published: "loading" | "ready" | "error";
  /** The version the store holds now, and what reached it. */
  read: number | undefined;
  /** Where the draft of this link went, when a page of the team got its link. */
  moved: string | undefined;
  edits: string[];
  /** What the open editor was given. */
  editor: { write: (doc: SiteDoc) => Result; revision: number | undefined; owner: string | null } | null;
}
const world = vi.hoisted(() => ({}) as World);
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>, usePathname: () => "/admin/creators/mira-k7", useRouter: () => ({}) }));
vi.mock("@/features/app/media-owner", () => ({
  MediaOwnerProvider: ({ value, children }: { value: string | null; children: ReactNode }) => {
    if (world.editor) world.editor.owner = value;
    return children;
  },
}));
vi.mock("@/features/app/site-context", () => ({
  EditorProvider: ({ write, revision, children }: { write: (doc: SiteDoc) => Result; revision: number | undefined; children: ReactNode }) => {
    world.editor = { write, revision, owner: null };
    return children;
  },
  useSite: () => ({ flush: () => undefined }),
}));
vi.mock("@/features/app/sheets-lazy", () => ({ AddSheet: () => null, EditSheet: () => null }));
vi.mock("@/features/app/editor-screen", () => ({ EditorScreen: () => <div data-editor /> }));
vi.mock("@/features/app/design-screen", () => ({ DesignScreen: () => null }));
vi.mock("@/features/app/preview", () => ({ PhonePreview: () => null }));
vi.mock("@/features/directions/poster/renderer", () => ({ PosterRenderer: ({ page }: { page: Page }) => <div data-poster>{page.profile.displayName}</div> }));
vi.mock("./data", async (original) => ({ ...(await original<object>()), usePublished: () => ({ ...(world.published === "ready" ? { status: "ready", pages: [codePage], taken: ["nizar"] } : { status: world.published }), reload: () => undefined }) }));
vi.mock("./session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [], drafts: world.drafts, activity: [] },
    me: { email: "mara@example.com" },
    prepared: world.prepared,
    can: (permission: Permission) => can(world.role, permission),
  }),
}));
vi.mock("./prepared/store", async (original) => ({ ...(await original<object>()), readOf: () => world.read }));
vi.mock("./prepared/pages", async (original) => ({ ...(await original<object>()), teamStore: () => ({ movedTo: () => world.moved }) }));
vi.mock("./prepared/actions", () => ({
  usePageActions: () => ({
    edit: (slug: string) => {
      world.edits.push(slug);
      return true;
    },
  }),
}));

const { CreatorScreen, SettingsTab } = await import("./creator-screen");
const { TeamPreviewScreen } = await import("./preview-screen");

const FILES = { de, en, ar } as const;
type Lang = keyof typeof FILES;
const draw = (element: ReactNode, lang: Lang = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      <TooltipProvider>{element}</TooltipProvider>
    </NextIntlClientProvider>,
  ).replaceAll(/<\/?bdi>/g, "");
const screen = (slug = "mira-k7", lang: Lang = "de") => draw(<CreatorScreen slug={slug} />, lang);

type Server = NonNullable<PreparedDraft["server"]>;
const online = { at: "2026-12-23T09:00:00Z", by: null, username: "mira" };
const teamPage = (change: Partial<Server> = {}, draft: Partial<PreparedDraft> = {}): PreparedDraft => ({ ...browserDraft, invites: [], server: { version: 5, read: 4, whole: true, changed: true, online: null, invites: [], ...change }, ...draft });
const doc: SiteDoc = { profile: { username: "x", displayName: "Mira", bio: "Neu", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [], sizes: {}, theme: { template: "nocturne" } };
const words = de.admin.creator;

beforeEach(() => {
  Object.assign(world, { prepared: "team", drafts: { "mira-k7": teamPage() }, role: "owner", published: "ready", read: 4, moved: undefined, edits: [], editor: null } satisfies World);
});

describe("opening a page", () => {
  it("waits for the whole page: one of the list has no blocks", () => {
    world.drafts = { "mira-k7": teamPage({ whole: false }) };
    for (const html of [screen(), draw(<TeamPreviewScreen slug="mira-k7" lang={undefined} />)]) {
      expect(html).not.toMatch(/data-editor=|data-poster/);
      expect(html).not.toContain(words.notFoundTitle);
      expect(html).not.toContain(de.admin.preview.missing);
    }
    expect(screen()).toContain('aria-busy="true"');
  });

  it("says that a page is not there only once everybody has answered, in the words that are true", () => {
    world.drafts = {};
    world.prepared = "loading";
    expect(screen()).toContain('aria-busy="true"');
    world.prepared = "failed";
    expect(screen()).toContain("data-load-failed");
    expect(draw(<TeamPreviewScreen slug="mira-k7" lang={undefined} />)).toContain("data-load-failed");
    world.prepared = "team";
    expect(screen()).toContain(words.notFoundTeam);
    world.prepared = "device";
    expect(screen()).toContain(words.notFoundLead);
  });

  it("a draft made here waits for the list, which may move it; a copy of a page of the code does not", () => {
    world.drafts = { "mira-k7": browserDraft, nizar: codeCopy };
    world.prepared = "loading";
    expect(screen()).not.toContain("data-editor=");
    expect(screen("nizar")).toContain("data-editor=");
    world.prepared = "device";
    expect(screen()).toContain("data-editor=");
    // Whether one of the team's pages has its link cannot be asked now: its owner works on, and it moves later.
    world.prepared = "failed";
    expect(screen()).toContain("data-editor=");
  });

  it("a draft that got a new link is not followed by the page of the team that has its old one", () => {
    world.moved = "mira-k7-ab12cd";
    const html = screen();
    expect(html).not.toContain("data-editor=");
    expect(html).toContain('aria-busy="true"');
  });

  it("full screen, it is the page as it stands here", () => {
    expect(draw(<TeamPreviewScreen slug="mira-k7" lang="de" />)).toContain("Mira Feld");
    expect(draw(<TeamPreviewScreen slug="nizar" lang="de" />)).toContain("Nizar");
  });
});

describe("the editor of a page", () => {
  it("starts over only when the page was read anew, and puts pictures into the page's own folder", () => {
    screen();
    expect(world.editor).toMatchObject({ revision: 4, owner: "prepared/mira-k7" });
    world.drafts = { "mira-k7": browserDraft };
    screen();
    expect(world.editor).toMatchObject({ revision: undefined, owner: null });
  });

  it("drops the last change of an editor whose page was read anew since: it would go over a colleague's", () => {
    screen();
    const editor = world.editor;
    expect(editor?.write(doc)).toEqual({ ok: true });
    expect(world.edits).toEqual(["mira-k7"]);
    // "Neueste Fassung laden": the store holds version 6, and the old editor closes with what it still held back.
    world.read = 6;
    expect(editor?.write(doc)).toEqual({ ok: true });
    // Or the page is gone.
    world.read = undefined;
    expect(editor?.write(doc)).toEqual({ ok: true });
    expect(world.edits).toEqual(["mira-k7"]);
  });

  it("says that it is stored, and what is online beside it", () => {
    expect(screen()).toContain(words.save.saved);
    expect(screen()).not.toContain(words.liveVersion);
    world.drafts = { "mira-k7": teamPage({ online }) };
    expect(screen()).toContain(words.liveVersion);
    world.drafts = { "mira-k7": teamPage({ online, changed: false }, { status: "draft" }) };
    expect(screen()).not.toContain(words.liveVersion);
    expect(screen()).toContain(de.admin.status.published);
    // Nothing is stored by somebody who only looks, or in this browser alone.
    world.role = "viewer";
    expect(screen()).not.toContain(words.save.saved);
    Object.assign(world, { role: "owner", drafts: { "mira-k7": browserDraft } });
    expect(screen()).not.toContain(words.save.saved);
  });
});

describe("the settings of a page", () => {
  const settings = (draft: PreparedDraft, lang: Lang = "de", published: "ready" | "error" = "ready") =>
    draw(<SettingsTab draft={draft} locale="de" server={undefined} published={{ status: published, reload: () => undefined }} onLanguage={() => undefined} />, lang);

  it.each(["de", "en", "ar"] as const)("speak of the whole team, and need no file (%s)", (lang) => {
    const { links, delete: remove, publish } = FILES[lang].admin.creator;
    const offline = settings(teamPage(), lang);
    for (const said of [links.notLive, remove.bodyTeam, `>${remove.button}<`, publish.now]) expect(offline).toContain(said);
    for (const gone of [publish.download, publish.copyCommand, publish.phase1, remove.body]) expect(offline).not.toContain(gone);
    const live = settings(teamPage({ online }), lang);
    for (const said of [links.live, remove.bodyTeamOnline, `>${remove.button}<`]) expect(live).toContain(said);
    expect(live).not.toContain(links.notLive);
  });

  it("do not need the list of the code's pages", () => {
    expect(settings(teamPage(), "de", "error")).not.toContain("data-load-failed");
  });

  it("of a draft of this browser promise the one press only where it is not there yet", () => {
    world.prepared = "device";
    expect(settings(browserDraft)).toContain(words.publish.phase1);
    world.prepared = "team";
    expect(settings(codeCopy)).not.toContain(words.publish.phase1);
    expect(settings(codeCopy)).toContain(words.publish.download);
  });
});
