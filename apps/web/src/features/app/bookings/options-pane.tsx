"use client";

import { Banner, Button, Card, Icon, icons, Segmented, Skeleton, toast } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { accountStore, useSignedIn } from "@/features/account/store";
import { isEmail, legalStatus, missingLegalFields } from "@/features/app/legal";
import { avvHref, isAvvVersion, type AvvVersion } from "@/features/legal/avv-versions";
import { dayIn } from "@/lib/time/zoned";
import { touchSegmented } from "@/lib/touch";

import { TextAreaInput, TextInput } from "../form";
import { FieldGroup, FormActions, ListGroup, ListRow, PickerRow, SegmentedRow } from "../list";
import { usePublishing } from "../publishing/publishing-context";
import { SwitchRow } from "../switch-row";
import { useSite } from "../site-context";

import { acceptDpa } from "./accept-dpa";
import { reasonWord } from "./agreement";
import { CalendarsGroup, useCalendars } from "./calendars-group";
import { useBookings } from "./context";
import { DpaTerms, ltr } from "./dpa-terms";
import { useKeptDraft } from "./kept-draft";
import { takeBookingNotice } from "./notice";
import { bookingsPaneHref } from "./panes";
import { PaidWay } from "./paid-note";
import { PlaceLink } from "./place-link";
import { RemindersGroup } from "./reminders-group";
import { spanText } from "./span";
import { cardAsked, MISSING_TITLE_ID, PAYMENT_FIELD_ID, reasonTitleId, TEXTS_TITLE_ID, textsAsked, toMissing, toTexts } from "./to-missing";
import type { BookingSettings, BookingsState, CalendarConnection, GateReason } from "./types";
import { dayWords } from "./ui";
import { useNextFocus } from "./use-next-focus";
import { useSave } from "./use-save";
import { useBookingWords } from "./words";

/*
 * Optionen (ADR 0110 §14): the switch "Buchungen annehmen" with every reason visitors cannot book yet, each with its
 * action; the rules (notice, window, step, daily cap, cut-off, reschedules, approval); the fields (phone, note); the
 * texts (cancellation terms, payment note); the messages (the notification address with its code check, "Antworten an
 * mich weiterleiten", "Diskrete E-Mails"); the legal state (legal notice, AVV, the health question); retention; "Auf
 * meiner Seite zeigen"; and the reminders (`RemindersGroup`), only while `siteState().bookingReminders` is on (the switch
 * LINKYO_BOOKING_REMINDERS and a fresh job heartbeat, read by the place's layout): while it is off nothing here speaks of
 * reminders. After the rules come the calendars (`CalendarsGroup`): the bookings in the owner's calendar, and the busy
 * times of the owner's calendars on the page.
 */

const NOTICES = [0, 60, 120, 240, 720, 1440, 2880, 10080];
const WINDOWS = [7, 14, 30, 60, 90, 180, 365];
const STEPS = [5, 10, 15, 20, 30, 60];
const CAPS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50];
const CUT_OFFS = [0, 60, 120, 240, 720, 1440, 2880, 4320, 10080];
const RETENTION = [30, 90, 365] as const;
const SETTINGS_LEGAL_HREF = "/app/settings/legal";
const SETTINGS_VISIBILITY_HREF = "/app/settings/visibility";

const ACCEPT_TITLE_ID = "bookings-accept";
const LEGAL_TITLE_ID = "bookings-legal";
const DPA_TITLE_ID = "bookings-dpa";

/** A sheet that closes gives focus back in a timer; what comes after it waits a little longer. */
const FOCUS_MS = 60;
/** By then a sheet that is gone has given it back, on a slow phone too. */
const SETTLED_MS = 1000;

/** A choice that keeps a stored value that is not among the presets. */
const withCurrent = (presets: readonly number[], current: number | null) => [...new Set(current === null ? presets : [...presets, current])].sort((a, b) => a - b);


