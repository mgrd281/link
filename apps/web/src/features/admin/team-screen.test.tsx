import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { LiveMember } from "./live";
import type { Permission, Role } from "./types";

/*
 * The Team screen as it is drawn: a list that may be old is said to be old and cannot be changed, what a role change
 * gives and takes, and the text for somebody without an account. What a press does is in e2e/admin-team-app.spec.ts and,
 * with real accounts, in e2e/admin-team-failures-app.spec.ts.
 */
interface World {
  members: unknown[];
  membersFailed: boolean;
  role: Role;
}
const world = vi.hoisted((): World => ({ members: [], membersFailed: false, role: "owner" }));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin/team", useRouter: () => ({}) }));
vi.mock("./live", () => ({ refreshLive: () => Promise.resolve(true) }));
vi.mock("./actions", () => ({ useConsoleActions: () => ({}) }));
vi.mock("./shell", () => ({ RoleBadge: ({ role }: { role: Role }) => <i data-role={role} /> }));
vi.mock("./session", async () => {
  const { can } = await import("./types");
  return {
    useAdmin: () => ({
      db: { members: world.members },
      me: { email: "elke@example.com" },
      membersFailed: world.membersFailed,
      can: (permission: Permission) => can(world.role, permission),
    }),
  };
});

const { invitation, NoAccount, RoleChanges, sheetErrors, TeamScreen } = await import("./team-screen");

const FILES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];
const member = (name: string, role: Role): LiveMember => ({
  id: name,
  name,
  email: `${name.toLowerCase()}@example.com`,
  role,
  addedAt: "2026-11-01T00:00:00Z",
  mfa: "registered",
  mfaSince: null,
});
const TEAM = [member("Elke", "owner"), member("Sara", "editor"), member("Omar", "admin")];

