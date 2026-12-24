"use client";

import { Button, Icon, icons, keyIcon, noAccessIcon, TextField } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode, type SubmitEvent } from "react";

import { accountStore, useAccount } from "@/features/account/store";
import type { Account } from "@/features/account/types";
import { AccountUnread } from "@/features/account/unread";
import { BrandSplash } from "@/features/app/brand-splash";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { supabaseEnabled } from "@/lib/supabase/config";

import { bdi } from "./bidi";
import { useRefresh } from "./customers/gate";
import { EmailText } from "./email-text";
import { GateCard, UnreadCard } from "./gate-card";
import { readTeamFor, useLiveTeam, type LiveTeam } from "./live";
import { MfaGate } from "./mfa/gate";
import { gateStep } from "./mfa/gate-step";
import { useSkipped } from "./mfa/skip";
import { StepUpHost } from "./mfa/step-up-host";
import { usePrepared } from "./prepared/pages";
import { adminStore, useAdminDb } from "./store";
import { can, type AdminDb, type Member, type Permission, type Role } from "./types";
import { returnPath } from "./url-state";

interface AdminValue {
  account: Account;
  db: AdminDb;
  /** The team's list could not be read: `db.members` are those shown before, or none, and nobody may act on them. */
  membersFailed: boolean;
  /**
   * Where the prepared pages are. "team": in the database, for everybody on the team, and `db.drafts` holds them beside the
   * drafts of this browser. "device": in this browser alone (the demo, and a database that does not have them yet).
   * Until the first answer nobody says that a page is not there.
   */
  prepared: "device" | "loading" | "failed" | "team";
  /** The team's pages are from before: they could not be read again. */
  preparedOld: boolean;
  me: Member;
  /** The role screens follow: the member's own, or the one an owner is previewing. */
  role: Role;
  viewAs: Role | null;
  setViewAs: (role: Role | null) => void;
  can: (permission: Permission) => boolean;
}

const AdminContext = createContext<AdminValue | null>(null);

export function useAdmin(): AdminValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin() outside <AdminGate>");
  return value;
}

/**
 * Guards /admin: a Linkyo account is required, and that account's email must be on the team. The
 * very first visitor with the team code sets the team up and becomes its owner.
 */
export function AdminGate({ children }: { children: ReactNode }) {
  return supabaseEnabled ? <LiveGate>{children}</LiveGate> : <DemoGate>{children}</DemoGate>;
}

/**
 * Real accounts: the team is a table in the database. Membership and role decide, nothing else
 * (no team code); the first owner is made once with make_owner() in the SQL editor.
 */
function LiveGate({ children }: { children: ReactNode }) {
  const snapshot = useAccount();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (snapshot.status === "signedOut") router.replace(`/login?next=${encodeURIComponent(returnPath(pathname, window.location.search))}`);
  }, [snapshot.status, pathname, router]);
  if (snapshot.status === "loading" && snapshot.failed) return <AccountUnread />;
  if (snapshot.status !== "signedIn") return <BrandSplash />;
  return <LiveTeamGate account={snapshot.account}>{children}</LiveTeamGate>;
}

/**
 * What the team's answer says about this account. Until its own question has come back (`tried`), only a whole answer for
 * it counts: one read for the account before it (another tab signed in as somebody else) says nothing yet, a "no" or a
 * failure neither, and a team whose list did not come is asked for again (`readTeamFor`), so none of that is on the
 * screen for a moment. Once it came back and the other one's is still there, it could not be read, and the splash would
 * stay for ever.
 */
export function answerFor(team: LiveTeam, account: string, tried: string | null): LiveTeam["status"] {
  if (team.status === "ready" && team.account === account) return tried === account || !team.membersFailed ? "ready" : "loading";
  if (tried !== account) return "loading";
  return team.status === "ready" ? "failed" : team.status;
}

