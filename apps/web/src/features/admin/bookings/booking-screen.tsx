"use client";

import { Button, cn, ConfirmDialog, EmptyState, Icon, IconButton, icons, Skeleton, toast } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { StatusChip } from "@/features/app/bookings/status";
import { mailStamp, mailWord } from "@/features/app/bookings/ui";
import { Panel, Screen } from "@/features/app/plain-screen";
import { clockOptions, formatLongDay, formatMinutes, zoneLabel } from "@/features/bookings/format";
import { useNow } from "@/features/directions/poster/live-island";
import { Link } from "@/i18n/navigation";
import { copyText } from "@/lib/clipboard";
import { supabaseEnabled } from "@/lib/supabase/config";
import { dayIn, formatterIn } from "@/lib/time/zoned";

import { bdi, isolate, ltr } from "../bidi";
import { useKnownCustomer } from "../customers/queries";
import { DemoNote } from "../customers/ui";
import { EmailText } from "../email-text";
import { WRAPS } from "../fits";
import { STEP_UP_CANCELLED } from "../mfa/step-up";
import { LoadFailed } from "../orders/load";
import { useAdmin } from "../session";
import { bookingsTeam, errorWord, type Answer, type Refusal } from "./actions";
import { onSignOut, watchContact } from "./contact-clock";
import { lastLookup } from "./last-lookup";
import { useBooking } from "./read";
import { cancelText, mayResend, type BookingRecord, type Contact, type Reason, type TeamMail } from "./types";
import { askTitle, BookingsHidden, BookingsMissing, Facts, mailKind, MailState, ReasonFields, SecondStepNote, showPart, useBookingsGate, useBookingWords, useSecondStep } from "./ui";

/**
 * Every time on this screen is on the creator's clock, as the appointment is. `elsewhere`: that clock by name where the
 * member's own shows another time; the list of e-mails with problems they come from is on theirs.
 */
function useTimes(record: BookingRecord) {
  const locale = useLocale();
  const zone = record.creator.timeZone ?? "UTC";
  const start = new Date(record.startsAt);
  const today = new Date();
  const thisYear = dayIn(zone, today).slice(0, 4);
  const clockName = zoneLabel(locale, zone, today);
  /** The year only where it is another one. */
  const stamp = (at: string) => {
    const date = new Date(at);
    const year = dayIn(zone, date).startsWith(thisYear) ? {} : ({ year: "numeric" } as const);
    return formatterIn(locale, zone, { day: "numeric", month: "short", ...year, ...clockOptions(locale, zone) }).format(date);
  };
  return {
    day: formatLongDay(locale, dayIn(zone, start)),
    clock: formatterIn(locale, zone, clockOptions(locale, zone)).formatRange(start, new Date(record.endsAt)),
    length: formatMinutes(locale, record.minutes),
    zone: zoneLabel(locale, zone, start),
    elsewhere: clockName === zoneLabel(locale, new Intl.DateTimeFormat().resolvedOptions().timeZone, today) ? null : clockName,
    stamp,
  };
}

// ── What it is ──────────────────────────────────────────────────────────────────────────────────

function Person({ record }: { record: BookingRecord }) {
  const t = useBookingWords();
  const { visitor, visitorGone } = record;
  if (visitor === null) return <span className="text-fg-secondary">{t(`record.gone.${visitorGone ?? "retention"}`)}</span>;
  return (
    <span className="grid gap-0.5">
      <bdi className="justify-self-start">{visitor.name}</bdi>
      {visitor.email === null ? (
        <span>{t("record.noEmail")}</span>
      ) : (
        <bdi dir="ltr" className="min-w-0 justify-self-start wrap-anywhere">
          <EmailText>{visitor.email}</EmailText>
        </bdi>
      )}
      <span className="text-caption text-fg-secondary">{t("record.masked")}</span>
    </span>
  );
}

