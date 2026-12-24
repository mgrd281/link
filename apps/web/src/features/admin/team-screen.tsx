"use client";

import {
  addPersonIcon,
  Avatar,
  Button,
  Card,
  cn,
  ConfirmDialog,
  Icon,
  IconButton,
  icons,
  keyIcon,
  Select,
  Sheet,
  TextField,
  toast,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";

import { Panel, Screen } from "@/features/app/plain-screen";
import { copyText } from "@/lib/clipboard";
import { haptic } from "@/lib/haptics";
import { isEmail } from "@/lib/is-email";
import { supabaseEnabled } from "@/lib/supabase/config";

import { useConsoleActions } from "./actions";
import { bdi, isolate } from "./bidi";
import { useRefresh } from "./customers/gate";
import { EmailText } from "./email-text";
import { WRAPS } from "./fits";
import { date, useOrigin } from "./format";
import type { LiveMember } from "./live";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { LoadFailed } from "./orders/load";
import { focusIfLost } from "./pager";
import { roleChange, SHOWN_PERMISSIONS } from "./role-change";
import { useAdmin } from "./session";
import { RoleBadge } from "./shell";
import { ROLE_PERMISSIONS, ROLES, type Member, type Role } from "./types";

/**
 * Who is on the team and what each role may do. Members sign in with their own Linkyo account (the
 * same email); the matrix below is the one source the whole team area checks against.
 *
 * A list that could not be read (`membersFailed`) is the one from before or none at all: the screen says so, and nobody
 * changes a role, removes or adds somebody on what may no longer be true.
 */
export function TeamScreen() {
  const t = useTranslations("admin.team");
  const { db, can, membersFailed } = useAdmin();
  const { busy, refresh } = useRefresh();
  const [adding, setAdding] = useState(false);
  const owners = db.members.filter((member) => member.role === "owner").length;
  const known = db.members.length > 0;

  return (
    <Screen
      title={t("title")}
      lead={t.rich("lead", { bdi })}
      wide
      actions={
        can("team.manage") && !membersFailed ? (
          <Button variant="primary" icon={addPersonIcon} className={WRAPS.md} onClick={() => setAdding(true)}>
            {t("add")}
          </Button>
        ) : null
      }
    >
      {membersFailed ? <LoadFailed title={known ? t("stale") : undefined} busy={busy} onRetry={refresh} /> : null}
      {known || !membersFailed ? (
        <Panel title={t("members", { count: db.members.length })} id="members-title">
          <ul className="grid grid-cols-1 divide-y divide-line">
            {db.members.map((member) => (
              <MemberRow key={member.email} member={member} lastOwner={member.role === "owner" && owners === 1} />
            ))}
          </ul>
          {can("team.manage") ? null : <p className="text-small text-fg-secondary">{t("onlyOwners")}</p>}
        </Panel>
      ) : null}
      <PermissionsMatrix />
      <AddMemberSheet open={adding} onOpenChange={setAdding} />
    </Screen>
  );
}

function MemberRow({ member, lastOwner }: { member: Member; lastOwner: boolean }) {
  const t = useTranslations("admin.team");
  const tRoles = useTranslations("admin.roles");
  const { me, can, membersFailed } = useAdmin();
  const actions = useConsoleActions();
  const [removing, setRemoving] = useState(false);
  /** The role somebody chose and has not confirmed; the list keeps showing the one the member has. */
  const [next, setNext] = useState<Role | null>(null);
  const id = useId();
  const isMe = member.email === me.email;
  const editable = can("team.manage") && !membersFailed && !isMe && !lastOwner;

  const change = (role: Role) => {
    setNext(null);
    void actions.setRole(member.email, role).then((changed) => {
      if (changed === STEP_UP_CANCELLED) return;
      toast(changed ? { title: t.markup("roleChanged", { name: member.name, role: tRoles(`${role}.name`), bdi: isolate }), tone: "success" } : { title: t("failed"), tone: "danger" });
    });
  };

  return (
    <li className="flex min-w-0 items-start gap-3 py-3 first:pt-0 last:pb-0 sm:items-center">
      <Avatar name={member.name} />
      {/* Phone: the role and its buttons stand under the name, so neither runs into the other. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:flex-nowrap">
        <span className={editable ? "grid min-w-0 basis-full gap-0.5 sm:flex-1 sm:basis-0" : "grid min-w-0 flex-1 gap-0.5"}>
          {/* Each in its own direction, at the row's start, and whole: an address cut on a phone tells nobody who it is. */}
          <span className="flex min-w-0 flex-wrap gap-x-1 text-body font-semibold">
            <bdi className="min-w-0 wrap-anywhere">{member.name}</bdi>
            {isMe ? <span className="shrink-0 font-regular text-fg-tertiary"> · {t("you")}</span> : null}
          </span>
          <span dir="ltr" className="w-fit max-w-full text-small wrap-anywhere text-fg-secondary rtl:text-end">
            <EmailText>{member.email}</EmailText>
          </span>
          <SecondStep member={member} />
        </span>
        {editable ? (
          <>
            <Select
              id={id}
              label={t.markup("roleOf", { name: member.name, bdi: isolate })}
              hideLabel
              value={member.role}
              onValueChange={setNext}
              options={ROLES.map((role) => ({ value: role, label: tRoles(`${role}.name`) }))}
              className="me-auto w-auto sm:me-0"
            />
            <RoleDialog member={member} next={next} onCancel={() => setNext(null)} onConfirm={change} />
            <IconButton icon={icons.delete} label={t.markup("remove", { name: member.name, bdi: isolate })} className="text-danger-strong" onClick={() => setRemoving(true)} />
            <ConfirmDialog
              open={removing}
              onOpenChange={setRemoving}
              title={t.markup("removeTitle", { name: member.name, bdi: isolate })}
              description={t("removeBody")}
              confirmLabel={t("removeConfirm")}
              cancelLabel={t("cancel")}
              onConfirm={() => {
                void actions.removeMember(member.email).then((removed) => {
                  if (!removed) toast({ title: t("failed"), tone: "danger" });
                  // The row is gone, and its button with it.
                  else focusIfLost("members-title");
                });
                setRemoving(false);
              }}
            />
          </>
        ) : (
          <RoleBadge role={member.role} size="md" />
        )}
        {membersFailed ? null : <ResetSecondStep member={member} />}
      </div>
    </li>
  );
}

/** Before a role changes: which one becomes which, and what that gives and takes. The kit's focus starts on "Abbrechen". */
function RoleDialog({ member, next, onCancel, onConfirm }: { member: Member; next: Role | null; onCancel: () => void; onConfirm: (role: Role) => void }) {
  const t = useTranslations("admin.team");
  const tRoles = useTranslations("admin.roles");
  const { name, role } = member;
  return (
    <ConfirmDialog
      open={next !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title={t.markup("roleDialog.title", { name, bdi: isolate })}
      description={next ? t("roleDialog.body", { from: tRoles(`${role}.name`), to: tRoles(`${next}.name`) }) : null}
      confirmLabel={t("roleDialog.confirm")}
      cancelLabel={t("cancel")}
      destructive={next !== null && roleChange(role, next).loses.length > 0}
      onConfirm={() => {
        if (next) onConfirm(next);
      }}
    >
      {next ? <RoleChanges from={role} to={next} /> : null}
    </ConfirmDialog>
  );
}

/** What a member gains and loses with another role, in the words of the table below; the headings say it, not the colours. */
export function RoleChanges({ from, to }: { from: Role; to: Role }) {
  const t = useTranslations("admin.team.roleDialog");
  const tPermissions = useTranslations("admin.permissions");
  const id = useId();
  const changes = roleChange(from, to);
  return (
    <>
      {(["gains", "loses"] as const).map((kind) =>
        changes[kind].length > 0 ? (
          <div key={kind} className="grid gap-2">
            <h3 id={`${id}-${kind}`} className="text-small font-semibold">
              {t(kind)}
            </h3>
            <ul aria-labelledby={`${id}-${kind}`} className="grid grid-cols-1 gap-1 text-small text-fg-secondary sm:grid-cols-2 sm:gap-x-4">
              {changes[kind].map((permission) => (
                <li key={permission} className="flex min-w-0 items-start gap-2">
                  <Icon icon={kind === "gains" ? icons.confirm : icons.close} size="sm" className={cn("mt-0.5 shrink-0", kind === "gains" ? "text-success-strong" : "text-danger-strong")} />
                  <span className="min-w-0 wrap-anywhere">{tPermissions.rich(permission.replace(".", "_"), { bdi })}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
      {to === "owner" ? <p className="text-small text-fg-secondary">{t("ownerNote")}</p> : null}
    </>
  );
}

/** Real accounts carry the member's second step (H2.1); the demo and a database without it do not. */
const secondStepOf = (member: Member) => member as Partial<Pick<LiveMember, "mfa" | "mfaSince">>;

/** Where a member's second step stands, in a line of its own; nothing where there is none to speak of. */
function SecondStep({ member }: { member: Member }) {
  const t = useTranslations("admin.team");
  const locale = useLocale();
  const { mfa, mfaSince } = secondStepOf(member);
  if (!mfa) return null;
  const words = { registered: mfaSince ? t("mfaSince", { date: date(mfaSince, locale) }) : null, none: t("mfaMissing"), foreign: t("mfaForeign"), lost: t("mfaLost") };
  return <span className="text-small text-fg-secondary">{words[mfa]}</span>;
}

/**
 * Releases a second step, so the member can set it up again: for owners, for everybody who has one (also one nobody
 * confirmed, and one that is gone), and for themselves. The database asks for a fresh code and ends every session of
 * that member.
 */
function ResetSecondStep({ member }: { member: Member }) {
  const t = useTranslations("admin.team");
  const { me, can } = useAdmin();
  const actions = useConsoleActions();
  const [asking, setAsking] = useState(false);
  const { mfa } = secondStepOf(member);
  if (!mfa || mfa === "none" || !can("team.manage")) return null;
  const { name, email } = member;
  return (
    <>
      <IconButton icon={keyIcon} label={t.markup("mfaReset", { name, bdi: isolate })} onClick={() => setAsking(true)} />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t.markup("mfaResetTitle", { name, bdi: isolate })}
        description={email === me.email ? t("mfaResetSelf") : t("mfaResetBody")}
        confirmLabel={t("mfaResetConfirm")}
        cancelLabel={t("cancel")}
        onConfirm={() => {
          setAsking(false);
          void actions.resetMember(email).then((reset) => {
            // Your own: this browser is signing out already.
            if (reset === STEP_UP_CANCELLED || (reset && email === me.email)) return;
            toast(reset ? { title: t.markup("mfaResetDone", { name, bdi: isolate }), tone: "success" } : { title: t("failed"), tone: "danger" });
          });
        }}
      />
    </>
  );
}

function PermissionsMatrix() {
  const t = useTranslations("admin.team");
  const tRoles = useTranslations("admin.roles");
  const tPermissions = useTranslations("admin.permissions");
  return (
    <Panel title={t("matrixTitle")} id="matrix-title">
      <p className="text-small text-fg-secondary">{t("matrixLead")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {ROLES.map((role) => (
          <div key={role} className="flex flex-col items-start gap-2 rounded-md border border-line p-3">
            <RoleBadge role={role} size="md" />
            <p className="text-small text-fg-secondary">{tRoles(`${role}.description`)}</p>
          </div>
        ))}
      </div>
      {/* Phones: one row per permission with the four roles under it, so no role is cut off at the side (A-11). */}
      <ul aria-label={t("matrixTitle")} data-permissions-list className="grid divide-y divide-line md:hidden">
        {SHOWN_PERMISSIONS.map((permission) => (
          <li key={permission} className="grid gap-2 py-3 first:pt-0 last:pb-0">
            <p className="text-small font-medium">{tPermissions.rich(permission.replace(".", "_"), { bdi })}</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {ROLES.map((role) => {
                const allowed = ROLE_PERMISSIONS[role].includes(permission);
                return (
                  <li key={role} className={allowed ? "flex items-center gap-1 text-caption text-fg" : "flex items-center gap-1 text-caption text-fg-tertiary"}>
                    <Icon icon={allowed ? icons.confirm : icons.unchanged} size="sm" label={allowed ? t("allowed") : t("notAllowed")} className={allowed ? "text-success-strong" : "text-fg-tertiary"} />
                    {tRoles(`${role}.name`)}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <table className="w-full border-collapse text-small">
          <caption className="sr-only">{t("matrixTitle")}</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pe-3 text-start font-medium text-fg-secondary">
                {t("permission")}
              </th>
              {ROLES.map((role) => (
                <th key={role} scope="col" className="px-2 py-2 text-center font-semibold">
                  {tRoles(`${role}.name`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SHOWN_PERMISSIONS.map((permission) => (
              <tr key={permission} className="border-b border-line last:border-b-0">
                <th scope="row" className="py-2 pe-3 text-start font-regular">
                  {tPermissions.rich(permission.replace(".", "_"), { bdi })}
                </th>
                {ROLES.map((role) => {
                  const allowed = ROLE_PERMISSIONS[role].includes(permission);
                  return (
                    <td key={role} className="px-2 py-2 text-center">
                      <Icon
                        icon={allowed ? icons.confirm : icons.unchanged}
                        size="sm"
                        label={allowed ? t("allowed") : t("notAllowed")}
                        className={allowed ? "inline-block text-success-strong" : "inline-block text-fg-tertiary"}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/**
 * What is wrong in the sheet. With real accounts nobody types a name: the database takes it from the person's account,
 * so none can be missing.
 */
export function sheetErrors(
  { name, email }: { name: string; email: string },
  members: readonly Pick<Member, "email">[],
  real: boolean,
): { name: "missing" | null; email: "invalid" | "taken" | null } {
  const address = normalized(email);
  return {
    name: real || name.trim() ? null : "missing",
    email: !isEmail(address) ? "invalid" : members.some((member) => member.email === address) ? "taken" : null,
  };
}
const normalized = (email: string) => email.trim().toLowerCase();

function AddMemberSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("admin.team.addSheet");
  const tRoles = useTranslations("admin.roles");
  const { db } = useAdmin();
  const actions = useConsoleActions();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The address nobody has an account with, and which try said so: a second try that says it again is heard again. */
  const [without, setWithout] = useState<{ email: string; tries: number } | null>(null);
  /** Counts the times the sheet was closed: an answer for the one before belongs to nobody's fields. */
  const closed = useRef(0);
  const errors = sheetErrors({ name, email }, db.members, supabaseEnabled);

  const close = () => {
    closed.current += 1;
    onOpenChange(false);
    setName("");
    setEmail("");
    setRole("editor");
    setTried(false);
    setWithout(null);
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The button only looks busy: Enter in a field would ask a second time.
    if (busy) return;
    setTried(true);
    if (errors.name || errors.email) {
      document.getElementById(errors.name ? "member-name" : "member-email")?.focus();
      return;
    }
    const address = normalized(email);
    const sheet = closed.current;
    setBusy(true);
    const added = await actions.addMember({ name: name.trim(), email: address, role });
    setBusy(false);
    if (added === STEP_UP_CANCELLED) return;
    if (added === true) {
      toast({ title: supabaseEnabled ? t.markup("addedEmail", { email: address, bdi: isolate }) : t.markup("added", { name: name.trim(), bdi: isolate }), tone: "success" });
      if (sheet === closed.current) close();
    } else if (added === "notFound") {
      if (sheet === closed.current) setWithout((before) => ({ email: address, tries: (before?.tries ?? 0) + 1 }));
    } else {
      toast({ title: t("failed"), tone: "danger" });
    }
  };

  return (
    <Sheet onDragClose={haptic}
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={t("title")}
      description={t.markup("lead", { bdi: isolate })}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("cancel")}
          </Button>
          <Button variant="primary" type="submit" form="add-member-form" loading={busy}>
            {t("submit")}
          </Button>
        </>
      }
    >
      <form id="add-member-form" noValidate onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-5">
        {without ? <NoAccount key={without.tries} email={without.email} /> : null}
        {supabaseEnabled ? null : (
          <TextField id="member-name" label={t("name")} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} error={tried && errors.name ? t("nameMissing") : undefined} />
        )}
        <TextField
          id="member-email"
          label={t("email")}
          type="email"
          ltr
          icon={icons.email}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setWithout(null);
          }}
          autoComplete="off"
          inputMode="email"
          hint={t.rich("emailHint", { bdi })}
          error={tried && errors.email ? t(`emailErrors.${errors.email}`) : undefined}
        />
        <Select size="auto" label={t("role")} value={role} onValueChange={setRole} options={ROLES.map((value) => ({ value, label: tRoles(`${value}.name`) }))} />
        <p className="rounded-md bg-canvas-muted px-3 py-2 text-small text-fg-secondary">{tRoles(`${role}.description`)}</p>
      </form>
    </Sheet>
  );
}

/** What leaves the page for somebody without an account: the text, and the e-mail that holds it (lines end as RFC 6068 wants them). */
export function invitation({ email, subject, text }: { email: string; subject: string; text: string }): { text: string; href: string } {
  const to = encodeURIComponent(email).replace("%40", "@");
  return { text, href: `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replaceAll("\n", "\r\n"))}` };
}

/**
 * The person has no Linkyo account, and nothing is stored about them: a text to send them, so that they sign up first.
 * It stands above the fields, in view also where the sheet was scrolled; the focus stays with who typed.
 */
export function NoAccount({ email }: { email: string }) {
  const t = useTranslations("admin.team.addSheet");
  const tCopy = useTranslations("admin.creator");
  const locale = useLocale();
  const link = `${useOrigin()}/${locale}/signup`;
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, []);
  // Without marks of direction: the text goes into somebody else's e-mail.
  const bare = { bdi: (chunks: string) => chunks };
  const { text, href } = invitation({ email, subject: t.markup("inviteSubject", bare), text: t.markup("inviteText", { link, ...bare }) });
  return (
    <Card ref={card} tone="muted" size="sm" role="alert" className="grid grid-cols-1 gap-3 text-small">
      <p className="font-medium wrap-anywhere">
        <EmailText>{t.rich("noAccount", { email, bdi })}</EmailText>
      </p>
      <p className="text-fg-secondary">{t("inviteLead")}</p>
      <p className="rounded-md border border-line bg-surface p-3 text-small whitespace-pre-line wrap-anywhere">{t.rich("inviteText", { link, bdi })}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={icons.copy} onClick={() => void copyText(text).then((copied) => toast({ title: copied ? tCopy("copied") : tCopy("copyFailed"), tone: copied ? "success" : "danger" }))}>
          {t("inviteCopy")}
        </Button>
        <Button asChild size="sm" icon={icons.email}>
          <a href={href}>{t("inviteMail")}</a>
        </Button>
      </div>
    </Card>
  );
}