export function OptionsPane() {
  const t = useTranslations("app.bookings");
  const words = useBookingWords();
  const { state, failure, refresh, reminders } = useBookings();
  const calendars = useCalendars();
  if (!state) {
    return failure ? (
      <Banner
        status="danger"
        title={words.errorText(failure)}
        action={
          <Button size="sm" variant="secondary" onClick={refresh}>
            {t("retry")}
          </Button>
        }
      />
    ) : (
      <div className="grid gap-3" aria-busy>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-32 w-full rounded-lg" />
      </div>
    );
  }
  return (
    <div className="grid min-w-0 grid-cols-1 gap-8" data-bookings-options>
      <AcceptGroup state={state} calendars={calendars.list} />
      <RulesGroup settings={state.settings} />
      <CalendarsGroup settings={state.settings} calendars={calendars} />
      <FieldsGroup settings={state.settings} />
      <TextsGroup settings={state.settings} />
      <MessagesGroup state={state} />
      {reminders ? <Reminders settings={state.settings} /> : null}
      <LegalGroup state={state} />
      <RetentionGroup settings={state.settings} />
      <PageGroup settings={state.settings} />
    </div>
  );
}

/** `calendars`: the owner's own (null until they are read), one of which may keep the page from offering any time. */
export function AcceptGroup({ state, calendars }: { state: BookingsState; calendars: readonly CalendarConnection[] | null }) {
  const t = useTranslations("app.bookings.options");
  const tNotice = useTranslations("app.bookings.notice");
  const { account } = useSignedIn();
  const tGate = useTranslations("app.bookings.gate");
  const { client, locale, zone } = useBookings();
  const { busy, run } = useSave();
  const { settings } = state;
  const missing = state.reasons.filter((reason) => reason !== "disabled");
  const focus = useNextFocus(missing, reasonTitleId, ACCEPT_TITLE_ID);
  // "Zu den Optionen" of a sheet that names the contract or the health answer: to that card, with the focus. "Zu den
  // Texten" of a note on paid services: to the words on how to pay.
  useEffect(() => {
    const card = cardAsked(window.location.hash);
    if (card === null && !textsAsked(window.location.hash)) return undefined;
    const settled = new AbortController();
    let timer = 0;
    const jump = () => {
      // The sheet the link stood in is still moving out.
      if (document.querySelector("[role=dialog][data-state=closed]")) {
        timer = window.setTimeout(jump, FOCUS_MS);
        return;
      }
      const title = card === null ? toTexts() : toMissing(card);
      // Once it is gone the sheet gives the focus to the page, on a slow phone only after this: the card takes it back.
      document.getElementById("main")?.addEventListener("focus", () => title?.focus({ preventScroll: true }), { once: true, signal: settled.signal });
      timer = window.setTimeout(() => settled.abort(), SETTLED_MS);
      // As the shell's jumps: a reload starts at the top again.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    timer = window.setTimeout(jump, FOCUS_MS);
    return () => {
      window.clearTimeout(timer);
      settled.abort();
    };
  }, []);
  // The gate knows nothing of it: open, and still no time to book (`busyClosed` in the slot engine).
  const unread = settings.busyStale === "closed" && (calendars?.some((calendar) => calendar.stale) ?? false);
  const description = state.open ? t(unread ? "accept.unread" : "accept.open") : settings.enabled ? t("accept.waiting") : t("accept.off");
  return (
    <div className="grid min-w-0 gap-4" data-accept>
      {state.dpa.graceUntil ? (
        <Banner status="warning" title={t("dpa.graceTitle")} announce="off">
          {t("dpa.grace", { date: dayWords(locale, dayIn(zone, new Date(state.dpa.graceUntil))) })}
        </Banner>
      ) : null}
      <ListGroup title={t("accept.title")} titleId={ACCEPT_TITLE_ID}>
        <SwitchRow
          icon={icons.booking}
          label={t("accept.label")}
          description={description}
          checked={settings.enabled}
          busy={busy}
          onChecked={(enabled) => {
            if (!client) return;
            void run((revision) => client.saveSettings({ enabled }, revision), enabled ? t("accept.savedOn") : t("accept.savedOff")).then((saved) => {
              // The first switch-on says that the page now shows "Termin buchen" (ADR 0110 §7), once.
              if (saved && enabled && takeBookingNotice(account.id))
                toast({ title: tNotice("text"), action: { label: tNotice("change"), onAction: () => document.getElementById("bookings-page")?.scrollIntoView({ block: "center" }) } });
            });
          }}
        />
      </ListGroup>
      {missing.length > 0 ? (
        <section aria-labelledby={MISSING_TITLE_ID} className="grid min-w-0 gap-2" {...focus}>
          <h2 id={MISSING_TITLE_ID} tabIndex={-1} className="px-4 text-small font-semibold text-fg-secondary outline-none">
            {t("missing")}
          </h2>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
          <ul role="list" className="grid min-w-0 gap-3">
            {missing.map((reason) => (
              <Card as="li" size="sm" key={reason} className="grid min-w-0 gap-3" data-gate-reason={reason} data-focus-card={reason}>
                {/* Focus comes here from "Kalender hinzufügen" and "Buchung eintragen", and from a card that is done. */}
                <h3 id={reasonTitleId(reason)} tabIndex={-1} className="flex items-start gap-2 text-body font-semibold outline-none">
                  <Icon icon={icons.warning} size="sm" className="mt-1 shrink-0" />
                  {tGate(`reasons.${reasonWord(reason, state)}`)}
                </h3>
                <ReasonAction reason={reason} state={state} />
              </Card>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ReasonAction({ reason, state }: { reason: Exclude<GateReason, "disabled">; state: BookingsState }) {
  const t = useTranslations("app.bookings.options");
  const tPaid = useTranslations("app.bookings.gate.paid");
  const publishing = usePublishing();
  switch (reason) {
    case "not_public":
      return publishing?.available && publishing.manual ? (
        <div className="grid gap-3">
          <p className="text-small text-fg-secondary">{t("reasons.notPublicManual")}</p>
          <Button variant="primary" icon={icons.send} className="justify-self-start" onClick={publishing.openSheet}>
            {t("reasons.publish")}
          </Button>
        </div>
      ) : (
        <p className="text-small text-fg-secondary">{t("reasons.notPublic")}</p>
      );
    case "paused":
      return (
        <div className="grid gap-1">
          <p className="text-small text-fg-secondary">{t("reasons.paused")}</p>
          <PlaceLink href={SETTINGS_VISIBILITY_HREF} icon={icons.settings}>
            {t("reasons.toVisibility")}
          </PlaceLink>
        </div>
      );
    case "hidden":
      return <p className="text-small text-fg-secondary">{t("reasons.hidden")}</p>;
    case "stopped":
      return <p className="text-small text-fg-secondary">{t("reasons.stopped")}</p>;
    case "legal":
      return <LegalFix />;
    case "dpa":
      return <DpaFix version={state.dpa.newest} />;
    case "health":
      return <HealthQuestion answer={state.settings.healthAnswer} />;
    case "services":
      return (
        <div className="grid gap-1">
          <p className="text-small text-fg-secondary">{t("reasons.services")}</p>
          <PlaceLink href={bookingsPaneHref("services")} icon={icons.booking}>
            {t("reasons.toServices")}
          </PlaceLink>
        </div>
      );
    case "phone":
      return (
        <div className="grid gap-1">
          <p className="text-small text-fg-secondary">{tPaid("phone")}</p>
          <PaidWay reason="phone" />
        </div>
      );
    case "payment":
      return (
        <div className="grid gap-3">
          <p className="text-small text-fg-secondary">{tPaid("payment")}</p>
          <Button size="sm" variant="secondary" icon={icons.edit} className="justify-self-start" onClick={() => toTexts()}>
            {t("reasons.toTexts")}
          </Button>
        </div>
      );
  }
}

/** The legal notice's missing fields, inline (`missingLegalFields`), saved to the legal notice itself. */
function LegalFix() {
  const t = useTranslations("app.bookings.options");
  const tSettings = useTranslations("app.settings");
  const { site } = useSignedIn();
  const { refresh } = useBookings();
  const missing = missingLegalFields(site.legal);
  const [draft, setDraft] = useState(() => ({ name: site.legal.name, address: site.legal.address, email: site.legal.email }));
  const [tried, setTried] = useState(false);
  const labels = { name: tSettings("legalName"), address: tSettings("legalAddress"), email: tSettings("legalEmail") } as const;
  const wrong = {
    name: draft.name.trim().length < 2 ? t("legal.name") : undefined,
    address: draft.address.trim() === "" ? t("legal.address") : undefined,
    email: isEmail(draft.email) ? undefined : t("legal.email"),
  };
  const save = () => {
    setTried(true);
    if (missing.some((field) => wrong[field])) return;
    const result = accountStore.updateSite((current) => ({ ...current, legal: { ...current.legal, ...draft } }));
    if (!result.ok) {
      toast({ title: tSettings("saveFailed"), tone: "danger" });
      return;
    }
    toast({ title: tSettings("legalSaved"), tone: "success" });
    // The place is read again once the notice is saved; if that fails it is on its way as ever.
    void accountStore.flush().then(refresh, refresh);
  };
  // Saved: the notice applies at once, also under manual publishing (`public_page`). Only this read is older.
  if (missing.length === 0) return <p className="text-small text-fg-secondary">{t("legal.wait")}</p>;
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      data-legal-fix
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="text-small text-fg-secondary">{t("legal.lead")}</p>
      {missing.map((field) =>
        field === "address" ? (
          <TextAreaInput key={field} label={labels.address} value={draft.address} onValue={(address) => setDraft((current) => ({ ...current, address }))} max={300} rows={2} error={tried ? wrong.address : undefined} />
        ) : (
          <TextInput
            key={field}
            label={labels[field]}
            value={draft[field]}
            onValue={(value) => setDraft((current) => ({ ...current, [field]: value }))}
            error={tried ? wrong[field] : undefined}
            type={field === "email" ? "email" : "text"}
            autoComplete={field === "email" ? "email" : "name"}
            ltr={field === "email"}
          />
        ),
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary">
          {t("legal.save")}
        </Button>
        <PlaceLink href={SETTINGS_LEGAL_HREF} icon={icons.document}>
          {t("legal.all")}
        </PlaceLink>
      </div>
    </form>
  );
}

/** "Akzeptieren" of the version shown above it, the contract and the booking part of the AGB together. */
function DpaAccept({ version }: { version: AvvVersion }) {
  const t = useTranslations("app.bookings.options");
  const { client } = useBookings();
  const { busy, run } = useSave();
  return (
    <Button
      variant="primary"
      size="sm"
      loading={busy}
      onClick={() => {
        if (client) void run(() => acceptDpa(client, version), t("dpa.accepted"));
      }}
    >
      {t("dpa.accept")}
    </Button>
  );
}

/** The newest version, to read and to accept (`DpaTerms`). */
function DpaFix({ version }: { version: string | null }) {
  return (
    <div className="grid min-w-0 gap-3" data-dpa>
      <DpaTerms version={version}>{(shown) => <DpaAccept version={shown} />}</DpaTerms>
    </div>
  );
}

/** Health data, other specially protected details or professional secrecy (ADR 0110 §17): "Ja" keeps the offer closed. */
function HealthQuestion({ answer }: { answer: "no" | "yes" | null }) {
  const t = useTranslations("app.bookings.options");
  const { client } = useBookings();
  const { run } = useSave();
  return (
    <div className="grid min-w-0 gap-3" data-health>
      <p className="text-small text-pretty">{t("health.question")}</p>
      <Segmented
        label={t("health.label")}
        value={answer ?? ""}
        onValueChange={(next) => {
          if (client && next !== answer && (next === "no" || next === "yes")) void run(() => client.answerHealth(next), t("health.saved"));
        }}
        options={[
          { value: "no", label: t("health.no") },
          { value: "yes", label: t("health.yes") },
        ]}
        className={`justify-self-start ${touchSegmented}`}
      />
      {answer === "yes" ? <Banner status="info" title={t("health.closedTitle")} announce="off">{t("health.closed")}</Banner> : null}
    </div>
  );
}

function RulesGroup({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.rules");
  const { client, locale } = useBookings();
  const { run } = useSave();
  const save = (patch: Partial<BookingSettings>) => {
    if (client) void run((revision) => client.saveSettings(patch, revision), t("saved"));
  };
  const days = (count: number) => spanText(locale, count * 1440);
  return (
    <ListGroup title={t("title")} footer={t("footer")}>
      <PickerRow
        icon={icons.time}
        label={t("notice")}
        value={String(settings.minNoticeMinutes)}
        options={withCurrent(NOTICES, settings.minNoticeMinutes).map((minutes) => ({ value: String(minutes), label: minutes === 0 ? t("noNotice") : spanText(locale, minutes) }))}
        onValue={(value) => save({ minNoticeMinutes: Number(value) })}
      />
      <PickerRow
        icon={icons.event}
        label={t("window")}
        value={String(settings.maxDaysAhead)}
        options={withCurrent(WINDOWS, settings.maxDaysAhead).map((count) => ({ value: String(count), label: days(count) }))}
        onValue={(value) => save({ maxDaysAhead: Number(value) })}
      />
      <PickerRow
        icon={icons.duration}
        label={t("step")}
        value={settings.slotStepMinutes === null ? "duration" : String(settings.slotStepMinutes)}
        options={[{ value: "duration", label: t("stepDuration") }, ...STEPS.map((minutes) => ({ value: String(minutes), label: t("every", { span: spanText(locale, minutes) }) }))]}
        onValue={(value) => save({ slotStepMinutes: value === "duration" ? null : Number(value) })}
      />
      <PickerRow
        icon={icons.booking}
        label={t("cap")}
        value={settings.dailyCap === null ? "none" : String(settings.dailyCap)}
        options={[{ value: "none", label: t("noCap") }, ...withCurrent(CAPS, settings.dailyCap).map((count) => ({ value: String(count), label: t("perDay", { count }) }))]}
        onValue={(value) => save({ dailyCap: value === "none" ? null : Number(value) })}
      />
      <PickerRow
        icon={icons.cancelBooking}
        label={t("cutOff")}
        value={String(settings.cancelUntilMinutes)}
        options={withCurrent(CUT_OFFS, settings.cancelUntilMinutes).map((minutes) => ({ value: String(minutes), label: minutes === 0 ? t("untilStart") : t("before", { span: spanText(locale, minutes) }) }))}
        onValue={(value) => save({ cancelUntilMinutes: Number(value) })}
      />
      <PickerRow
        icon={icons.reschedule}
        label={t("reschedules")}
        value={String(settings.rescheduleMax)}
        options={[0, 1, 2, 3, 4, 5].map((count) => ({ value: String(count), label: count === 0 ? t("noReschedule") : t("times", { count }) }))}
        onValue={(value) => save({ rescheduleMax: Number(value) })}
      />
      <PickerRow
        icon={icons.confirm}
        label={t("approval")}
        value={settings.approval}
        options={[
          { value: "auto", label: t("approvalAuto") },
          { value: "manual", label: t("approvalManual") },
        ]}
        onValue={(approval) => save({ approval })}
      />
    </ListGroup>
  );
}

function FieldsGroup({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.fields");
  const { client } = useBookings();
  const { busy, run } = useSave();
  const save = (patch: Partial<BookingSettings>) => {
    if (client) void run((revision) => client.saveSettings(patch, revision), t("saved"));
  };
  return (
    <ListGroup title={t("title")} footer={t("footer")}>
      <PickerRow
        icon={icons.phone}
        label={t("phone")}
        value={settings.phoneField}
        options={[
          { value: "off", label: t("phoneOff") },
          { value: "optional", label: t("phoneOptional") },
          { value: "required", label: t("phoneRequired") },
        ]}
        onValue={(phoneField) => save({ phoneField })}
      />
      <SwitchRow icon={icons.edit} label={t("note")} description={t("noteHint")} checked={settings.noteField} busy={busy} onChecked={(noteField) => save({ noteField })} />
    </ListGroup>
  );
}

function TextsGroup({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.texts");
  const { client } = useBookings();
  const { busy, run } = useSave();
  // Kept while another pane or place is open; what is saved, here or in another tab, starts it over.
  const stored = { policy: settings.policy, paymentNote: settings.paymentNote };
  const [{ policy, paymentNote }, setDraft] = useKeptDraft("texts", JSON.stringify(stored), () => stored);
  const dirty = policy !== settings.policy || paymentNote !== settings.paymentNote;
  return (
    <FieldGroup title={t("title")} titleId={TEXTS_TITLE_ID} description={t("lead")}>
      <TextAreaInput label={t("policy")} hint={t("policyHint")} value={policy} onValue={(text) => setDraft((current) => ({ ...current, policy: text }))} max={500} rows={3} />
      <TextAreaInput id={PAYMENT_FIELD_ID} label={t("payment")} hint={t("paymentHint")} value={paymentNote} onValue={(text) => setDraft((current) => ({ ...current, paymentNote: text }))} max={200} rows={2} />
      <FormActions>
        {dirty ? (
          <Button
            variant="ghost"
            onClick={(event) => {
              // This button goes with the draft: the focus moves to the one beside it.
              (event.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
              setDraft(stored);
            }}
          >
            {t("reset")}
          </Button>
        ) : null}
        <Button
          variant="primary"
          loading={busy}
          aria-disabled={dirty ? undefined : true}
          onClick={() => {
            if (client && dirty) void run((revision) => client.saveSettings({ policy: policy.trim(), paymentNote: paymentNote.trim() }, revision), t("saved"));
          }}
        >
          {t("save")}
        </Button>
      </FormActions>
    </FieldGroup>
  );
}

/** The reminders, saved as one list (`reminderMinutes`) with the settings' revision. */
function Reminders({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.reminders");
  const { client, locale } = useBookings();
  const { run } = useSave();
  return (
    <RemindersGroup
      minutes={settings.reminderMinutes}
      locale={locale}
      onSave={(reminderMinutes) => {
        if (client) void run((revision) => client.saveSettings({ reminderMinutes }, revision), t("saved"));
      }}
    />
  );
}

function MessagesGroup({ state }: { state: BookingsState }) {
  const t = useTranslations("app.bookings.options.messages");
  const { client } = useBookings();
  const { busy, run } = useSave();
  const { settings } = state;
  const save = (patch: Partial<BookingSettings>) => {
    if (client) void run((revision) => client.saveSettings(patch, revision), t("saved"));
  };
  return (
    <div className="grid min-w-0 gap-6">
      <NotifyAddress state={state} />
      <ListGroup title={t("title")}>
        <SwitchRow
          icon={icons.email}
          label={t("replyTo")}
          description={state.notifyEmail.verified ? t("replyToHint") : t("replyToNeedsAddress")}
          checked={settings.replyToVisible}
          busy={busy}
          onChecked={(replyToVisible) => save({ replyToVisible })}
        />
        <SwitchRow icon={icons.locked} label={t("discreet")} description={t("discreetHint")} checked={settings.discreetEmails} busy={busy} onChecked={(discreetEmails) => save({ discreetEmails })} />
      </ListGroup>
    </div>
  );
}

/** The address owner e-mails go to, once a code proves it (ADR 0110 §11, EW21); until then the account's own. */
function NotifyAddress({ state }: { state: BookingsState }) {
  const t = useTranslations("app.bookings.options.notify");
  const words = useBookingWords();
  const { client, refresh } = useBookings();
  const { account } = useSignedIn();
  const { address, verified, codePending } = state.notifyEmail;
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState(address ?? "");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asking = codePending && !verified;

  async function start() {
    if (!client) return;
    if (!isEmail(email)) {
      setProblem(t("errors.email"));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await client.notifyEmailStart(email.trim());
      setEditing(false);
      setCode("");
      toast({ title: t("sent", { email: email.trim() }) });
      refresh();
    } catch (error) {
      setProblem(words.errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!client) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setProblem(t("errors.code"));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const answer = await client.notifyEmailConfirm(code.trim());
      if (answer.ok) {
        toast({ title: t("verified"), tone: "success" });
        refresh();
      } else {
        setProblem(t(`errors.${answer.reason}`));
        if (answer.reason !== "wrong") refresh();
      }
    } catch (error) {
      setProblem(words.errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const showForm = editing || (!verified && !asking);
  return (
    <FieldGroup title={t("title")} description={verified && address ? t("current", { email: address }) : t("fallback", { email: account.email })}>
      <div className="grid min-w-0 gap-4" data-notify-email>
        {asking ? (
          <form
            noValidate
            className="grid min-w-0 gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            <TextInput
              label={t("code", { email: address ?? "" })}
              value={code}
              onValue={setCode}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              ltr
              hint={client?.mode === "demo" ? t("demoCode") : t("codeHint")}
              error={problem ?? undefined}
            />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" variant="primary" loading={busy}>
                {t("confirm")}
              </Button>
              <Button variant="ghost" onClick={() => void start()} disabled={busy}>
                {t("again")}
              </Button>
            </div>
          </form>
        ) : showForm ? (
          <form
            noValidate
            className="grid min-w-0 gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <TextInput label={t("email")} type="email" value={email} onValue={setEmail} autoComplete="email" ltr error={problem ?? undefined} hint={t("emailHint")} />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" variant="primary" loading={busy}>
                {t("send")}
              </Button>
              {editing ? (
                <Button variant="ghost" onClick={() => setEditing(false)}>
                  {t("cancel")}
                </Button>
              ) : null}
            </div>
          </form>
        ) : (
          <Button variant="secondary" icon={icons.edit} className="justify-self-start" onClick={() => setEditing(true)}>
            {t("change")}
          </Button>
        )}
      </div>
    </FieldGroup>
  );
}

export function LegalGroup({ state }: { state: BookingsState }) {
  const t = useTranslations("app.bookings.options");
  const tGate = useTranslations("app.bookings.gate");
  const { site } = useSignedIn();
  const lang = useLocale();
  const status = legalStatus(site.legal);
  const dpa = state.dpa;
  // A newer AVV within its grace: the summary to accept (a lapsed one is a reason above).
  const renews = dpa.ok && dpa.newest !== null && dpa.accepted !== dpa.newest;
  const focus = useNextFocus(renews ? ["dpa"] : [], () => DPA_TITLE_ID, LEGAL_TITLE_ID);
  return (
    <div className="grid min-w-0 gap-6" {...focus}>
      <ListGroup title={t("legalGroup.title")} titleId={LEGAL_TITLE_ID}>
        <ListRow icon={icons.document} title={t("legalGroup.notice")} value={t(`legalGroup.state.${status}`)} href={SETTINGS_LEGAL_HREF} />
        {/* Its state as the subtitle, not as a value beside the title: "Auftragsverarbeitung" leaves no room beside it. */}
        <ListRow
          icon={icons.locked}
          title={t("legalGroup.dpa")}
          subtitle={(dpa.accepted === null
            ? [t("legalGroup.dpaOpen"), t("legalGroup.dpaNeeded")]
            : [t("legalGroup.dpaAccepted", { version: ltr(dpa.accepted) }), ...(dpa.ok ? [] : [tGate(`reasons.${reasonWord("dpa", state)}`)])]
          ).join(" · ")}
          subtitleWrap
          // To the text that was accepted, as long as this build has it.
          {...(isAvvVersion(dpa.accepted) ? { href: `/${lang}${avvHref(dpa.accepted)}`, external: true, accessory: <Icon icon={icons.external} size="sm" className="text-fg-tertiary" /> } : {})}
        />
        {/* While the answer keeps bookings closed, the question stands with the reasons above. */}
        {state.reasons.includes("health") ? null : (
          <SegmentedRow icon={icons.help} label={t("health.short")}>
            <HealthAnswer answer={state.settings.healthAnswer} />
          </SegmentedRow>
        )}
      </ListGroup>
      {renews ? (
        <section aria-labelledby={DPA_TITLE_ID} className="grid min-w-0 gap-2" data-focus-card="dpa">
          <h2 id={DPA_TITLE_ID} className="px-4 text-small font-semibold text-fg-secondary">
            {t("legalGroup.dpaTitle")}
          </h2>
          <Card size="sm">
            <DpaFix version={dpa.newest} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}

/** The health answer as a row's control: "Nein" / "Ja". */
function HealthAnswer({ answer }: { answer: "no" | "yes" | null }) {
  const t = useTranslations("app.bookings.options");
  const { client } = useBookings();
  const { run } = useSave();
  return (
    <Segmented
      label={t("health.label")}
      value={answer ?? ""}
      className={touchSegmented}
      onValueChange={(next) => {
        if (client && next !== answer && (next === "no" || next === "yes")) void run(() => client.answerHealth(next), t("health.saved"));
      }}
      options={[
        { value: "no", label: t("health.no") },
        { value: "yes", label: t("health.yes") },
      ]}
    />
  );
}

function RetentionGroup({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.retention");
  const { client, locale } = useBookings();
  const { run } = useSave();
  return (
    <ListGroup
      title={t("title")}
      footer={
        <>
          {t("footer")} <span className="block">{t("change")}</span>
        </>
      }
    >
      <PickerRow
        icon={icons.delete}
        label={t("label")}
        value={String(settings.retentionDays)}
        options={RETENTION.map((days) => ({ value: String(days), label: t("after", { span: spanText(locale, days * 1440) }) }))}
        onValue={(value) => {
          const retentionDays = Number(value) as BookingSettings["retentionDays"];
          if (client) void run((revision) => client.saveSettings({ retentionDays }, revision), t("saved"));
        }}
      />
    </ListGroup>
  );
}

function PageGroup({ settings }: { settings: BookingSettings }) {
  const t = useTranslations("app.bookings.options.page");
  const tRow = useTranslations("app.bookings.publishRow");
  const { client } = useBookings();
  const { busy, run } = useSave();
  const { doc } = useSite();
  const publishing = usePublishing();
  // The block is content (ADR 0110 §7): under manual publishing it shows once published; the derived action does not wait.
  const unpublished = Boolean(publishing?.available && publishing.manual && publishing.live && doc.blocks.some((block) => block.type === "booking") && !publishing.live.page.blocks.some((block) => block.type === "booking"));
  return (
    <ListGroup title={t("title")} titleId="bookings-page" footer={unpublished && publishing ? (
      <span className="grid justify-items-start gap-2" data-publish-row>
        <span>{tRow("text")}</span>
        <Button variant="primary" size="sm" icon={icons.send} onClick={publishing.openSheet}>
          {tRow("action")}
        </Button>
      </span>
    ) : undefined}>
      <SwitchRow
        icon={icons.website}
        label={t("label")}
        description={t("hint")}
        checked={settings.pageAction}
        busy={busy}
        onChecked={(pageAction) => {
          if (client) void run((revision) => client.saveSettings({ pageAction }, revision), t("saved"));
        }}
      />
    </ListGroup>
  );
}
