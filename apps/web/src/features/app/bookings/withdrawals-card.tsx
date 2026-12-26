"use client";

import { Button, Card, Icon, icons, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

import { haptic } from "@/lib/haptics";
import { formatterIn } from "@/lib/time/zoned";

import { Disclosure } from "../disclosure";

import { useBookings } from "./context";
import { PLACE_LINK_LOOK } from "./place-link";
import type { Withdrawal } from "./types";
import { dayWords } from "./ui";
import { useNextFocus } from "./use-next-focus";
import { useBookingWords } from "./words";

/*
 * The declarations of withdrawal that reached the account (ADR 0143), above Übersicht's list while one is open: who, when,
 * from what, what became of the appointment and until when money goes back. Answering and paying back are the creator's; the
 * card only keeps what is not dealt with yet in sight. One that matches no booking for sure is listed all the same: it may
 * count. What was typed is shown as typed, never as a link.
 */

/** As many open ones are drawn at first; the rest is one tap away. */
const FIRST = 5;
/** An address and nothing else: what was typed never adds a subject or another recipient. */
const mailto = (email: string) => `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
const titleId = (id: string) => `withdrawal-${id}`;

/** `fallbackId`: what takes the focus once the last open one is done and the card is gone. */
export function WithdrawalsCard({ fallbackId }: { fallbackId: string }) {
  const t = useTranslations("app.bookings.withdrawals");
  const tMore = useTranslations("app.bookings");
  const words = useBookingWords();
  const { client, version, refresh } = useBookings();
  const [rows, setRows] = useState<Withdrawal[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    client.withdrawals().then(
      (next) => {
        if (live) setRows(next);
      },
      // The list below says that the place could not be read; what was read before stays.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [client, version]);

  const open = rows.filter((row) => row.doneAt === null);
  const done = rows.filter((row) => row.doneAt !== null);
  const focus = useNextFocus(
    open.map((row) => row.id),
    titleId,
    fallbackId,
  );

  async function mark(id: string, value: boolean) {
    if (!client) return;
    setBusy(id);
    try {
      await client.withdrawalDone(id, value);
      haptic();
      setRows((current) => current.map((row) => (row.id === id ? { ...row, doneAt: value ? new Date().toISOString() : null } : row)));
      if (value) toast({ title: t("marked"), action: { label: t("reopen"), onAction: () => void mark(id, false) } });
      refresh();
    } catch (error) {
      toast({ title: words.errorText(error), tone: "danger" });
    } finally {
      setBusy(null);
    }
  }

  if (open.length === 0) return null;
  const shown = all ? open : open.slice(0, FIRST);
  /** The button goes with the tap, so the focus goes on to the first of the new ones. */
  const showAll = () => {
    flushSync(() => setAll(true));
    const next = open[FIRST];
    if (next) document.getElementById(titleId(next.id))?.focus();
  };
  return (
    <div {...focus}>
      <Card as="section" size="sm" aria-labelledby="bookings-withdrawals" className="grid min-w-0 gap-4" data-withdrawals>
        <div className="grid gap-1">
          <h2 id="bookings-withdrawals" className="text-body font-semibold">
            {t("title")}
          </h2>
          <p className="text-small text-pretty text-fg-secondary">{t("lead")}</p>
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
        <ul role="list" className="grid min-w-0">
          {shown.map((row) => (
            <WithdrawalRow key={row.id} row={row} busy={busy === row.id} onMark={() => void mark(row.id, true)} />
          ))}
        </ul>
        {shown.length < open.length ? (
          <Button size="sm" variant="secondary" className="justify-self-start" onClick={showAll}>
            {tMore("more")}
          </Button>
        ) : null}
        {done.length > 0 ? (
          <Disclosure summary={t("showDone")}>
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
            <ul role="list" className="grid min-w-0 pt-3" data-withdrawals-done>
              {done.map((row) => (
                <WithdrawalRow key={row.id} row={row} busy={busy === row.id} onMark={() => void mark(row.id, false)} />
              ))}
            </ul>
          </Disclosure>
        ) : null}
      </Card>
    </div>
  );
}

export function WithdrawalRow({ row, busy, onMark }: { row: Withdrawal; busy: boolean; onMark: () => void }) {
  const t = useTranslations("app.bookings.withdrawals");
  const { locale, zone, open } = useBookings();
  const time = (at: string) => formatterIn(locale, zone, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(at));
  const date = dayWords(locale, row.refundBy);
  const what = row.outcome === "cancelled" ? t("cancelled", { date }) : row.outcome === "already" ? t("already", { date }) : row.outcome === "recorded" ? t("stays") : t("unsure");
  const booking = row.bookingId;
  const nameId = titleId(row.id);
  return (
    <li className="grid min-w-0 gap-2 border-line py-4 not-first:border-t first:pt-0 last:pb-0" data-withdrawal={row.outcome} data-focus-card={row.id}>
      <div className="grid min-w-0 gap-0.5">
        <h3 id={nameId} tabIndex={-1} className="text-body font-semibold wrap-anywhere outline-none">
          <bdi>{row.name}</bdi>
        </h3>
        <p className="text-caption text-fg-secondary">{t("received", { time: time(row.receivedAt) })}</p>
        <p className="text-caption wrap-anywhere text-fg-secondary">
          <bdi dir="ltr">{row.email}</bdi>
        </p>
      </div>
      {/* The appointment as the booking has it, else in the person's own words. */}
      {row.sure && row.serviceTitle !== null && row.startsAt !== null ? (
        <p className="text-small wrap-anywhere">
          <bdi>{row.serviceTitle}</bdi>
          {` · ${time(row.startsAt)}`}
          {row.reference ? (
            <>
              {" · "}
              <bdi dir="ltr">{row.reference}</bdi>
            </>
          ) : null}
        </p>
      ) : (
        <p dir="auto" className="text-start text-small wrap-anywhere whitespace-pre-line" data-withdrawal-contract="">
          {row.contract}
        </p>
      )}
      <p className="text-small text-pretty text-fg-secondary">{what}</p>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <Button size="sm" variant="secondary" icon={row.doneAt === null ? icons.confirm : icons.undo} loading={busy} onClick={onMark} aria-describedby={nameId}>
          {t(row.doneAt === null ? "done" : "reopen")}
        </Button>
        {booking !== null ? (
          <Button size="sm" variant="ghost" icon={icons.booking} onClick={() => open({ kind: "detail", id: booking })} aria-describedby={nameId}>
            {t("open")}
          </Button>
        ) : null}
        <a href={mailto(row.email)} className={PLACE_LINK_LOOK} aria-describedby={nameId}>
          <Icon icon={icons.email} size="sm" />
          {t("answer")}
        </a>
      </div>
    </li>
  );
}
