"use client";

import { Badge, Banner, Button, cn, ConfirmDialog, Icon, icons, personOffIcon, Sheet, Skeleton, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { zoneLabel } from "@/features/bookings/format";
import { lastWithdrawDay } from "@/features/bookings/withdraw-until";
import { buildCalendar } from "@/lib/ics";
import { haptic } from "@/lib/haptics";
import { formatterIn, offsetMinutes } from "@/lib/time/zoned";

import { TextAreaInput } from "../form";

import { SwitchRow } from "../switch-row";
import { ownerCalendarEvent } from "./calendar-file";
import { cancelBooking } from "./cancel";
import { useBookings } from "./context";
import { MoveView } from "./move-view";
import { shownMails } from "./reminder-choice";
import { FreshChip, MailChip, StatusChip } from "./status";
import type { BookingDetail, BookingEvent, BookingMail, OwnerWarning } from "./types";
import { canResend, dayWords, isLive, mailStamp, newKey, noMailsWord, proofWord, saveFile } from "./ui";
import { useBookingWords } from "./words";

/*
 * A booking's detail (ADR 0110 §14): a sheet on phones and tablets, the kit Sheet's side pane from `lg`. Reference,
 * service, place, the time in the account's zone with the visitor's zone line, "Gebucht von" (tap to copy), the status
 * history, the state of each e-mail (`mailWord`: "Wartet", "Unterwegs", "Zugestellt", … and "Unklar" with what to do)
 * with "Erneut senden" where it failed, and the actions the booking's state allows. "Verschieben" is a view pushed
 * inside the same sheet, with "‹ Zurück" at each level. A paid booking a visitor made also shows what was agreed about the
 * right to withdraw, and that a withdrawal arrived (ADR 0143). "Absagen" goes through `cancelBooking` (cancel.ts) only.
 */

type Dialog = "cancel" | "decline" | "noShow" | "forget" | null;

export function DetailSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useTranslations("app.bookings");
  const tEdit = useTranslations("app.edit");
  const tStatus = useTranslations("booking.status");
  const words = useBookingWords();
  const { client, refresh, version, fresh, say } = useBookings();
  const [detail, setDetail] = useState<BookingDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [step, setStep] = useState<"detail" | "move">("detail");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [lapsed, setLapsed] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState("");
  const [forgetAll, setForgetAll] = useState(false);
  // The move: the chosen start, its warnings once the save came back with them, and its idempotency key.
  const [choice, setChoice] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<OwnerWarning[] | null>(null);
  const [moveKey, setMoveKey] = useState(newKey);
  const [dateOpen, setDateOpen] = useState(false);

  const [attempt, setAttempt] = useState(0);
  // A cancellation in flight: the dialog does not open again and a second confirm sends nothing (cancel.ts).
  const cancelling = useRef(false);

  // A new booking opens at its detail.
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    if (id) {
      setStep("detail");
      setProblem(null);
      setLapsed(false);
      setChoice(null);
      setWarnings(null);
      setDateOpen(false);
    }
  }

  // The booking reads again when the place does (an action, focus, the timer) and on "Erneut versuchen".
  useEffect(() => {
    if (!client || !id) return undefined;
    let live = true;
    client.detail(id).then(
      (next) => {
        if (!live) return;
        setDetail(next);
        setMissing(next === null);
        setFailed(null);
      },
      (error: unknown) => {
        if (live) setFailed(words.errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [client, id, words, version, attempt]);

  const close = () => {
    onClose();
    setDetail(null);
    setMissing(false);
  };
  const name = detail ? words.name(detail) : "";

  /**
   * Runs an action, says what happened, reads the booking and the place again. With `refreshOnError` a refusal reads
   * them too, so the sheet shows how the booking stands now (someone else may have changed it).
   */
  async function act(label: string, work: () => Promise<void>, { refreshOnError = false } = {}) {
    setBusy(label);
    setProblem(null);
    try {
      await work();
      haptic();
      refresh();
    } catch (error) {
      setProblem(words.errorText(error));
      if (refreshOnError) refresh();
    } finally {
      setBusy(null);
    }
  }

  // What really happens (ADR 0110 §14): the person is told by e-mail, or the owner has to tell them.
  const mailNote = (mailed: boolean) => (mailed ? t("toast.mailed", { name }) : detail?.visitorEmail ? t("toast.mailCapped", { name }) : t("toast.noMail", { name }));

  const accept = () =>
    act("accept", async () => {
      if (!client || !detail) return;
      const answer = await client.decide(detail.id, true, null);
      if (!answer.decided) {
        setLapsed(true);
        say(t("detail.lapsed"));
        return;
      }
      toast({ title: t("toast.accepted"), description: mailNote(answer.mailed) });
    });

  const confirmDialog = () => {
    if (!client || !detail) return;
    const text = message.trim() ? message.trim() : null;
    const which = dialog;
    setDialog(null);
    setMessage("");
    if (which === "cancel" && !cancelling.current) {
      cancelling.current = true;
      // One request to POST /api/bookings/owner, which writes the person's cancellation e-mail (plan B5). Pending shows
      // on "Absagen"; a lost answer is settled by reading the booking, never by cancelling again.
      void act(
        "cancel",
        async () => {
          const answer = await cancelBooking(client, detail.id, text);
          toast({ title: t("toast.cancelled"), description: mailNote(answer.mailed) });
        },
        { refreshOnError: true },
      ).finally(() => {
        cancelling.current = false;
      });
    }
    if (which === "decline")
      void act("decline", async () => {
        const answer = await client.decide(detail.id, false, text);
        if (!answer.decided) {
          setLapsed(true);
          say(t("detail.lapsed"));
          return;
        }
        toast({ title: t("toast.declined"), description: mailNote(answer.mailed) });
      });
    if (which === "noShow")
      void act("noShow", async () => {
        await client.noShow(detail.id);
        toast({ title: t("toast.noShow") });
      });
    if (which === "forget")
      void act("forget", async () => {
        const count = await client.forget(detail.id, forgetAll);
        toast({ title: t("toast.forgotten", { count }) });
      });
  };

  async function saveMove(override: boolean) {
    if (!client || !detail || !choice || !detail.optionId) return;
    const optionId = detail.optionId;
    setBusy("move");
    setProblem(null);
    try {
      const answer = await client.move({ booking: detail.id, startsAt: choice, optionId, key: moveKey, override });
      if (!answer.saved) {
        setWarnings(answer.warnings);
        return;
      }
      haptic();
      toast({ title: t("toast.moved"), description: mailNote(answer.mailed) });
      setStep("detail");
      setChoice(null);
      setWarnings(null);
      setMoveKey(newKey());
      setDateOpen(false);
      refresh();
    } catch (error) {
      setProblem(words.errorText(error));
    } finally {
      setBusy(null);
    }
  }

  const pick = (start: string) => {
    setChoice(start);
    setWarnings(null);
    setProblem(null);
    // A different time is a different move: a key of its own (the server refuses one key for two requests).
    setMoveKey(newKey());
  };

  const toCalendar = () => {
    if (!detail) return;
    const text = buildCalendar({
      prodId: "-//Linkyo//Bookings//EN",
      events: [ownerCalendarEvent(detail, { reference: t("detail.reference"), request: tStatus("requested") }, new Date())],
    });
    saveFile(text, `${detail.reference}.ics`, "text/calendar;charset=utf-8");
  };

  const moving = step === "move" && detail !== null;
  const back = () => {
    // Back at each level (DG11): the open date picker first, then the detail.
    if (dateOpen) setDateOpen(false);
    else {
      setStep("detail");
      setWarnings(null);
      setProblem(null);
    }
  };
  const confirmLabel = warnings && warnings.length > 0 ? t("move.anyway") : t("move.save");
  const canSaveMove = Boolean(choice) && Boolean(detail?.optionId);

  return (
    <>
      <Sheet
        open={id !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={moving ? <span className="max-xs:text-small max-xs:font-semibold">{t("move.title")}</span> : detail ? name : t("detail.title")}
        description={!moving && detail ? `${detail.reference} · ${detail.serviceTitle}` : undefined}
        closeLabel={tEdit("close")}
        step={step}
        back={moving ? { label: t("back"), onBack: back } : undefined}
        confirm={moving ? { label: confirmLabel, onConfirm: () => void saveMove(Boolean(warnings?.length)), busy: busy === "move", disabled: !canSaveMove } : undefined}
        footer={
          moving ? (
            <>
              <Button variant="ghost" onClick={back}>
                {t("back")}
              </Button>
              <Button variant="primary" loading={busy === "move"} disabled={!canSaveMove} onClick={() => void saveMove(Boolean(warnings?.length))}>
                {confirmLabel}
              </Button>
            </>
          ) : undefined
        }
        detent="large"
      >
        <div data-booking-detail={detail?.id} className="grid grid-cols-1 gap-6">
          {problem ? (
            <Banner status="danger" title={problem} announce="assertive" />
          ) : null}
          {failed ? (
            <Banner status="danger" title={failed} action={<Button size="sm" variant="secondary" onClick={() => setAttempt((current) => current + 1)}>{t("retry")}</Button>} />
          ) : missing ? (
            <p className="text-body text-fg-secondary">{t("detail.missing")}</p>
          ) : !detail ? (
            <div className="grid gap-3" aria-busy>
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : moving ? (
            <MoveView detail={detail} choice={choice} onChoice={pick} warnings={warnings} dateOpen={dateOpen} onDateOpen={setDateOpen} />
          ) : (
            <DetailBody
              detail={detail}
              fresh={fresh.has(detail.id)}
              lapsed={lapsed}
              busy={busy}
              onMove={() => {
                setStep("move");
                setChoice(null);
                setWarnings(null);
                setMoveKey(newKey());
              }}
              onAccept={() => void accept()}
              onDialog={(which) => {
                if (which === "cancel" && cancelling.current) return;
                setMessage("");
                setForgetAll(false);
                setDialog(which);
              }}
              onCalendar={toCalendar}
              onResend={(mail) =>
                void act(`resend-${mail.id}`, async () => {
                  if (!client) return;
                  await client.resend(mail.id);
                  toast({ title: t("toast.resent") });
                })
              }
            />
          )}
        </div>
      </Sheet>
      {detail ? (
        <ConfirmDialog
          open={dialog !== null}
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          title={dialog ? t(`dialogs.${dialog}.title`) : ""}
          description={
            dialog === "cancel" || dialog === "decline"
              ? detail.visitorEmail
                ? t(`dialogs.${dialog}.mailed`, { name })
                : t(`dialogs.${dialog}.noMail`, { name })
              : dialog
                ? t(`dialogs.${dialog}.body`, { name })
                : ""
          }
          confirmLabel={dialog ? t(`dialogs.${dialog}.confirm`) : ""}
          cancelLabel={t(dialog === "cancel" ? "dialogs.keep" : "dialogs.back")}
          destructive={dialog === "cancel" || dialog === "decline" || dialog === "forget"}
          onConfirm={confirmDialog}
          initialFocus={(dialog === "cancel" || dialog === "decline") && detail.visitorEmail ? "first-field" : "cancel"}
        >
          {(dialog === "cancel" || dialog === "decline") && detail.visitorEmail ? (
            <TextAreaInput label={t("dialogs.message", { name })} hint={t("dialogs.messageHint")} value={message} onValue={setMessage} max={500} rows={3} />
          ) : null}
          {dialog === "forget" && detail.visitorEmail ? (
            <SwitchRow label={t("dialogs.forget.all", { name })} checked={forgetAll} onChecked={setForgetAll} />
          ) : null}
          {dialog === "forget" && (detail.agreement !== null || forgetAll) ? (
            <p className="text-small text-pretty text-fg-secondary" data-forget-proof="">
              {t(`dialogs.forget.${forgetAll || detail.agreement === null ? "proof" : proofWord(detail.agreement)}`)}
            </p>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/** One fact of the booking: a label and its value, as a definition list's pair (`wide`: across both columns). */
function Fact({ label, children, wide = false, marker }: { label: string; children: ReactNode; wide?: boolean; marker?: string }) {
  return (
    <div className={cn("grid gap-0.5", wide && "sm:col-span-2")} {...(marker ? { [`data-${marker}`]: "" } : {})}>
      <dt className="text-caption text-fg-secondary">{label}</dt>
      <dd className="text-body wrap-anywhere">{children}</dd>
    </div>
  );
}

/** A value of "Gebucht von": a tap copies it, and says so. */
function Copyable({ label, value, dir }: { label: string; value: string; dir?: "ltr" | "auto" }) {
  const t = useTranslations("app.bookings.detail");
  return (
    <div className="grid gap-0.5">
      <dt className="text-caption text-fg-secondary">{label}</dt>
      <dd>
        <button
          type="button"
          className="-mx-2 inline-flex min-h-touch-target max-w-full items-center gap-2 rounded-sm px-2 text-start text-body transition-colors duration-micro hover:bg-hover focus-visible:focus-ring"
          aria-label={t("copy", { label, value })}
          onClick={() => {
            // Missing outside a secure context, whatever the types say.
            const clipboard = navigator.clipboard as Clipboard | undefined;
            void clipboard?.writeText(value).then(
              () => toast({ title: t("copied", { label }) }),
              () => undefined,
            );
          }}
        >
          <bdi dir={dir ?? "auto"} className="min-w-0 wrap-anywhere">
            {value}
          </bdi>
          <Icon icon={icons.copy} size="sm" className="shrink-0 text-fg-tertiary" />
        </button>
      </dd>
    </div>
  );
}

export function DetailBody({
  detail,
  fresh,
  lapsed,
  busy,
  onMove,
  onAccept,
  onDialog,
  onCalendar,
  onResend,
}: {
  detail: BookingDetail;
  fresh: boolean;
  lapsed: boolean;
  busy: string | null;
  onMove: () => void;
  onAccept: () => void;
  onDialog: (dialog: Exclude<Dialog, null>) => void;
  onCalendar: () => void;
  onResend: (mail: BookingMail) => void;
}) {
  const t = useTranslations("app.bookings");
  const words = useBookingWords();
  const { zone, locale, now, reminders } = useBookings();
  const historyId = useId();
  const mailsId = useId();
  // Reminder rows only while reminders are on: the database keeps them either way (ADR 0110 §12, honest reminders).
  const mails = shownMails(detail.mails, reminders);
  const start = new Date(detail.startsAt);
  const started = start.getTime() <= now;
  const ended = Date.parse(detail.endsAt) <= now;
  const live = isLive(detail.status);
  const name = words.name(detail);
  const visitorZone = detail.visitorTimeZone && offsetMinutes(detail.visitorTimeZone, start) !== offsetMinutes(zone, start) ? detail.visitorTimeZone : null;
  const theirs = visitorZone ? formatterIn(locale, visitorZone, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).formatRange(start, new Date(detail.endsAt)) : null;
  const stamp = (at: string) => formatterIn(locale, zone, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(at));
  // A waiting e-mail's due time, a sent one's send time (a reminder written weeks ahead never looks stuck, F10).
  const mailTime = (mail: BookingMail) => {
    const { word, at } = mailStamp(mail);
    return word === "created" ? stamp(at) : t(`mail.at.${word}`, { time: stamp(at) });
  };
  const hasPerson = [detail.visitorName, detail.visitorEmail, detail.visitorPhone, detail.visitorAddress, detail.visitorNote].some(Boolean);

  const { agreement } = detail;

  const canDecide = detail.status === "requested";
  const canMove = (detail.status === "requested" || detail.status === "confirmed") && !ended;
  const canCancel = live && !ended && detail.status !== "requested";
  const canNoShow = (detail.status === "confirmed" || detail.status === "completed") && started;
  const canCalendar = (detail.status === "confirmed" || detail.status === "requested") && !ended;
  const canForget = hasPerson && !(live && !ended);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip status={detail.status} />
        {agreement?.withdrawnAt ? (
          <Badge tone="outline" size="sm" data-withdrawn="">
            <Icon icon={icons.undo} size="xs" />
            {t("detail.withdrawn")}
          </Badge>
        ) : null}
        {fresh ? <FreshChip /> : null}
        {detail.noShows > 0 ? (
          <Badge tone="danger" size="sm">
            <Icon icon={personOffIcon} size="xs" />
            {t("detail.noShows", { count: detail.noShows })}
          </Badge>
        ) : null}
        {detail.flagged ? (
          <Badge tone="outline" size="sm">
            <Icon icon={icons.warning} size="xs" />
            {t("detail.flagged")}
          </Badge>
        ) : null}
      </div>
      {/* The visible record: the place's one live region already says it (`say`), so the banner stays silent. */}
      {lapsed ? <Banner status="warning" title={t("detail.lapsed")} announce="off" /> : null}
      {detail.status === "requested" && detail.expiresAt ? (
        <p className="text-small text-fg-secondary">{t("detail.answerBy", { time: stamp(detail.expiresAt) })}</p>
      ) : null}

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Fact label={t("detail.when")}>
          <span className="grid gap-0.5">
            <span>{words.when(detail)}</span>
            <span className="text-small text-fg-secondary">{zoneLabel(locale, zone, start)}</span>
            {theirs && visitorZone ? (
              <span className="text-small text-fg-secondary" data-visitor-zone>
                {t("detail.theirTime", { name, time: theirs, zone: zoneLabel(locale, visitorZone, start) })}
              </span>
            ) : null}
          </span>
        </Fact>
        <Fact label={t("detail.service")}>
          {detail.serviceTitle} · {words.minutes(detail.minutes)}
        </Fact>
        <Fact label={t("detail.place")}>
          <span className="grid gap-0.5">
            <span>
              {detail.placeLabel || words.placeKind(detail.placeKind)}
            </span>
            {detail.placeDetail ? <span className="text-small text-fg-secondary">{detail.placeDetail}</span> : null}
          </span>
        </Fact>
        <Fact label={t("detail.price")}>{words.price(detail)}</Fact>
        <Fact label={t("detail.reference")}>
          <bdi dir="ltr">{detail.reference}</bdi>
        </Fact>
        {agreement === null ? null : agreement.withdrawal === "standard" ? (
          <>
            {/* A request has no contract yet, so no period runs. */}
            {agreement.withdrawUntil ? (
              <Fact label={t("detail.withdrawUntil")} marker="withdraw-until">
                {dayWords(locale, lastWithdrawDay(agreement.withdrawUntil))}
              </Fact>
            ) : null}
            {agreement.earlyAt ? (
              <Fact label={t("detail.early")} marker="early">
                {t("detail.earlyValue", { time: stamp(agreement.earlyAt) })}
              </Fact>
            ) : null}
          </>
        ) : (
          <Fact label={t("detail.right")} marker="no-right">
            {t("detail.noRight")}
          </Fact>
        )}
        {agreement?.withdrawnAt ? (
          <Fact label={t("detail.withdrawnAt")} marker="withdrawn-at">
            {stamp(agreement.withdrawnAt)}
          </Fact>
        ) : null}
        {/* What the description said then, which the service may say no longer. */}
        {agreement?.serviceDescription ? (
          <Fact label={t("detail.agreed")} wide marker="agreed">
            <span dir="auto" className="whitespace-pre-line">
              {agreement.serviceDescription}
            </span>
          </Fact>
        ) : null}
        {detail.source === "owner" ? <Fact label={t("detail.source")}>{t("detail.byYou")}</Fact> : null}
        {/* The manage page tells the person "{name} sieht, was du hier schreibst" (B5 review F3). */}
        {detail.status === "cancelled_visitor" && detail.cancelReason ? (
          <Fact label={t("detail.cancelReason")} wide marker="cancel-reason">
            <span dir="auto" className="whitespace-pre-line">
              {detail.cancelReason}
            </span>
          </Fact>
        ) : null}
      </dl>

      <section aria-labelledby={`${historyId}-person`} className="grid gap-3">
        <h3 id={`${historyId}-person`} className="text-small font-semibold text-fg-secondary">
          {t("detail.bookedBy")}
        </h3>
        {hasPerson ? (
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {detail.visitorName ? <Copyable label={t("detail.name")} value={detail.visitorName} /> : null}
            {detail.visitorEmail ? <Copyable label={t("detail.email")} value={detail.visitorEmail} dir="ltr" /> : null}
            {detail.visitorPhone ? <Copyable label={t("detail.phone")} value={detail.visitorPhone} dir="ltr" /> : null}
            {detail.visitorAddress ? <Copyable label={t("detail.address")} value={detail.visitorAddress} /> : null}
            {detail.visitorNote ? <Copyable label={t("detail.note")} value={detail.visitorNote} /> : null}
          </dl>
        ) : (
          <p className="text-small text-fg-secondary">{t("detail.forgotten")}</p>
        )}
      </section>

      <div className="flex flex-wrap gap-2" data-detail-actions>
        {canDecide ? (
          <>
            <Button size="md" variant="primary" icon={icons.confirm} loading={busy === "accept"} onClick={onAccept}>
              {t("actions.accept")}
            </Button>
            <Button size="md" variant="secondary" loading={busy === "decline"} onClick={() => onDialog("decline")}>
              {t("actions.decline")}
            </Button>
          </>
        ) : null}
        {canMove ? (
          <Button size="md" variant="secondary" icon={icons.reschedule} onClick={onMove} disabled={!detail.optionId}>
            {t("actions.move")}
          </Button>
        ) : null}
        {canCancel ? (
          <Button size="md" variant="secondary" icon={icons.cancelBooking} loading={busy === "cancel"} onClick={() => onDialog("cancel")}>
            {t("actions.cancel")}
          </Button>
        ) : null}
        {canNoShow && detail.status !== "no_show" ? (
          <Button size="md" variant="secondary" icon={personOffIcon} loading={busy === "noShow"} onClick={() => onDialog("noShow")}>
            {t("actions.noShow")}
          </Button>
        ) : null}
        {canCalendar ? (
          <Button size="md" variant="ghost" icon={icons.addToCalendar} onClick={onCalendar}>
            {t("actions.calendar")}
          </Button>
        ) : null}
        {canForget ? (
          <Button size="md" variant="destructive" icon={icons.delete} loading={busy === "forget"} onClick={() => onDialog("forget")}>
            {t("actions.forget")}
          </Button>
        ) : null}
      </div>
      {canMove && !detail.optionId ? <p className="text-small text-fg-secondary">{t("move.optionGone")}</p> : null}

      <section aria-labelledby={historyId} className="grid gap-3">
        <h3 id={historyId} className="text-small font-semibold text-fg-secondary">
          {t("history.title")}
        </h3>
        <ol className="grid gap-2" data-history>
          {detail.events.map((event, index) => (
            <li key={`${event.at}-${String(index)}`} className="grid gap-0.5 border-s border-line-strong ps-3">
              <span className="text-small">
                <HistoryLine event={event} name={name} />
              </span>
              <span className="text-caption text-fg-secondary">{stamp(event.at)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby={mailsId} className="grid gap-3">
        <h3 id={mailsId} className="text-small font-semibold text-fg-secondary">
          {t("mail.title")}
        </h3>
        {mails.length === 0 ? (
          <p className="text-small text-fg-secondary">{t(`mail.${noMailsWord(detail)}`)}</p>
        ) : (
          // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it
          <ul role="list" className="grid gap-2" data-mails>
            {mails.map((mail) => {
              const resendable = canResend(mail, detail, now);
              return (
                <li key={mail.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-mail={mail.kind}>
                  <span className="min-w-0 flex-1 text-small">
                    {words.mailKind(mail.kind)}
                    <span className="text-fg-secondary">
                      {" "}
                      · {t(mail.recipient === "owner" ? "mail.toYou" : "mail.toThem", { name })} · {mailTime(mail)}
                    </span>
                  </span>
                  <MailChip mail={mail} now={now} />
                  {resendable ? (
                    <Button size="sm" variant="secondary" icon={icons.send} loading={busy === `resend-${mail.id}`} onClick={() => onResend(mail)}>
                      {t("mail.resend")}
                    </Button>
                  ) : null}
                  {/* MAIL-1: an attempt nobody could settle is never sent again; the owner is told to check. */}
                  {mail.state === "unknown" ? (
                    <p className="basis-full text-caption text-fg-secondary" data-mail-hint>
                      {mail.recipient === "owner" ? t("mail.unknown.you") : t("mail.unknown.them", { name })}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

/** "Gebucht · Lea Brandt", "Verschoben: 10:00 → 11:00 · von dir": who did what. */
function HistoryLine({ event, name }: { event: BookingEvent; name: string }) {
  const words = useBookingWords();
  const { locale, zone } = useBookings();
  const time = (at: string | null) => (at ? formatterIn(locale, zone, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(at)) : "");
  const { what, actor } = words.history(event, time, name);
  return (
    <>
      {what}
      <span className="text-fg-secondary"> · {actor}</span>
    </>
  );
}
