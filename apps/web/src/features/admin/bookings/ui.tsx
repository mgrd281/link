"use client";

import { Badge, Button, Icon, icons, RadioCard } from "@linkyo/ui";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";

import { MAIL_LOOK, mailWord } from "@/features/app/bookings/ui";
import { Screen } from "@/features/app/screen";
import { Link } from "@/i18n/navigation";

import { backToGate } from "../mfa/step-up";
import { useAdmin } from "../session";
import { useBookingsHere, useRealTeam } from "./here";
import { REASONS, type Reason, type TeamMail } from "./types";

/*
 * What the console's two booking screens, the customer's tab and the dialogs that stop an account share.
 */

export const useBookingWords = () => useTranslations("admin.bookings");
type Words = ReturnType<typeof useBookingWords>;

/**
 * Moves the focus to the heading of a part that just came or was read again, and brings the part into sight with it,
 * clear of the phone's bars (globals.css). At once: a focus that travels is lost on the way.
 */
export function showPart(headingId: string): void {
  const heading = document.getElementById(headingId);
  if (heading === null) return;
  heading.closest("section")?.scrollIntoView({ block: "nearest", behavior: "instant" });
  heading.scrollIntoView({ block: "nearest", behavior: "instant" });
  heading.focus({ preventScroll: true });
}

/** A booking's number: LY-4K7QX2 stays on one line, it does not break at its hyphen. */
export const Reference = ({ children }: { children: string }) => (
  <bdi dir="ltr" className="whitespace-nowrap">
    {children}
  </bdi>
);

/** "Buchung LY-4K7QX2 absagen?", with the number whole. */
export function askTitle(t: Words, key: "contact.askTitle" | "cancel.askTitle", reference: string): ReactNode {
  const [before, after] = t.markup(key, { reference, bdi: (chunks) => chunks }).split(reference);
  return (
    <>
      {before}
      <Reference>{reference}</Reference>
      {after}
    </>
  );
}

/** A button whose words wrap where large text leaves them no room on one line, by its size. */
export const WRAPS = {
  sm: "h-auto min-h-control-sm max-w-full py-1 whitespace-normal",
  md: "h-auto min-h-control-md max-w-full py-1 whitespace-normal",
} as const;

/** An e-mail's kind; one from a newer database reads "E-Mail". */
export const mailKind = (t: Words, kind: string): string => t(t.has(`mails.kinds.${kind}`) ? `mails.kinds.${kind}` : "mails.kinds.other");

/** An e-mail's state as a glyph and a word, as the creator sees it, in the console's own words. */
export function MailState({ mail, now }: { mail: Pick<TeamMail, "state" | "delivery"> & Partial<Pick<TeamMail, "sentAt">>; now: number }) {
  const t = useBookingWords();
  const word = mailWord(mail, now);
  const look = MAIL_LOOK[word];
  return (
    <Badge tone={look.tone} size="sm" data-mail-state={word} className="shrink-0">
      <Icon icon={look.icon} size="xs" />
      {t(`mails.states.${word}`)}
    </Badge>
  );
}

/** Label over value, two in a row from a tablet on, as a customer's own facts stand. */
export function Facts({ items }: { items: readonly { key: string; label: ReactNode; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(({ key, label, value }) => (
        <div key={key} data-fact={key} className="grid min-w-0 content-start gap-0.5">
          <dt className="text-caption text-fg-secondary">{label}</dt>
          <dd className="min-w-0 text-small wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "Warum?" with the four reasons of the log, inside the dialog that shows a contact or cancels a booking. */
export function ReasonFields({ reason, onReason }: { reason: Reason | null; onReason: (reason: Reason) => void }) {
  const t = useBookingWords();
  const name = useId();
  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-2 text-small font-semibold">{t("reason.label")}</legend>
      {REASONS.map((value) => (
        <RadioCard key={value} name={name} value={value} label={t(`reason.${value}`)} checked={reason === value} onChange={() => onReason(value)} />
      ))}
    </fieldset>
  );
}

/**
 * The member's second step in this session, which opening a contact, searching by address and cancelling need. The demo
 * has none to ask for. The database decides again; this only says so before somebody types.
 */
export function useSecondStep(): "demo" | "here" | "missing" {
  const team = useRealTeam();
  if (team === null) return "demo";
  return team.status === "ready" && team.mfa?.here === true ? "here" : "missing";
}

/** The way to the second step, for a member who put it off. */
export function SecondStepButton() {
  const t = useBookingWords();
  return (
    <Button size="sm" className={WRAPS.sm} onClick={() => void backToGate()}>
      {t("secondStep.action")}
    </Button>
  );
}

/** In place of what needs the second step, while this session does not have it. */
export function SecondStepNote({ text }: { text: "record" | "lookup" }) {
  const t = useBookingWords();
  return (
    <div data-second-step-note className="flex items-start gap-3 rounded-md bg-canvas-muted p-4">
      <Icon icon={icons.locked} size="md" className="mt-0.5 shrink-0 text-fg-secondary" />
      <div className="grid min-w-0 justify-items-start gap-3">
        <div className="grid gap-1">
          <p className="text-small font-semibold">{t("secondStep.title")}</p>
          <p className="text-small text-pretty text-fg-secondary">{t(`secondStep.${text}`)}</p>
        </div>
        <SecondStepButton />
      </div>
    </div>
  );
}

/** What an address of Buchungen shows: only `here` asks the database for anything. */
export function useBookingsGate(): "here" | "loading" | "hidden" | "missing" {
  const { can } = useAdmin();
  const here = useBookingsHere();
  const team = useRealTeam();
  if (!can("bookings.view")) return "hidden";
  if (here) return "here";
  return team?.status === "loading" ? "loading" : "missing";
}

/** In place of a screen that is not for this member, or not there yet: why, and the way back. */
function Closed({ title, lead, icon }: { title: string; lead: string; icon: ReactNode }) {
  const t = useTranslations("admin.customers");
  return (
    <Screen title={title} lead={lead}>
      <div className="grid justify-items-center gap-4 rounded-xl border border-dashed border-line-strong p-8 text-center">
        {icon}
        <Button asChild icon={ArrowLeft}>
          <Link href="/admin">{t("toOverview")}</Link>
        </Button>
      </div>
    </Screen>
  );
}

/** An editor, or an owner looking at the console as one: nothing is asked of the database. */
export function BookingsHidden() {
  const t = useBookingWords();
  return <Closed title={t("hidden.title")} lead={t("hidden.lead")} icon={<Icon icon={icons.hide} size="lg" className="text-fg-secondary" />} />;
}

/** The website has the bookings, its database does not have the team's functions yet. */
export function BookingsMissing() {
  const t = useBookingWords();
  return <Closed title={t("missing.title")} lead={t("missing.body")} icon={<Icon icon={icons.booking} size="lg" className="text-fg-secondary" />} />;
}
