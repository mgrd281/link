import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { browserDraft } from "../prepared-today.fixtures";
import { can, type Permission, type PreparedDraft, type Role } from "../types";
import type { SaveState } from "./store";

/*
 * The panels of a page of the team in each of their states, and the line that says how the last change stands. What a
 * press does is in actions.test.ts and e2e/prepared-pages-real.spec.ts.
 */
interface World {
  role: Role;
  save: SaveState;
}
const world = vi.hoisted(() => ({}) as World);
vi.mock("@/features/app/site-context", () => ({ useSite: () => ({ flush: () => undefined }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("../session", () => ({
  useAdmin: () => ({
    db: { version: 1, members: [{ email: "mara@example.com", name: "Mara Team", role: "owner", addedAt: "" }], drafts: {}, activity: [] },
    me: { email: "mara@example.com" },
    can: (permission: Permission) => can(world.role, permission),
  }),
}));
vi.mock("./store", async (original) => ({ ...(await original<object>()), useSaveState: () => world.save }));

const { TeamPublishPanel } = await import("./publish-panel");
const { TeamInvitesPanel } = await import("./invites-panel");
const { SaveLine, SaveNotice } = await import("./save-line");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];
const plain = (text: string) => text.replaceAll(/<\/?bdi>|<wbr\/?>/g, "").replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
const draw = (element: ReactNode, lang: Lang = "de") =>
  plain(
    renderToStaticMarkup(
      <NextIntlClientProvider
        locale={lang}
        messages={FILES[lang]}
        timeZone="Europe/Berlin"
        onError={(error) => {
          throw error;
        }}
      >
        <TooltipProvider>{element}</TooltipProvider>
      </NextIntlClientProvider>,
    ),
  );
const button = (html: string, words: string) => [...html.matchAll(/<button.*?<\/button>/g)].map(([one]) => one).find((one) => one.replaceAll(/<[^>]*>/g, "") === words) ?? "";

type Server = NonNullable<PreparedDraft["server"]>;
const server = (change: Partial<Server> = {}): Server => ({ version: 3, read: 3, whole: true, changed: true, online: null, invites: [], ...change });
const online = { at: "2026-12-23T09:00:00Z", by: "mara@example.com", username: "mira" };
const publishPanel = (status: PreparedDraft["status"], change: Partial<Server> = {}, lang: Lang = "de") => {
  const state = server(change);
  return draw(<TeamPublishPanel draft={{ ...browserDraft, status, server: state }} server={state} />, lang);
};

beforeEach(() => {
  Object.assign(world, { role: "owner", save: { state: "saved", draftAgain: false } } satisfies World);
});

describe("approval and publishing", () => {
  it.each(LANGS)("never online: approve it first, then one press (%s)", (lang) => {
    const words = FILES[lang].admin.creator.publish;
    const draft = publishPanel("draft", {}, lang);
    expect(draft).toContain(words.draftBody);
    expect(button(draft, words.now)).toMatch(/ disabled=""/);
    // Why it cannot be pressed belongs to the button.
    const hint = / aria-describedby="([^"]+)"/.exec(button(draft, words.now))?.[1] ?? "";
    expect(draft).toContain(`<p id="${hint}" class="text-caption text-fg-tertiary">${words.readyFirst}</p>`);
    const ready = publishPanel("ready", {}, lang);
    expect(ready).toContain(words.readyBody);
    expect(button(ready, words.now)).not.toMatch(/ disabled=""| aria-describedby/);
    for (const gone of [words.offline, words.current, words.pending, words.phase1, words.step3, words.readyFirst]) expect(ready).not.toContain(gone);
  });

  it.each(LANGS)("online as it is: who and since when, and the way back (%s)", (lang) => {
    const words = FILES[lang].admin.creator.publish;
    const html = publishPanel("draft", { online, changed: false }, lang);
    expect(html).toContain("Mara Team");
    expect(html).toContain(words.current);
    expect(button(html, words.offline)).not.toBe("");
    for (const gone of [words.now, words.again, words.pending, words.draftBody]) expect(html).not.toContain(`>${gone}<`);
    expect(html).not.toContain('role="radio"');
  });

  it("online with changes: they are not online yet, and going online again needs the approval", () => {
    const words = de.admin.creator.publish;
    const html = publishPanel("ready", { online: { ...online, by: null } });
    expect(html).toContain(words.pending);
    expect(html).toContain("Online seit 23. Dez. 2026.");
    expect(button(html, words.again)).not.toMatch(/ disabled=""/);
    expect(button(html, words.offline)).not.toBe("");
    expect(button(publishPanel("draft", { online }), words.again)).toMatch(/ disabled=""/);
  });

  it("a role that may not publish sees where the page stands and who can", () => {
    world.role = "editor";
    const words = de.admin.creator.publish;
    const html = publishPanel("ready", { online, changed: false });
    expect(html).toContain(words.locked);
    expect(html).toContain(de.admin.status.published);
    expect(html).not.toContain("<button");
  });
});

describe("the invites", () => {
  const invites = [
    { id: "i1", at: "2026-12-22T09:05:00Z", by: "mara@example.com" },
    { id: "i2", at: "2026-12-23T09:05:00Z", by: null },
    { id: "i3", at: "2026-12-24T09:05:00Z", by: "tom@example.com" },
  ];

  it.each(LANGS)("are told by when they came and by whom, for the addresses are not kept (%s)", (lang) => {
    const words = FILES[lang].admin.creator.invites;
    const html = draw(<TeamInvitesPanel slug="mira-k7" server={server({ invites })} />, lang);
    expect(html.match(/<li/g)).toHaveLength(3);
    // A colleague who left the team has only their address.
    for (const said of ["Mara Team", "tom@example.com", words.effective, words.privacyTeam]) expect(html).toContain(said);
    // Each button says which one it takes away.
    expect(new Set([...html.matchAll(/<button type="button" aria-label="([^"]+)"/g)].map((match) => match[1])).size).toBe(3);
    expect(html).not.toContain(words.none);
    expect(draw(<TeamInvitesPanel slug="mira-k7" server={server()} />, lang)).toContain(words.none);
  });

  it("are only looked at by a role that may not change them", () => {
    world.role = "editor";
    const html = draw(<TeamInvitesPanel slug="mira-k7" server={server({ invites })} />);
    expect(html).toContain(de.admin.creator.invites.locked);
    expect(html).not.toMatch(/<button|<input/);
  });
});

describe("how the last change stands", () => {
  const words = de.admin.creator.save;
  const line = (save: SaveState, lang: Lang = "de") => {
    world.save = save;
    return draw(<SaveLine slug="mira-k7" />, lang);
  };
  const notice = (save: SaveState, lang: Lang = "de") => {
    world.save = save;
    return draw(<SaveNotice slug="mira-k7" />, lang);
  };

  it("is said beside the page's address, in a place that is there from the start", () => {
    expect(line({ state: "saved", draftAgain: false })).toContain(`>${words.saved}</span>`);
    expect(line({ state: "saving", draftAgain: false })).toMatch(new RegExp(`role="status"[^>]*>${words.saving}<`));
    expect(line({ state: "conflict", draftAgain: false })).toMatch(/role="status"[^>]*><\/span>/);
  });

  it.each(LANGS)("a change that is not stored says why, with the one thing that helps (%s)", (lang) => {
    const { save } = FILES[lang].admin.creator;
    for (const [state, said, does] of [["failed", save.failed, save.retry], ["conflict", save.conflict, save.newest], ["tooLarge", save.tooLarge, null], ["forbidden", FILES[lang].admin.creator.readOnly, save.newest]] as const) {
      const html = notice({ state, draftAgain: true }, lang);
      expect(html).toMatch(/role="alert"/);
      expect(html).toContain(said);
      expect(html.match(/<button/g)?.length ?? 0).toBe(does === null ? 0 : 1);
      if (does !== null) expect(button(html, does)).not.toBe("");
      // One line at a time: this one is the more urgent.
      expect(html).not.toContain(save.draftAgain);
    }
  });

  it("a change that ended the approval says so, quietly and without a button", () => {
    const html = notice({ state: "saved", draftAgain: true });
    expect(html).toContain(words.draftAgain);
    expect(html).toMatch(/^<div role="status">/);
    expect(html).not.toMatch(/<button|role="alert"/);
    expect(notice({ state: "saving", draftAgain: false })).toBe('<div role="status"></div>');
  });
});
