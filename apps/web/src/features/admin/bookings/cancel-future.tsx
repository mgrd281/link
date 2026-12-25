"use client";

import { Button, Icon, icons, Spinner, toast, type ToastInput } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { SwitchRow } from "@/features/app/switch-row";
import { supabaseEnabled } from "@/lib/supabase/config";

import { WRAPS } from "../fits";
import { STEP_UP_CANCELLED, type StepUpCancelled } from "../mfa/step-up";
import type { Loaded } from "../orders/load";
import { useAdmin } from "../session";
import { bookingsTeam, errorWord, type Answer, type FutureCancelled, type Refusal } from "./actions";
import { useBookingsHere } from "./here";
import { useAccountBookings } from "./read";
import type { AccountBookings } from "./types";
import { useSecondStep } from "./ui";

/*
 * "Künftige Buchungen absagen" in the dialogs that stop an account (ADR 0110 §15, programme B8): suspend, take the page
 * offline, hide the bookings. The stop and the cancellation are two calls. The stop comes first, exactly as without
 * bookings, because it is urgent and can be undone; the cancellation can not, asks for a fresh code and follows once
 * the stop is in force. The switch starts off whatever the stop is: cancelling many people's appointments is a decision
 * of its own. So nothing is cancelled that the dialog did not show as "on" when it was confirmed; and a suspension that
 * could not offer the switch says that the bookings stand.
 */

export type Stop = "suspend" | "hide_block" | "unpublish";

/** Before the member decides, nothing is cancelled: not even after a suspension, which can be a mistake or be lifted. */
export const CANCEL_FUTURE_DEFAULT: Record<Stop, boolean> = { suspend: false, hide_block: false, unpublish: false };

/** How long the dialog's button waits for the count: a stop is urgent and never hangs on it. */
export const COUNT_WAIT = 5000;

export type CancelField = "none" | "counting" | "unknown" | "needsStep" | "switch";

/**
 * What the dialog shows. `waited`: the count did not come in time, and the dialog said that the bookings stay. An
 * answer after that brings no switch, or a suspension confirmed in that moment would cancel what the member just read
 * would stay; "count again" brings it.
 */
export function cancelField(seen: { asked: boolean; step: "demo" | "here" | "missing"; read: { status: "off" } | Loaded<AccountBookings>; waited: boolean }): CancelField {
  const { read } = seen;
  if (!seen.asked || read.status === "off") return "none";
  if (read.status === "failed") return "unknown";
  if (read.status === "loading") return seen.waited ? "unknown" : "counting";
  if (!read.data.configured || read.data.upcoming === 0) return "none";
  if (seen.step === "missing") return "needsStep";
  return seen.waited ? "unknown" : "switch";
}

/** An untouched switch stands as it starts; a touched one keeps the member's choice when the decision changes. */
export const switchOn = (stop: Stop, touched: boolean | null): boolean => touched ?? CANCEL_FUTURE_DEFAULT[stop];

/**
 * What follows a stop that is in force: the cancellation, only for a switch that was on the screen and on; or a word
 * that the bookings stand, where the member asked for it or suspended the account and the dialog had no switch to offer
 * (no count, no second step). A switch left off is a choice: nothing to say.
 */
export function afterStop(stop: Stop | null, field: CancelField, on: boolean): "cancel" | "say" | "nothing" {
  if (field === "none") return "nothing";
  if (field === "switch") return on ? "cancel" : "nothing";
  return on || stop === "suspend" ? "say" : "nothing";
}

/** Whether the creator heard of the cancellation, as the second line of "done"; nothing where there is nothing to say. */
export function creatorWord(mailed: FutureCancelled["creatorMailed"]): "future.creatorMailed" | "future.creatorNotMailed" | "future.creatorUnclear" | undefined {
  if (mailed === undefined) return undefined;
  if (mailed === null) return "future.creatorUnclear";
  return mailed ? "future.creatorMailed" : "future.creatorNotMailed";
}

/**
 * How the toast of "done" looks. A creator who did not hear of it, or may not have, has to be written to: that stays until
 * it is closed and never looks like a success.
 */
export const doneLook = (cancelled: number, why: string | undefined): Pick<ToastInput, "tone" | "lasting"> =>
  why === "future.creatorNotMailed" || why === "future.creatorUnclear" ? { tone: "danger", lasting: true } : { tone: cancelled > 0 ? "success" : "neutral" };

/** Keys under `admin.bookings`. `why`: what kept it from happening, or whether the creator heard of it, said with it. */
type Say = (
  key: "future.done" | "future.notDone" | "future.unclear",
  more?: { count?: number; why?: `errors.${Exclude<Refusal, "unread">}` | NonNullable<ReturnType<typeof creatorWord>> },
) => void;