function LiveTeamGate({ account, children }: { account: Account; children: ReactNode }) {
  const team = useLiveTeam();
  const local = useAdminDb();
  const [viewAs, setViewAs] = useState<Role | null>(null);
  const skipped = useSkipped(account.id);
  /** The account the team was last read for, whatever came of it. */
  const [tried, setTried] = useState<string | null>(null);
  // Another account signed in: read the team again.
  useEffect(() => {
    let current = true;
    void readTeamFor(account.id).then(() => {
      if (current) setTried(account.id);
    });
    return () => {
      current = false;
    };
  }, [account.id]);
  const answer = answerFor(team, account.id, tried);
  if (answer === "loading" || local === null) return <BrandSplash />;
  if (answer === "failed") return <TeamFailed />;
  if (answer === "none" || team.status !== "ready") return <NoAccess account={account} />;
  // The second step (H2.1): a card in front of the console until this session has it, or "later" while it is no must.
  const step = gateStep(team.mfa, skipped);
  if (team.mfa && step !== "open") return <MfaGate step={step} mfa={team.mfa} owner={team.me.role === "owner"} accountId={account.id} />;
  return (
    <TeamConsole account={account} team={team} local={local} viewAs={viewAs} setViewAs={setViewAs}>
      {children}
    </TeamConsole>
  );
}

/** The screens that show prepared pages, or their history: only there the team's pages are read. */
const showsPages = (path: string) => path === "/admin" || ["/admin/creators", "/admin/preview", "/admin/activity"].some((area) => path === area || path.startsWith(`${area}/`));

/** The console itself, once the gate is open: before that every read but the gate's own would be refused. */
function TeamConsole({
  account,
  team,
  local,
  viewAs,
  setViewAs,
  children,
}: {
  account: Account;
  team: Extract<LiveTeam, { status: "ready" }>;
  local: AdminDb;
  viewAs: Role | null;
  setViewAs: (role: Role | null) => void;
  children: ReactNode;
}) {
  const pages = usePrepared(showsPages(usePathname()));
  const teamPages = pages.status === "team" ? pages.pages : null;
  // No link stands in both: a draft of this browser gives way (prepared/store.ts).
  const drafts = useMemo(() => (teamPages ? { ...local.drafts, ...teamPages } : local.drafts), [local.drafts, teamPages]);
  const role = team.me.role === "owner" && viewAs ? viewAs : team.me.role;
  const db: AdminDb = {
    version: 1,
    members: team.members,
    drafts,
    // What was done to the drafts of this browser. The database's log, with what was done to the team's pages, is read a
    // page at a time by the screens that show it (activity/use-activity.ts).
    activity: local.activity.filter((event) => event.action.startsWith("page.") || event.action.startsWith("invite.")),
  };
  const value: AdminValue = {
    account,
    db,
    membersFailed: team.membersFailed,
    prepared: pages.status === "missing" ? "device" : pages.status,
    preparedOld: pages.status === "team" && pages.old === true,
    me: team.me,
    role,
    viewAs: team.me.role === "owner" ? viewAs : null,
    setViewAs,
    can: (permission) => can(role, permission),
  };
  return (
    <AdminContext.Provider value={value}>
      {children}
      <StepUpHost />
    </AdminContext.Provider>
  );
}