function BookingFacts({ record, id }: { record: BookingRecord; id: string }) {
  const t = useBookingWords();
  const tPlace = useTranslations("booking.block.places");
  const times = useTimes(record);
  const { creator } = record;
  const { customer } = useKnownCustomer(creator.id);
  const kind = record.placeKind === null ? null : tPlace(record.placeKind);
  // A place the creator never named has its kind's word for a name.
  const place = record.placeLabel === kind ? null : record.placeLabel;
  const page = <bdi dir="ltr">{`@${creator.username}`}</bdi>;
  return (
    <Panel id={id} title={t("record.facts")} action={<StatusChip status={record.status} />}>
      <Facts
        items={[
          {
            key: "when",
            label: t("record.when"),
            value: (
              <span className="grid gap-0.5">
                <span className="font-semibold">{times.day}</span>
                <span>
                  {times.clock} · {times.length}
                </span>
                <span className="text-caption text-fg-secondary">{times.zone}</span>
              </span>
            ),
          },
          { key: "person", label: t("record.person"), value: <Person record={record} /> },
          { key: "service", label: t("record.service"), value: <bdi>{record.service}</bdi> },
          {
            key: "place",
            label: t("record.place"),
            value:
              kind === null && place === null ? (
                "–"
              ) : (
                <span className="grid gap-0.5">
                  {kind === null ? null : <span>{kind}</span>}
                  {place === null ? null : <bdi className="justify-self-start">{place}</bdi>}
                </span>
              ),
          },
          {
            key: "page",
            label: t("record.page"),
            // An account the member cannot open (deleted meanwhile) is a plain name.
            value: customer ? (
              <Link
                href={`/admin/customers/${creator.id}`}
                className="-my-3 inline-flex min-h-touch-target items-center rounded-sm font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring"
              >
                {page}
              </Link>
            ) : (
              page
            ),
          },
          {
            key: "created",
            label: t("record.created"),
            value: (
              <span className="grid gap-0.5">
                <span>{times.stamp(record.createdAt)}</span>
                <span className="text-caption text-fg-secondary">{t(`record.sources.${record.source}`)}</span>
              </span>
            ),
          },
        ]}
      />
    </Panel>
  );
}

// ── The person's details in clear ───────────────────────────────────────────────────────────────