/** Cancels when the switch was on, and says how it went. Asked once: a lost answer is never sent again (actions.ts). */
export async function finishStop(on: boolean, cancel: () => Promise<Answer<FutureCancelled> | StepUpCancelled>, say: Say): Promise<void> {
  if (!on) return;
  const answer = await cancel().catch((): { ok: false; error: "unread" } => ({ ok: false, error: "unread" }));
  if (answer === STEP_UP_CANCELLED) {
    say("future.notDone");
    return;
  }
  if (answer.ok) {
    const why = creatorWord(answer.creatorMailed);
    say("future.done", { count: answer.cancelled, ...(why ? { why } : {}) });
    return;
  }
  const word = errorWord(answer.error);
  if (word === null) say("future.unclear");
  else say("future.notDone", { why: `errors.${word}` });
}

/**
 * "Künftige Buchungen absagen" in a dialog that stops an account. `customer` null: nothing to ask. `busy`: the stop is
 * on its way with the switch as it was, so the switch stands still.
 */
export function useCancelFuture(
  customer: { id: string; username: string } | null,
  stop: Stop | null,
  busy = false,
): {
  /** The switch or what stands in its place; null when there is nothing to say. */
  field: ReactNode;
  /** Still counting: the dialog's button waits, at most five seconds. */
  counting: boolean;
  /**
   * After the stop succeeded: cancels when the switch is on, and says how it went. It belongs to the render it was
   * pressed in and touches no state of the dialog, which is closed by then.
   */
  after: () => Promise<void>;
  /** The stop was in force already, by somebody else: nothing is cancelled here, and this says so. */
  stand: () => void;
} {
  const t = useTranslations("admin.bookings");
  const { can } = useAdmin();
  const here = useBookingsHere();
  const step = useSecondStep();
  const asked = customer !== null && stop !== null && here && can("bookings.manage");
  const id = asked ? customer.id : null;
  const { state: read, reload } = useAccountBookings(id);
  const [touched, setTouched] = useState<boolean | null>(null);
  const [waited, setWaited] = useState(false);
  // Another account, or none for a while (another block is chosen): its count starts over, the member's choice stays.
  const [counted, setCounted] = useState(id);
  if (counted !== id) {
    setCounted(id);
    setWaited(false);
  }
  const waiting = id !== null && read.status === "loading" && !waited;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaited(true), COUNT_WAIT);
    return () => clearTimeout(timer);
  }, [waiting, id]);

  const shows = cancelField({ asked, step, read, waited });
  const upcoming = read.status === "ready" ? read.data.upcoming : 0;
  const on = stop !== null && switchOn(stop, touched);
  const box = useRef<HTMLDivElement>(null);

  const say: Say = (key, more) =>
    void toast({
      title: key === "future.done" ? t(key, { count: more?.count ?? 0 }) : t(key),
      ...(more?.why ? { description: t(more.why) } : {}),
      ...(key === "future.done" ? doneLook(more?.count ?? 0, more?.why) : { tone: "danger" }),
    });
  const after = async () => {
    const next = afterStop(stop, shows, on);
    if (next === "say") say("future.notDone");
    if (next !== "cancel" || !customer) return;
    // The dialog is closed, and many bookings take a while: until the answer is in, this says what is going on. The
    // demo answers at once.
    const arrived = supabaseEnabled ? toast({ title: t("future.running"), lasting: true }) : undefined;
    await finishStop(
      on,
      () => bookingsTeam.cancelFuture(customer, upcoming),
      (...result) => {
        arrived?.();
        say(...result);
      },
    );
  };
  const stand = () => {
    if (afterStop(stop, shows, on) !== "nothing") say("future.notDone");
  };

  // One region from "counting" to the switch, so a screen reader hears what came of the count, and "count again" can
  // leave the focus in it when its button goes.
  const field =
    shows === "none" ? null : (
      <div ref={box} role="status" tabIndex={-1} data-future-field={shows} className="rounded-md focus-visible:focus-ring">
        {shows === "switch" ? (
          <SwitchRow label={t("future.label")} description={t("future.hint", { count: upcoming })} checked={on} onChecked={setTouched} disabled={busy} />
        ) : shows === "counting" ? (
          <p className="flex items-center gap-2 text-small text-fg-secondary">
            <Spinner />
            {t("future.counting")}
          </p>
        ) : (
          <div className="grid justify-items-start gap-3 rounded-md border border-line bg-surface p-3">
            <p className="flex items-start gap-2 text-small">
              <Icon icon={shows === "needsStep" ? icons.locked : icons.error} size="sm" className="mt-0.5 shrink-0 text-fg-secondary" />
              {shows === "needsStep" ? t("future.needsStep") : t("future.unknown")}
            </p>
            {shows === "unknown" ? (
              <Button
                size="sm"
                icon={icons.refresh}
                className={WRAPS.sm}
                onClick={() => {
                  box.current?.focus();
                  setWaited(false);
                  reload();
                }}
              >
                {t("future.retry")}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    );

  return { field, counting: shows === "counting", after, stand };
}