/** Demo: the team lives in this browser; the first visitor with the team code becomes its owner. */
function DemoGate({ children }: { children: ReactNode }) {
  const snapshot = useAccount();
  const db = useAdminDb();
  const router = useRouter();
  const pathname = usePathname();
  const [viewAs, setViewAs] = useState<Role | null>(null);

  useEffect(() => {
    if (snapshot.status === "signedOut") router.replace(`/login?next=${encodeURIComponent(returnPath(pathname, window.location.search))}`);
  }, [snapshot.status, pathname, router]);

  if (snapshot.status !== "signedIn" || db === null) return <BrandSplash />;
  if (db.members.length === 0) return <TeamSetup account={snapshot.account} />;
  const me = db.members.find((member) => member.email === snapshot.account.email);
  if (!me) return <NoAccess account={snapshot.account} />;

  const role = me.role === "owner" && viewAs ? viewAs : me.role;
  const value: AdminValue = {
    account: snapshot.account,
    db,
    membersFailed: false,
    prepared: "device",
    preparedOld: false,
    me,
    role,
    viewAs: me.role === "owner" ? viewAs : null,
    setViewAs,
    can: (permission) => can(role, permission),
  };
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

/** First visit: the team code proves this person belongs to Linkyo; they become the owner. */
function TeamSetup({ account }: { account: Account }) {
  const t = useTranslations("admin.gate");
  // The sign-in's own words for too many tries ("wait a few minutes"), not a new sentence.
  const tooMany = useTranslations("auth.errors");
  const [name, setName] = useState(account.username);
  const [code, setCode] = useState("");
  const [error, setError] = useState<"code" | "name" | "network" | "tooMany" | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("name");
      document.getElementById("team-name")?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const result = (await response.json()) as { ok: boolean; token?: string; error?: string };
      if (result.ok && result.token) {
        adminStore.setupOwner({ email: account.email, name: name.trim() }, result.token);
        return;
      }
      // Too many tries from this address (429): never "wrong code", the code may well be right.
      if (response.status === 429 || result.error === "tooManyAttempts") {
        setError("tooMany");
        document.getElementById("team-code")?.focus();
        return;
      }
      setError("code");
      document.getElementById("team-code")?.focus();
    } catch {
      setError("network");
    } finally {
      setBusy(false);
    }
  };

  return (
    <GateCard icon={keyIcon} title={t("setupTitle")} lead={<EmailText>{t.rich("setupLead", { email: account.email, bdi })}</EmailText>}>
      <form noValidate onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-5">
        <TextField
          id="team-name"
          label={t("name")}
          size="lg"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={60}
          autoComplete="name"
          error={error === "name" ? t("nameMissing") : undefined}
        />
        <TextField
          id="team-code"
          label={t("code")}
          size="lg"
          type="password"
          ltr
          icon={keyIcon}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          hint={t.rich("codeHint", { bdi })}
          error={error === "code" ? t("codeWrong") : error === "tooMany" ? tooMany("tooManyAttempts") : error === "network" ? t("network") : undefined}
        />
        <Button type="submit" variant="primary" size="xl" block loading={busy} trailing={<Icon icon={icons.forward} size="md" />}>
          {t("setupSubmit")}
        </Button>
      </form>
      <Link href="/app" className="justify-self-start text-small font-semibold text-link focus-visible:focus-ring hover:text-fg transition-colors duration-micro">
        {t("backToApp")}
      </Link>
    </GateCard>
  );
}

/** Nobody could say whether this account is on the team: that is no "no access". */
function TeamFailed() {
  const t = useTranslations("admin.gate");
  const { busy, refresh } = useRefresh();
  return (
    <UnreadCard busy={busy} onRetry={() => void refresh()}>
      <Button asChild variant="ghost" size="lg">
        <Link href="/app">{t("backToApp")}</Link>
      </Button>
    </UnreadCard>
  );
}

/** Signed in, but not on the team: say who to ask, offer a way out. */
function NoAccess({ account }: { account: Account }) {
  const t = useTranslations("admin.gate");
  return (
    <GateCard icon={noAccessIcon} title={t("noAccessTitle")} lead={<EmailText>{t.rich("noAccessLead", { email: account.email, bdi })}</EmailText>}>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/app"
          className="inline-flex h-control-lg items-center gap-2 rounded-md bg-primary px-5 text-body font-semibold text-primary-fg hover:bg-primary-hover focus-visible:focus-ring"
        >
          {t("backToApp")}
        </Link>
        <Button size="lg" variant="ghost" icon={icons.signOut} onClick={() => accountStore.logOut()}>
          {t("switchAccount")}
        </Button>
      </div>
    </GateCard>
  );
}