/** The one place that holds them. They leave the state with it (`watchContact`, "Ausblenden", another read). */
function ContactPanel({ contact, id, onHide }: { contact: Contact; id: string; onHide: () => void }) {
  const t = useBookingWords();
  const row = (key: keyof Contact) => {
    const value = contact[key];
    const label = t(`contact.${key}`);
    return (
      <div key={key} data-contact={key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-b border-line py-2">
        <dt className="text-caption text-fg-secondary">{label}</dt>
        <dd className="col-start-1 min-w-0 text-body wrap-anywhere">{value ? <bdi dir={key === "name" ? "auto" : "ltr"}>{key === "email" ? <EmailText>{value}</EmailText> : value}</bdi> : <span className="text-fg-secondary">{t("contact.none")}</span>}</dd>
        {value ? (
          <dd className="col-start-2 row-span-2 row-start-1">
            <IconButton
              icon={icons.copy}
              label={t("contact.copy", { label })}
              onClick={() => void copyText(value).then((done) => toast(done ? { title: t("contact.copied", { label }), tone: "success" } : { title: t("errors.failed"), tone: "danger" }))}
            />
          </dd>
        ) : null}
      </div>
    );
  };
  return (
    <Panel id={id} title={t("contact.title")}>
      <div data-contact-panel className="grid min-w-0 grid-cols-1 gap-4">
        <dl className="grid min-w-0 grid-cols-1">{(["name", "email", "phone"] as const).map(row)}</dl>
        <p className="text-small text-pretty text-fg-secondary">{t("contact.note")}</p>
        <Button icon={icons.hide} className={cn(WRAPS.md, "justify-self-start max-sm:w-full")} onClick={onHide}>
          {t("contact.hide")}
        </Button>
      </div>
    </Panel>
  );
}

// ── Its e-mails and its history ─────────────────────────────────────────────────────────────────

function Clock({ zone }: { zone: string | null }) {
  const t = useBookingWords();
  return zone === null ? null : (
    <p data-clock className="text-caption text-pretty text-fg-secondary">
      {t.rich("record.clock", { zone, bdi })}
    </p>
  );
}

function Mails({ record, id, busy, onResend }: { record: BookingRecord; id: string; busy: string | null; onResend: ((mail: TeamMail) => void) | null }) {
  const t = useBookingWords();
  const times = useTimes(record);
  // Its own clock: the customers' `now` is 0 while they load or could not be read, and an old mail would then look new.
  const now = useNow() ?? 0;
  const { mails, resendsLeft, visitorGone } = record;
  const again = onResend === null ? [] : mails.filter((mail) => mayResend(mail, mails));
  return (
    <Panel id={id} title={t("mails.title")}>
      <Clock zone={mails.length === 0 ? null : times.elsewhere} />
      {mails.length === 0 ? (
        // Deleting the visitor's details takes the records of the e-mails along: "none yet" would be wrong.
        <p className="text-small text-fg-secondary">{t(visitorGone === null ? "mails.none" : "mails.deleted")}</p>
      ) : (
        <ul data-mails className="grid min-w-0 grid-cols-1">
          {mails.map((mail) => {
            const kind = mailKind(t, mail.kind);
            const stamp = mailStamp(mail);
            return (
              <li key={mail.id} data-mail={mail.kind} className="grid min-w-0 gap-1 border-b border-line py-3 first:pt-0 last:border-0 last:pb-0">
                <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 text-small font-semibold">{kind}</span>
                  <MailState mail={mail} now={now} />
                </span>
                <span className="text-caption text-fg-secondary">
                  {t(mail.recipient === "visitor" ? "mails.toVisitor" : "mails.toOwner")} · {t(`mails.${stamp.word}`, { time: times.stamp(stamp.at) })}
                </span>
                {mailWord(mail, now) === "unknown" ? <p className="text-caption text-pretty">{t("mails.unknownHint")}</p> : null}
                {onResend !== null && resendsLeft > 0 && again.includes(mail) ? (
                  <Button size="sm" icon={icons.send} aria-label={t("mails.resendLabel", { kind })} loading={busy === mail.id} disabled={busy !== null && busy !== mail.id} className={cn(WRAPS.sm, "mt-1 justify-self-start")} onClick={() => onResend(mail)}>
                    {t("mails.resend")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {again.length > 0 && resendsLeft === 0 ? (
        <p data-resend-limit className="flex items-start gap-2 text-small text-pretty text-fg-secondary">
          <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
          {t("errors.limitResend")}
        </p>
      ) : null}
    </Panel>
  );
}

function History({ record }: { record: BookingRecord }) {
  const t = useBookingWords();
  const tOverview = useTranslations("admin.overview");
  const times = useTimes(record);
  return (
    <Panel title={t("history.title")}>
      <Clock zone={times.elsewhere} />
      {record.events.length === 0 ? <p className="text-small text-fg-secondary">{tOverview("noActivity")}</p> : null}
      <ol data-history className="grid min-w-0 grid-cols-1 gap-4">
        {record.events.map((event, index) => (
          <li key={`${event.at}-${String(index)}`} data-event={event.action} className="grid min-w-0 gap-0.5 border-s border-line-strong ps-3">
            <span className="text-small font-semibold">
              {event.action === "moved" && event.oldStartsAt !== null && event.newStartsAt !== null
                ? t("history.moved", { from: times.stamp(event.oldStartsAt), to: times.stamp(event.newStartsAt) })
                : t(t.has(`history.actions.${event.action}`) ? `history.actions.${event.action}` : "history.actions.other")}
            </span>
            <span className="text-caption text-fg-secondary">
              {times.stamp(event.at)} · {t.rich(`history.actors.${event.actor}`, { bdi })}
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

// ── The screen ──────────────────────────────────────────────────────────────────────────────────

const COLUMNS = "grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";

function Loading() {
  return (
    <div aria-busy data-booking="loading" className={COLUMNS}>
      <Skeleton className="h-32 rounded-lg" />
      <Skeleton className="h-32 rounded-lg" />
    </div>
  );
}

/** After these the booking stands otherwise than the screen says: it is read again. */
const READ_AGAIN: readonly Refusal[] = ["too_late", "notFound", "gone", "state", "unclear", "limitResend", "unread"];

function Booking({ record, refresh }: { record: BookingRecord; refresh: () => Promise<void> }) {
  const t = useBookingWords();
  const { can } = useAdmin();
  const step = useSecondStep();
  const manage = can("bookings.manage");
  const ids = useId();
  const [asking, setAsking] = useState<"contact" | "cancel" | null>(null);
  const [reasons, setReasons] = useState<{ contact: Reason | null; cancel: Reason | null }>({ contact: null, cancel: null });
  /** "contact", "cancel" or the id of the e-mail that goes out again. */
  const [busy, setBusy] = useState<string | null>(null);
  // Held with the record it was opened on: with every new read of the booking the details are gone.
  const [opened, setOpened] = useState<{ contact: Contact; on: BookingRecord } | null>(null);
  const [hidden, setHidden] = useState(false);
  const { reference } = record;
  // The booking was read again (after an action of the member): the details leave with it, and the page says so.
  if (opened !== null && opened.on !== record) {
    setOpened(null);
    setHidden(true);
  }
  const contact = manage && opened?.on === record ? opened.contact : null;
  const showing = contact !== null;

  const hide = () => {
    const inside = document.getElementById(`${ids}-contact`)?.closest("section")?.contains(document.activeElement) === true;
    // At once: on `pagehide` the browser keeps a picture of what stands now.
    flushSync(() => {
      setOpened(null);
      setHidden(true);
    });
    if (inside) document.getElementById(`${ids}-open`)?.focus();
  };
  const latestHide = useRef(hide);
  useEffect(() => {
    latestHide.current = hide;
  });
  useEffect(() => {
    if (!showing) return undefined;
    showPart(`${ids}-contact`);
    return watchContact(() => latestHide.current(), { page: window, view: document, signedOut: onSignOut });
  }, [showing, ids]);

  // An action may take its own button away, and so may a booking that changed meanwhile; the focus then goes to the
  // heading of the part it belonged to.
  const lost = useRef<string | null>(null);
  useEffect(() => {
    const part = lost.current;
    lost.current = null;
    if (part !== null && (part === "facts" || document.activeElement === null || document.activeElement === document.body)) showPart(`${ids}-${part}`);
  }, [record, ids]);

  // One at a time: while an action runs, the others stand back where everybody sees it. A question that opened all the
  // same would close on a call nobody makes.
  const ask = (question: "contact" | "cancel") => {
    if (busy === null) setAsking(question);
  };
  /** Runs one action and says how it ended; what it did is read from the booking. */
  const run = async <T,>(name: string, work: () => Promise<Answer<T> | typeof STEP_UP_CANCELLED>, done: (answer: { ok: true } & T) => void | Promise<void>) => {
    if (busy !== null) return;
    setBusy(name);
    try {
      const answer = await work();
      // The closed code dialog has said so.
      if (answer === STEP_UP_CANCELLED) return;
      if (answer.ok) {
        await done(answer);
        return;
      }
      const word = errorWord(answer.error);
      if (word !== null) toast({ title: t(`errors.${word}`), tone: "danger" });
      if ((READ_AGAIN as readonly string[]).includes(answer.error)) {
        lost.current = name === "contact" || name === "cancel" ? "facts" : "mails";
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  const openContact = (reason: Reason) =>
    run(
      "contact",
      () => bookingsTeam.contact(reference, reason),
      (answer) => {
        setReasons((before) => ({ ...before, contact: null }));
        setHidden(false);
        setOpened({ contact: answer.contact, on: record });
      },
    );
  const cancel = (reason: Reason) =>
    run(
      "cancel",
      () => bookingsTeam.cancel(reference, reason),
      async (answer) => {
        setReasons((before) => ({ ...before, cancel: null }));
        const silent = !answer.mailed && record.status !== "pending_code";
        toast({ title: t(!supabaseEnabled ? "cancel.demo" : silent ? "cancel.doneNoMail" : "cancel.done"), tone: "success" });
        lost.current = "facts";
        await refresh();
      },
    );
  const resend = (mail: TeamMail) =>
    void run(
      mail.id,
      () => bookingsTeam.resend(record, mail),
      async () => {
        toast({ title: t(supabaseEnabled ? "mails.resent" : "mails.resentDemo"), tone: "success" });
        lost.current = "mails";
        await refresh();
      },
    );

  const mayOpen = record.visitor !== null && !showing;
  const reason = asking === null ? null : reasons[asking];
  const confirm = () => {
    if (asking === null || reason === null) return;
    setAsking(null);
    void (asking === "contact" ? openContact(reason) : cancel(reason));
  };
  const reasonFields = asking === null ? null : <ReasonFields reason={reason} onReason={(value) => setReasons((before) => ({ ...before, [asking]: value }))} />;

  return (
    <div data-booking={record.reference} className={COLUMNS}>
      <div className="min-w-0">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <BookingFacts record={record} id={`${ids}-facts`} />
          {manage && (mayOpen || record.cancellable) ? (
            <Panel title={t("record.actions")}>
              <div data-booking-actions className="grid min-w-0 grid-cols-1 gap-4">
                {step === "missing" ? (
                  <SecondStepNote text="record" />
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                    {mayOpen ? (
                      <Button id={`${ids}-open`} icon={icons.preview} className={WRAPS.md} loading={busy === "contact"} disabled={busy !== null && busy !== "contact"} onClick={() => ask("contact")}>
                        {t("contact.open")}
                      </Button>
                    ) : null}
                    {record.cancellable ? (
                      <Button variant="destructive" icon={icons.cancelBooking} className={cn(WRAPS.md, "border border-line-strong")} loading={busy === "cancel"} disabled={busy !== null && busy !== "cancel"} onClick={() => ask("cancel")}>
                        {t("cancel.open")}
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>
            </Panel>
          ) : null}
          {contact ? <ContactPanel contact={contact} id={`${ids}-contact`} onHide={hide} /> : null}
        </div>
        <p role="status" className="text-small text-fg-secondary">
          {hidden && !showing ? <span className="mt-6 block">{t("contact.hiddenNews")}</span> : null}
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-1 content-start gap-6">
        <Mails record={record} id={`${ids}-mails`} busy={busy} onResend={manage ? resend : null} />
        <History record={record} />
      </div>
      <ConfirmDialog
        open={asking === "contact"}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={askTitle(t, "contact.askTitle", reference)}
        description={t("contact.askBody")}
        confirmLabel={t("contact.confirm")}
        cancelLabel={t("back")}
        destructive={false}
        confirmDisabled={reason === null}
        initialFocus="first-field"
        onConfirm={confirm}
      >
        {reasonFields}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "cancel"}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={askTitle(t, "cancel.askTitle", reference)}
        description={t(`cancel.${cancelText(record)}`)}
        confirmLabel={t("cancel.confirm")}
        cancelLabel={t("cancel.keep")}
        confirmDisabled={reason === null}
        initialFocus="first-field"
        onConfirm={confirm}
      >
        {reasonFields}
      </ConfirmDialog>
    </div>
  );
}

function Frame({ reference, children }: { reference: string; children: ReactNode }) {
  const t = useBookingWords();
  return (
    <Screen title={isolate(reference)} wide back={{ href: "/admin/bookings", label: t("title") }}>
      {children}
    </Screen>
  );
}

/** To the page's title, once what had the focus is gone with the rest of the page. */
const focusTitle = () => document.querySelector<HTMLElement>("#main h1")?.focus();

function Read({ reference }: { reference: string }) {
  const t = useBookingWords();
  const { state, reload, refresh } = useBooking(reference);
  const record = state.status === "ready" ? state.data : null;
  // The list somebody comes back to says the same as the booking they looked at.
  useEffect(() => {
    if (record) lastLookup.seen(record);
  }, [record]);
  // Reading it again after an action may fail: then the notice stands where the booking and its buttons stood.
  const failed = state.status === "failed";
  useEffect(() => {
    if (failed && document.activeElement === document.body) focusTitle();
  }, [failed]);
  if (state.status === "missing") return <BookingsMissing />;
  return (
    <Frame reference={reference}>
      <div className="grid min-w-0 grid-cols-1 gap-6">
        {state.status === "loading" ? <Loading /> : null}
        {failed ? (
          <LoadFailed
            onRetry={() => {
              // The button goes with its notice, at once.
              focusTitle();
              reload();
            }}
          />
        ) : null}
        {state.status === "unknown" ? (
          <EmptyState
            framed
            headingLevel={2}
            icon={icons.booking}
            title={t("record.missing.title")}
            description={t.rich("record.missing.lead", { reference, bdi: ltr })}
            action={
              <Button asChild variant="primary" icon={icons.search}>
                <Link href="/admin/bookings">{t("record.missing.action")}</Link>
              </Button>
            }
          />
        ) : null}
        {record ? <Booking record={record} refresh={refresh} /> : null}
        <DemoNote>{t("demo")}</DemoNote>
      </div>
    </Frame>
  );
}

/**
 * One booking for the team (`/admin/bookings/LY-…`): what it is, what was mailed, what happened to it, and the three
 * things a member can do: open the contact, cancel it, send an e-mail again. The person who booked is masked by the
 * database until a member asks for them with a reason.
 */
export function BookingScreen({ reference }: { reference: string }) {
  const gate = useBookingsGate();
  if (gate === "hidden") return <BookingsHidden />;
  if (gate === "missing") return <BookingsMissing />;
  if (gate === "loading") {
    return (
      <Frame reference={reference}>
        <Loading />
      </Frame>
    );
  }
  return <Read key={reference} reference={reference} />;
}
