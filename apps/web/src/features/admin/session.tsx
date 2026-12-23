"use client";

import { Button, Icon, icons, keyIcon, noAccessIcon, TextField } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useId, useState, type ReactNode, type SubmitEvent } from "react";

import { accountStore, useAccount } from "@/features/account/store";
import type { Account } from "@/features/account/types";
import { BrandSplash } from "@/features/app/gate";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { supabaseEnabled } from "@/lib/supabase/config";

import { bdi } from "./bidi";
import { useRefresh } from "./customers/gate";
import { GateCard } from "./gate-card";
import { refreshLive, useLiveTeam } from "./live";
import { MfaGate } from "./mfa/gate";
import { gateStep } from "./mfa/gate-step";
import { useSkipped } from "./mfa/skip";
import { StepUpHost } from "./mfa/step-up-host";
import { adminStore, useAdminDb } from "./store";
import { can, type AdminDb, type Member, type Permission, type Role } from "./types";

interface AdminValue {
  account: Account;
  db: AdminDb;
  /** The team's list could not be read: `db.members` are those shown before, or none, and nobody may act on them. */
  membersFailed: boolean;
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
    if (snapshot.status === "signedOut") router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [snapshot.status, pathname, router]);
  if (snapshot.status !== "signedIn") return <BrandSplash />;
  return <LiveTeamGate account={snapshot.account}>{children}</LiveTeamGate>;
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
    void refreshLive().then(() => {
      if (current) setTried(account.id);
    });
    return () => {
      current = false;
    };
  }, [account.id]);
  if (team.status === "loading" || local === null) return <BrandSplash />;
  if (team.status === "failed") return <TeamFailed />;
  // Read for the account before this one (another tab signed in as somebody else): its answer is on the way. Once it was
  // asked for and is still the other one's, it could not be read, and the splash would stay for ever.
  if (team.status === "ready" && team.account !== account.id) return tried === account.id ? <TeamFailed /> : <BrandSplash />;
  if (team.status === "none") return <NoAccess account={account} />;
  // The second step (H2.1): a card in front of the console until this session has it, or "later" while it is no must.
  const step = gateStep(team.mfa, skipped);
  if (team.mfa && step !== "open") return <MfaGate step={step} mfa={team.mfa} owner={team.me.role === "owner"} accountId={account.id} />;
  const role = team.me.role === "owner" && viewAs ? viewAs : team.me.role;
  // Prepared pages are still kept in this browser and published by script; their history with them.
  const pageActivity = local.activity.filter((event) => event.action.startsWith("page.") || event.action.startsWith("invite."));
  const db: AdminDb = {
    version: 1,
    members: team.members,
    drafts: local.drafts,
    activity: [...team.activity, ...pageActivity].sort((a, b) => b.at.localeCompare(a.at)),
  };
  const value: AdminValue = {
    account,
    db,
    membersFailed: team.membersFailed,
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
    if (snapshot.status === "signedOut") router.replace(`/login?next=${encodeURIComponent(pathname)}`);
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
    <GateCard icon={keyIcon} title={t("setupTitle")} lead={t("setupLead", { email: account.email })}>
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

/**
 * Nobody could say whether this account is on the team: that is no "no access". The heading takes the focus as on every
 * card in front of the console, so it needs no alert; a second failure leaves card and focus as they are.
 */
function TeamFailed() {
  const t = useTranslations("admin.gate");
  const tCrash = useTranslations("app.crash");
  const { busy, refresh } = useRefresh();
  const id = useId();
  useEffect(() => {
    document.getElementById(id)?.focus();
  }, [id]);
  return (
    <GateCard id={id} icon={icons.error} title={tCrash("title")} lead={tCrash("body")}>
      <div data-load-failed className="flex flex-wrap gap-2">
        <Button variant="primary" size="lg" icon={icons.refresh} loading={busy} onClick={() => void refresh()}>
          {tCrash("retry")}
        </Button>
        <Button asChild variant="ghost" size="lg">
          <Link href="/app">{t("backToApp")}</Link>
        </Button>
      </div>
    </GateCard>
  );
}

/** Signed in, but not on the team: say who to ask, offer a way out. */
function NoAccess({ account }: { account: Account }) {
  const t = useTranslations("admin.gate");
  return (
    <GateCard icon={noAccessIcon} title={t("noAccessTitle")} lead={t("noAccessLead", { email: account.email })}>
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