const html = (node: ReactElement, lang: Lang = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={lang}
      messages={FILES[lang]}
      timeZone="Europe/Berlin"
      onError={(error) => {
        throw error;
      }}
    >
      <TooltipProvider>{node}</TooltipProvider>
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");
const shown = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const plain = (text: string) => text.replace(/<\/?bdi>/g, "");

beforeEach(() => {
  Object.assign(world, { members: TEAM, membersFailed: false, role: "owner" });
});

describe("the members", () => {
  it("an owner changes everybody but themselves, and adds somebody", () => {
    const drawn = html(<TeamScreen />);
    expect(drawn).toContain(">3 Mitglieder<");
    expect(drawn.match(/<select/g)).toHaveLength(2);
    expect(drawn).toContain(de.admin.team.add);
    expect(drawn).toContain('aria-label="Sara entfernen"');
    expect(drawn).not.toContain("data-load-failed");
  });

  it.each(LANGS)("a list from before: the names stand there under a note, and nobody can change them (%s)", (lang) => {
    world.membersFailed = true;
    const words = FILES[lang].admin.team;
    const drawn = html(<TeamScreen />, lang);
    expect(drawn).toContain("data-load-failed");
    expect(drawn).toContain(words.stale);
    expect(drawn).toContain(FILES[lang].app.crash.retry);
    expect(drawn.indexOf(words.stale)).toBeLessThan(drawn.indexOf("Sara"));
    for (const { name } of TEAM) expect(drawn).toContain(`>${name}</bdi>`);
    // Every role as text; no list, no "remove", no reset of a second step, nobody added to a list that may be old.
    for (const role of ["owner", "editor", "admin"]) expect(drawn).toContain(`data-role="${role}"`);
    expect(drawn).not.toContain("<select");
    for (const gone of [words.add, words.remove.replace("{name}", "Sara"), words.mfaReset.replace("{name}", "Sara")]) expect(drawn).not.toContain(gone);
    // What each role may do does not come from that list.
    expect(drawn).toContain(words.matrixTitle.replace("&", "&amp;"));
  });

  it.each(LANGS)("no list at all: says that it failed, never a team of nobody (%s)", (lang) => {
    Object.assign(world, { membersFailed: true, members: [] });
    const words = FILES[lang].admin.team;
    const drawn = html(<TeamScreen />, lang);
    expect(drawn).toContain("data-load-failed");
    expect(drawn).toContain(FILES[lang].app.crash.title);
    expect(drawn).not.toContain("members-title");
    expect(shown(drawn)).not.toMatch(/0 Mitglieder|0 members|0 عضو/);
    for (const gone of [words.add, words.stale]) expect(drawn).not.toContain(gone);
    expect(drawn).toContain(words.matrixTitle.replace("&", "&amp;"));
  });
});

describe("the question before a role changes", () => {
  const rights = (lang: Lang, ...names: (keyof typeof de.admin.permissions)[]) => names.map((name) => plain(FILES[lang].admin.permissions[name]).replaceAll("&", "&amp;"));

  it.each(LANGS)("says under two headings what the person gains and loses (%s)", (lang) => {
    const words = FILES[lang].admin.team.roleDialog;
    const drawn = plain(html(<RoleChanges from="editor" to="viewer" />, lang));
    const gains = drawn.indexOf(words.gains);
    const loses = drawn.indexOf(words.loses);
    expect(gains).toBeGreaterThan(-1);
    expect(loses).toBeGreaterThan(gains);
    for (const right of rights(lang, "customers_view", "billing_view", "security_view")) expect(drawn.slice(gains, loses)).toContain(right);
    for (const right of rights(lang, "pages_create", "pages_edit")) expect(drawn.slice(loses)).toContain(right);
    expect(drawn.match(/<li/g)).toHaveLength(5);
    expect(drawn).not.toContain(words.ownerNote);
  });

  it("leaves out the heading of nothing, and says what an owner may do", () => {
    const words = de.admin.team.roleDialog;
    const drawn = html(<RoleChanges from="admin" to="owner" />);
    expect(drawn).toContain(words.gains);
    expect(drawn).not.toContain(words.loses);
    expect(drawn).toContain(words.ownerNote);
    expect(html(<RoleChanges from="owner" to="admin" />)).not.toContain(words.ownerNote);
  });
});

describe("adding somebody", () => {
  it("with real accounts nobody types a name, so none can be missing", () => {
    expect(sheetErrors({ name: "", email: "a@example.com" }, TEAM, true)).toEqual({ name: null, email: null });
    expect(sheetErrors({ name: "  ", email: "a@example.com" }, TEAM, false)).toEqual({ name: "missing", email: null });
    expect(sheetErrors({ name: "Ali", email: "a@example.com" }, TEAM, false)).toEqual({ name: null, email: null });
  });

  it("an address that is none, or is on the team already", () => {
    for (const email of ["", "a@", "sara example.com"]) expect(sheetErrors({ name: "", email }, TEAM, true).email).toBe("invalid");
    expect(sheetErrors({ name: "", email: " Sara@Example.com " }, TEAM, true).email).toBe("taken");
  });

  it.each(LANGS)("somebody without an account gets a text to read, copy and send (%s)", (lang) => {
    const words = FILES[lang].admin.team.addSheet;
    // The places where the address may break (EmailText) are no part of the text.
    const drawn = plain(html(<NoAccount email="lena+team@example.com" />, lang)).replaceAll("<wbr/>", "");
    expect(drawn).toMatch(/^<div[^>]*role="alert"/);
    expect(drawn).toContain(plain(words.noAccount).replace("{email}", "lena+team@example.com"));
    expect(drawn).toContain(words.inviteLead);
    expect(drawn).toContain(plain(words.inviteText).replace("{link}", `/${lang}/signup`));
    for (const button of [words.inviteCopy, words.inviteMail]) expect(drawn).toContain(button);
  });

  it.each(LANGS)("the text leaves the page without marks of ours, and whole in the e-mail's address (%s)", (lang) => {
    const words = FILES[lang].admin.team.addSheet;
    const link = `https://linkyo.example/${lang}/signup`;
    const { text, href } = invitation({ email: "lena+team@example.com", subject: plain(words.inviteSubject), text: plain(words.inviteText).replace("{link}", link) });
    expect(text).toContain(link);
    expect(text).not.toMatch(/[\u2066-\u2069<>{}]/);
    expect(href).toMatch(/^mailto:lena%2Bteam@example\.com\?subject=[^&\s]+&body=[^&\s]+$/);
    const query = new URLSearchParams(href.slice(href.indexOf("?")));
    expect(query.get("subject")).toBe(plain(words.inviteSubject));
    // The link stands on a line of its own: no sign after it becomes part of it.
    expect(query.get("body")?.split("\r\n")).toContain(link);
  });
});
