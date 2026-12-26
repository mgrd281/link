"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type SubmitEvent as FormSubmit } from "react";
import { flushSync } from "react-dom";

import { EMAIL } from "@/features/bookings/email-rule";
import { formatOffset, formatTime, listComma } from "@/features/bookings/format";
import { useEarlyInput } from "@/lib/early-input";
import { offsetMinutes } from "@/lib/time/zoned-core";

import type { DetailsNotice, FieldName, Fields, FlowOutcome, ShownState } from "../outcome";
import { browserZone, noop } from "./browser";
import { pluralOf, type PluralWords } from "./plural";

/** The words of step 3, the code screen and the success view, formatted by the server (server/words.ts). */
export type DetailsWord =
  | "errorsTitle"
  | "name"
  | "email"
  | "phone"
  | "optional"
  | "address"
  | "note"
  | "noteHint"
  | "errorName"
  | "errorEmail"
  | "errorPhone"
  | "errorAddress"
  | "errorNote"
  | "errorEarly"
  | "changed"
  | "again"
  | "failed"
  | "holdsOpen"
  | "manyHolds"
  | "emailLimit"
  | "sending"
  | "codeTitle"
  | "codeSent"
  | "codeLabel"
  | "codeValid"
  | "codeConfirm"
  | "codeMore"
  | "codeExtended"
  | "codeResend"
  | "codeResent"
  | "codeOther"
  | "codeExpired"
  | "codeNoMore"
  | "booked"
  | "requested"
  | "answerBy"
  | "ended"
  | "reference"
  | "what"
  | "when"
  | "where"
  | "yourTime"
  | "mailSending"
  | "mailSent"
  | "mailFailed"
  | "requestMailSending"
  | "requestMailSent"
  | "requestMailFailed"
  | "wrongAddress"
  | "correct"
  | "correctLabel"
  | "correctSave"
  | "corrected"
  | "refresh"
  | "calendar"
  | "another"
  | "stepOf";

export type DetailsWords = Record<DetailsWord, string> & { codeWrong: PluralWords };

export interface DetailsProps {
  /** The flow's one server action, bound to the creator and the language (server/actions.ts). */
  action: (previous: FlowOutcome | null, form: FormData) => Promise<FlowOutcome | null>;
  /** What the page shows before any form is sent: step 3 (a fresh key), or the success view after a reload. */
  initial: FlowOutcome;
  formId: string;
  locale: string;
  /** The creator's zone: the booking's times are formatted in it. */
  zone: string;
  /** The zone the visitor booked from, on a reload of the receipt (the browser's own takes over once the page runs). */
  visitorZone?: string | null | undefined;
  /** Hidden fields of step 3 (the option, its service, the start, the signed form start). */
  hidden: { optionId: string; serviceId: string; startsAt: string; formStart: string };
  /** Which optional fields the creator asks for. */
  ask: { phone: "off" | "optional" | "required"; note: boolean; address: boolean };
  /** B3's routes for the island. */
  routes: { create: string; code: string; status: string; email: string; ics: string };
  /** Where a refusal leads (step 2 with the stale time, step 1, the root) and the receipt's address. */
  addresses: { time: string; service: string; root: string; receipt: string };
  /** The success view's facts, formatted by the server: what, where, the place's line, the zone's name, the minutes. */
  facts: { what: string; where: string; placeNote: string | null; zone: string; minutes: number };
  submitLabel: string;
  /** An example flow (ADR 0110 §16): the status its last screen shows, reached here without any request. */
  example?: string;
  words: DetailsWords;
  /** Drawn by the server: the summary, the § 17 notice, the glyphs. */
  summary: ReactNode;
  notice: ReactNode;
  /** A paid appointment on a creator's own page: what stands between the notice and the button (contract.tsx). */
  paid?: PaidPart | undefined;
  glyphs: { alert: ReactNode; check: ReactNode; done: ReactNode; calendar: ReactNode; back: ReactNode; next: ReactNode; edit: ReactNode };
}

export interface PaidPart {
  /** The digest of the offer as this page shows it; sent back, so nothing is booked that was not seen. */
  agreed: string;
  /** Drawn by the server: the right to withdraw and how the contract comes about. */
  terms: ReactNode;
  /** The words beside the box for the early start; null where there is no right to withdraw. */
  early: string | null;
  /** Drawn by the server: what is ordered and its price, the last thing before the button. */
  order: ReactNode;
}

const FIELD =
  "min-h-control-lg w-full rounded-creator-button border border-creator-line-strong bg-creator-surface px-3 py-2 text-body text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring aria-invalid:border-emphasis aria-invalid:border-creator-fg";
const BUTTON =
  "inline-flex min-h-control-xl items-center justify-center gap-2 rounded-creator-button border border-creator-accent-edge bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring aria-disabled:cursor-wait";
const QUIET =
  "inline-flex min-h-touch-target items-center gap-1 rounded-creator-button border border-creator-line-strong px-4 text-small font-semibold text-creator-fg transition-colors duration-micro hover:bg-creator-surface-2 [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none";
const LINK =
  "inline-flex min-h-touch-target items-center gap-1 text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none";

const ERROR_WORD: Record<FieldName, DetailsWord> = { name: "errorName", email: "errorEmail", phone: "errorPhone", address: "errorAddress", note: "errorNote", early: "errorEarly" };
const TIME_ERRORS = ["taken", "busy", "closed", "cap", "notice", "window"];
const FIELD_NAMES: readonly FieldName[] = ["name", "email", "phone", "address", "note", "early"];
const LIMIT_NOTICE: Partial<Record<string, DetailsNotice>> = { ip_holds: "holdsOpen", account_holds: "manyHolds", email: "emailLimit" };

const text = (form: FormData, name: string): string => {
  const entry = form.get(name);
  return typeof entry === "string" ? entry : "";
};

/** A JSON value as text: a string as it is, anything else empty. */
const str = (value: unknown): string => (typeof value === "string" ? value : "");

const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);

const newKey = (): string => crypto.randomUUID();

/** A JSON POST to one of B3's routes: its status and body, or null when the network failed. */
async function post(url: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> } | null> {
  try {
    const response = await fetch(url, { method: "POST", cache: "no-store", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, json: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return null;
  }
}

/**
 * Posts the form natively for a page drawn anew, as the language switch does (its hidden button): every typed field goes
 * along and the answer is this step with the offer as it is now. The box is not kept: it stood beside other words.
 */
const drawAnew = () => document.querySelector<HTMLButtonElement>('button[value="changed"]')?.click();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * An in-place step change (step 3 to the code screen or the success view) with the flow's one cross-fade (§19): the
 * creator documents' root fade of app/creator-motion.css, through a view transition; none under reduced motion or
 * where the browser has none. `then` runs once the new content is in the document (it moves focus there): inside the
 * transition's update, which runs a frame later than the call.
 */
function fade(change: () => void, then: () => void): void {
  const run = () => {
    flushSync(change);
    then();
  };
  // Not every browser has view transitions yet (the DOM types say every one does).
  const start = (document as Partial<Pick<Document, "startViewTransition">>).startViewTransition?.bind(document);
  if (!start || !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    run();
    return;
  }
  // A transition the browser skips (another began, the page was hidden) still runs the change; only the fade is lost.
  start(run).ready.catch(() => undefined);
}

/** A word with an e-mail address in it: the address set apart, left to right, in any language. */
function withEmail(template: string, email: string): ReactNode {
  const [before = "", after = ""] = template.split("{email}");
  return (
    <>
      {before}
      <bdi dir="ltr" className="font-semibold">
        {email}
      </bdi>
      {after}
    </>
  );
}

const shownOf = (value: unknown): ShownState => {
  const item = (value ?? {}) as Partial<ShownState>;
  return { reference: item.reference ?? "", status: item.status ?? "", startsAt: item.startsAt ?? "", endsAt: item.endsAt ?? "", expiresAt: item.expiresAt ?? null };
};

/**
 * Step 3 and what follows it (ADR 0110 §8): the details form, the code screen of a held time and the success view, the
 * same markup with and without JavaScript. Without it every form posts to the flow's one server action and the page
 * answers with its state. With it the island posts the same fields as JSON to B3's routes (create, code, status,
 * email): it retries a lost answer or a busy lock with the same idempotency key, asks the status route before it says
 * anything about an unknown result, holds the manage token from the JSON answer, replaces the address with the
 * receipt's and asks for the first e-mail's state for up to 30 seconds. The language switch's buttons (in the header,
 * `form` and `formaction`) always post natively, so the other language's page answers with every field kept.
 */
export function DetailsStep(props: DetailsProps) {
  const { words, glyphs } = props;
  const [state, formAction] = useActionState(props.action, null);
  const [local, setLocal] = useState<FlowOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  // One request at a time. The buttons stay focusable meanwhile (`aria-disabled`): a disabled button drops the focus,
  // and "Mehr Zeit" or "Code erneut senden" must keep it (DG2g).
  const sending = useRef(false);
  const begin = () => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    return true;
  };
  const end = () => {
    sending.current = false;
    setBusy(false);
  };
  const [code, setCode] = useState("");
  const early = useEarlyInput();
  // "Mehr Zeit" after its one use: still there (and focused) while the new time is announced, then gone (DG2g).
  const [moreGone, setMoreGone] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLParagraphElement>(null);
  const outcome = local ?? state ?? props.initial;
  const formStart = (state?.kind === "details" ? state.started : null) ?? props.hidden.formStart;
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  // The visitor's zone: their clock for the code's validity and the answer's deadline, their time beside the creator's.
  const visitorZone = useSyncExternalStore(noop, browserZone, () => props.visitorZone ?? null);
  const pollKey = local?.kind === "success" && local.key ? local.key : null;

  // A step reached by a choice takes focus at its title and says where it is (§18). Never from someone who was faster
  // than the island and is already typing.
  useEffect(() => {
    if (props.initial.kind === "details" && !state && !document.activeElement?.closest("form")) document.getElementById("flow-title")?.focus();
    if (live.current) live.current.textContent = words.stepOf;
  }, [props.initial.kind, state, words.stepOf]);

  // The first e-mail's state, asked for up to 30 seconds after the island's own booking.
  useEffect(() => {
    if (pollKey === null) return;
    const run = { stopped: false };
    const stopped = () => run.stopped;
    void (async () => {
      for (let tries = 0; tries < 10; tries += 1) {
        await wait(3000);
        if (stopped()) return;
        const answer = await post(props.routes.status, { key: pollKey });
        if (stopped()) return;
        if (answer?.status !== 200) continue;
        const mail = typeof answer.json.mail === "string" ? answer.json.mail : null;
        const status = typeof answer.json.status === "string" ? answer.json.status : null;
        setLocal((current) => (current?.kind === "success" ? { ...current, mail, booking: { ...current.booking, status: status ?? current.booking.status } } : current));
        if (mail === "accepted" || mail === "failed") return;
      }
    })();
    return () => {
      run.stopped = true;
    };
  }, [pollKey, props.routes.status]);

  const leaving = outcome.kind === "code" && outcome.extended && outcome.notice === "extended";
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => {
      if (document.activeElement === more.current) document.getElementById("booking-code")?.focus();
      setMoreGone(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  // Only the server draws into a form what lets Next.js answer its native post (the languages, a changed offer): a form
  // this island draws later takes it over.
  const root = useRef<HTMLDivElement>(null);
  const native = useRef<Element[]>([]);
  useEffect(() => {
    const form = root.current?.querySelector("form");
    const drawn = [...(form?.querySelectorAll('[name^="$ACTION"]') ?? [])];
    if (drawn.length > 0) native.current = drawn;
    else form?.append(...native.current);
  }, [outcome.kind]);

  const focusSuccess = () => document.getElementById("success-title")?.focus();

  const showDetails = (fields: Fields, key: string, errors: FieldName[], notice: DetailsNotice | null) => {
    const change = () => setLocal({ kind: "details", fields, key, errors, notice });
    const focus = () => (summaryRef.current ?? document.getElementById("flow-title"))?.focus();
    if (outcome.kind !== "details") {
      fade(change, focus);
      return;
    }
    flushSync(change);
    focus();
  };

  const success = (json: Record<string, unknown>, key: string, email: string) => {
    const receipt = typeof json.receipt === "string" ? json.receipt : "";
    fade(
      () => setLocal({ kind: "success", token: typeof json.manageToken === "string" ? json.manageToken : "", key, receipt, email, booking: shownOf(json.booking), mail: null, corrected: false, correctError: false }),
      focusSuccess,
    );
    // The receipt is for display only: the address no longer names the chosen time, and a reload shows the booking.
    if (receipt) window.history.replaceState(window.history.state, "", `${props.addresses.receipt}${encodeURIComponent(receipt)}`);
  };

  async function onDetails(event: FormSubmit<HTMLFormElement>) {
    const { submitter } = event;
    if (submitter instanceof HTMLButtonElement && submitter.name === "intent") return;
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields: Fields = { name: text(form, "name"), email: text(form, "email"), phone: text(form, "phone"), address: text(form, "address"), note: text(form, "note") };
    let key = text(form, "idempotencyKey") || newKey();
    const errors: FieldName[] = [];
    if (fields.name.trim() === "") errors.push("name");
    if (!EMAIL.test(fields.email.trim())) errors.push("email");
    if (props.ask.phone === "required" && fields.phone.trim() === "") errors.push("phone");
    if (props.ask.address && fields.address.trim() === "") errors.push("address");
    if (fields.note.length > 500) errors.push("note");
    const ticked = form.has("early");
    if (props.paid?.early && !ticked) errors.push("early");
    if (errors.length > 0) {
      showDetails(fields, key, errors, null);
      return;
    }
    if (props.example) {
      const { startsAt } = props.hidden;
      success({ booking: { status: props.example, startsAt, endsAt: new Date(Date.parse(startsAt) + props.facts.minutes * 60_000).toISOString() } }, "", fields.email.trim());
      return;
    }
    if (!begin()) return;
    const body = (idempotencyKey: string) => ({
      optionId: props.hidden.optionId,
      serviceId: props.hidden.serviceId,
      startsAt: props.hidden.startsAt,
      name: fields.name,
      email: fields.email,
      ...(fields.phone.trim() ? { phone: fields.phone } : {}),
      ...(fields.address.trim() ? { address: fields.address } : {}),
      ...(fields.note.trim() ? { note: fields.note } : {}),
      locale: props.locale.slice(0, 2),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(props.paid ? { agreed: props.paid.agreed } : {}),
      ...(ticked ? { early: true } : {}),
      idempotencyKey,
      formStart,
      ...(text(form, "homepage") ? { homepage: text(form, "homepage") } : {}),
    });
    let answer = await post(props.routes.create, body(key));
    // A lost answer or a busy lock: the same key again, so a booking that went through is found, never made twice.
    for (let retry = 0; retry < 2 && (answer === null || answer.json.error === "busy_retry"); retry += 1) {
      await wait(2000);
      answer = await post(props.routes.create, body(key));
    }
    end();
    if (answer === null) {
      // The result is unknown: the status route says whether the booking exists before anything is shown.
      const known = await post(props.routes.status, { key });
      if (known?.status !== 200) {
        showDetails(fields, key, [], "failed");
        return;
      }
      const startsAt = props.hidden.startsAt;
      const endsAt = new Date(Date.parse(startsAt) + props.facts.minutes * 60_000).toISOString();
      fade(
        () => setLocal({ kind: "success", token: "", key, receipt: "", email: fields.email.trim(), booking: { reference: "", status: str(known.json.status), startsAt, endsAt, expiresAt: null }, mail: null, corrected: false, correctError: false }),
        focusSuccess,
      );
      return;
    }
    const { json } = answer;
    if (json.ok === true) {
      const booking = shownOf(json.booking);
      if (booking.status === "pending_code") {
        fade(
          () => setLocal({ kind: "code", token: str(json.manageToken), key, receipt: str(json.receipt), fields, booking, notice: null, triesLeft: null, extended: false }),
          () => document.getElementById("booking-code")?.focus(),
        );
        return;
      }
      success(json, key, fields.email.trim());
      return;
    }
    const error = str(json.error);
    const field = FIELD_NAMES.find((name) => name === json.field);
    if (TIME_ERRORS.includes(error)) window.location.assign(props.addresses.time);
    else if (error === "service" || error === "option") window.location.assign(props.addresses.service);
    else if (error === "unavailable" || error === "notFound") window.location.assign(props.addresses.root);
    else if (error === "changed") drawAnew();
    else if (error === "invalid" && field) showDetails(fields, key, [field], null);
    else if (error === "key_reuse" || error === "busy_retry") {
      key = newKey();
      showDetails(fields, key, [], "again");
    } else showDetails(fields, key, [], error === "limit" ? (LIMIT_NOTICE[str(json.reason)] ?? "failed") : "failed");
  }

  async function onCode(event: FormSubmit<HTMLFormElement>) {
    if (outcome.kind !== "code") return;
    event.preventDefault();
    const { submitter } = event;
    const action = submitter instanceof HTMLButtonElement ? submitter.value : "confirm";
    const current = outcome;
    if (!begin()) return;
    const answer = await post(props.routes.code, { token: current.token, action, ...(action === "confirm" ? { code: code.trim() } : {}) });
    end();
    const json = answer?.json ?? {};
    if (json.ok !== true) {
      if (json.error === "notFound") window.location.assign(props.addresses.root);
      else setLocal({ ...current, notice: json.error === "limit" && json.reason === "code_sends" ? "noMore" : null, extended: current.extended || (json.error === "limit" && json.reason !== "code_sends") });
      return;
    }
    if (action === "release") {
      showDetails(current.fields, newKey(), [], null);
      return;
    }
    if (json.answer === "notice") {
      window.location.assign(props.addresses.time);
      return;
    }
    const booking = shownOf(json.booking);
    if (booking.status === "confirmed" || booking.status === "requested") {
      success({ ...json, manageToken: current.token, receipt: current.receipt }, current.key, current.fields.email.trim());
      return;
    }
    if (booking.status !== "pending_code") {
      setLocal({ ...current, booking, notice: "expired" });
      return;
    }
    setCode("");
    setLocal({
      ...current,
      booking,
      notice: action === "confirm" ? "wrong" : action === "resend" ? "resent" : "extended",
      triesLeft: typeof json.triesLeft === "number" ? json.triesLeft : null,
      extended: current.extended || action === "extend",
    });
  }

  async function onSuccess(event: FormSubmit<HTMLFormElement>) {
    if (outcome.kind !== "success") return;
    event.preventDefault();
    const current = outcome;
    const email = text(new FormData(event.currentTarget), "newEmail").trim();
    if (!begin()) return;
    const answer = await post(props.routes.email, { token: current.token, email });
    end();
    if (answer?.json.ok !== true) {
      setLocal({ ...current, correctError: true });
      return;
    }
    setLocal({ ...current, token: str(answer.json.manageToken), email, booking: shownOf(answer.json.booking), mail: null, corrected: true, correctError: false });
  }

  const at = (iso: string, zone = props.zone) => formatTime(props.locale, zone, new Date(iso));
  const day = (iso: string, zone = props.zone) =>
    new Intl.DateTimeFormat(props.locale, { timeZone: zone, weekday: "long", day: "numeric", month: "long", numberingSystem: "latn", calendar: "gregory" }).format(new Date(iso));
  /**
   * A clock time to act on (the code's validity, the answer's deadline): on the visitor's clock once known, else on the
   * creator's with its offset, so no reader takes another zone's time for their own (§6).
   */
  const clock = (iso: string, long?: boolean) => {
    const zone = visitorZone ?? props.zone;
    const text = `${long ? day(iso, zone) + listComma(props.locale) : ""}${at(iso, zone)}`;
    return visitorZone ? text : `${text} (${formatOffset(offsetMinutes(zone, new Date(iso)))})`;
  };
  const shownFields = outcome.kind === "details" ? outcome.fields : outcome.kind === "code" ? outcome.fields : null;
  const hidden = (values: Record<string, string>) => Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
  const stateFields = (booking: ShownState) => hidden({ reference: booking.reference, status: booking.status, startsAt: booking.startsAt, endsAt: booking.endsAt, expiresAt: booking.expiresAt ?? "" });

  return (
    <div ref={root} className="grid gap-6">
      <p ref={live} aria-live="polite" className="sr-only" />
      {outcome.kind === "details" ? (
        <>
          {props.summary}
          <form id={props.formId} action={formAction} onSubmit={(event) => void onDetails(event)} noValidate className="grid gap-5">
            {hidden({ form: "details", optionId: props.hidden.optionId, serviceId: props.hidden.serviceId, startsAt: props.hidden.startsAt, formStart, idempotencyKey: outcome.key, ...(props.paid ? { agreed: props.paid.agreed } : {}) })}
            {outcome.errors.length > 0 || outcome.notice ? (
              // The error summary takes focus after a sent form (GOV.UK pattern, §18): without JavaScript only `autofocus`
              // moves it there; it never shows on a first visit.
              // eslint-disable-next-line jsx-a11y/no-autofocus -- see above
              <div ref={summaryRef} tabIndex={-1} role="alert" autoFocus className="grid gap-2 rounded-creator-card border border-emphasis border-creator-fg p-4 text-small focus-visible:focus-ring [--color-focus:var(--creator-fg)]">
                {outcome.errors.length > 0 ? (
                  <>
                    <p className="flex items-center gap-2 font-semibold">
                      {glyphs.alert}
                      {words.errorsTitle}
                    </p>
                    <ul className="grid gap-1">
                      {outcome.errors.map((name) => (
                        <li key={name}>
                          <a href={`#field-${name}`} className={LINK}>
                            {words[ERROR_WORD[name]]}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="flex items-center gap-2 font-semibold">
                    {glyphs.alert}
                    {outcome.notice ? words[outcome.notice] : null}
                  </p>
                )}
              </div>
            ) : null}
            <Field name="name" label={words.name} autoComplete="name" dir="auto" value={shownFields?.name} error={outcome.errors.includes("name") ? words.errorName : null} glyph={glyphs.alert} />
            <Field name="email" label={words.email} type="email" autoComplete="email" dir="ltr" value={shownFields?.email} error={outcome.errors.includes("email") ? words.errorEmail : null} glyph={glyphs.alert} />
            {props.ask.phone === "off" ? null : (
              <Field
                name="phone"
                label={words.phone}
                optional={props.ask.phone === "optional" ? words.optional : null}
                type="tel"
                autoComplete="tel"
                dir="ltr"
                value={shownFields?.phone}
                error={outcome.errors.includes("phone") ? words.errorPhone : null}
                glyph={glyphs.alert}
              />
            )}
            {props.ask.address ? (
              <Field name="address" label={words.address} autoComplete="street-address" dir="auto" value={shownFields?.address} error={outcome.errors.includes("address") ? words.errorAddress : null} glyph={glyphs.alert} multiline />
            ) : null}
            {props.ask.note ? (
              <Field
                name="note"
                label={words.note}
                optional={words.optional}
                hint={words.noteHint}
                dir="auto"
                value={shownFields?.note}
                error={outcome.errors.includes("note") ? words.errorNote : null}
                glyph={glyphs.alert}
                multiline
              />
            ) : null}
            {/* A field no person sees or reaches: a form that fills it is a machine's (§10). */}
            <div aria-hidden className="sr-only">
              <label>
                homepage
                <input name="homepage" tabIndex={-1} autoComplete="off" defaultValue="" />
              </label>
            </div>
            {props.notice}
            {props.paid?.terms}
            {props.paid?.early ? <EarlyBox label={props.paid.early} error={outcome.errors.includes("early") ? words.errorEarly : null} glyph={glyphs.alert} /> : null}
            {props.paid?.order}
            <button type="submit" aria-disabled={busy || undefined} className={`${BUTTON} justify-self-start wrap-anywhere`}>
              {busy ? words.sending : props.submitLabel}
            </button>
          </form>
        </>
      ) : outcome.kind === "code" ? (
        <section aria-labelledby="code-title" className="grid gap-4" data-booking-after="">
          <h1 id="code-title" className="font-creator-display text-h2 font-semibold text-balance">
            {words.codeTitle}
          </h1>
          <p className="text-body text-pretty">{withEmail(words.codeSent, outcome.fields.email)}</p>
          <form action={formAction} onSubmit={(event) => void onCode(event)} className="grid gap-4">
            {hidden({ form: "code", token: outcome.token, idempotencyKey: outcome.key, receipt: outcome.receipt, extended: outcome.extended ? "1" : "", optionId: props.hidden.optionId, ...outcome.fields })}
            {stateFields(outcome.booking)}
            <div className="grid gap-1">
              <label htmlFor="booking-code" className="text-small font-medium">
                {words.codeLabel}
              </label>
              <input
                ref={early(setCode)}
                id="booking-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                aria-describedby="booking-code-valid"
                className={`${FIELD} max-w-32 tabular-nums`}
              />
              <p id="booking-code-valid" className="text-small text-creator-fg-muted">
                {outcome.booking.expiresAt ? fill(words.codeValid, { time: clock(outcome.booking.expiresAt) }) : null}
              </p>
            </div>
            <p role="status" className="text-small font-medium">
              {outcome.notice === "wrong"
                ? pluralOf(words.codeWrong, props.locale, outcome.triesLeft ?? 0)
                : outcome.notice === "resent"
                  ? words.codeResent
                  : outcome.notice === "noMore"
                    ? words.codeNoMore
                    : outcome.notice === "expired"
                      ? words.codeExpired
                      : outcome.notice === "extended" && outcome.booking.expiresAt
                        ? fill(words.codeExtended, { time: clock(outcome.booking.expiresAt) })
                        : null}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" name="action" value="confirm" aria-disabled={busy || undefined} className={BUTTON}>
                {words.codeConfirm}
              </button>
              {!outcome.extended ? (
                <button ref={more} type="submit" name="action" value="extend" aria-disabled={busy || undefined} className={QUIET}>
                  {words.codeMore}
                </button>
              ) : hydrated && leaving && !moreGone ? (
                <button ref={more} type="button" aria-disabled="true" className={QUIET}>
                  {words.codeMore}
                </button>
              ) : null}
              {outcome.notice === "noMore" ? null : (
                <button type="submit" name="action" value="resend" aria-disabled={busy || undefined} className={QUIET}>
                  {words.codeResend}
                </button>
              )}
              <button type="submit" name="action" value="release" aria-disabled={busy || undefined} className={QUIET}>
                {glyphs.back}
                {words.codeOther}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <Success
          outcome={outcome}
          props={props}
          busy={busy}
          hydrated={hydrated}
          at={at}
          day={day}
          clock={clock}
          visitorZone={visitorZone}
          formAction={formAction}
          onCorrect={(event) => void onSuccess(event)}
          stateFields={stateFields}
          hidden={hidden}
        />
      )}
    </div>
  );
}

/**
 * The box for the early start (§§ 356 (5), 357a (2) BGB): a native checkbox nobody but the visitor ticks. It is drawn empty
 * every time, also when the browser would bring a tick back with the page.
 */
function EarlyBox({ label, error, glyph }: { label: string; error: string | null; glyph: ReactNode }) {
  return (
    <div className="grid gap-1">
      <label className="flex min-h-touch-target cursor-pointer items-start gap-3 text-small">
        <input
          id="field-early"
          type="checkbox"
          name="early"
          value="1"
          required
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "field-early-error" : undefined}
          className="mt-0.5 size-icon-md shrink-0 cursor-pointer accent-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring"
        />
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </label>
      {error ? (
        <p id="field-early-error" className="flex items-start gap-2 text-small font-medium">
          {glyph}
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface FieldProps {
  name: keyof Fields;
  label: string;
  value: string | undefined;
  error: string | null;
  glyph: ReactNode;
  type?: string;
  autoComplete?: string;
  dir: "auto" | "ltr";
  optional?: string | null;
  hint?: string;
  multiline?: boolean;
}

/** One field: its label, the hint and the error beside it (`aria-describedby`), the creator's roles. */
function Field({ name, label, value, error, glyph, type = "text", autoComplete, dir, optional, hint, multiline }: FieldProps) {
  const id = `field-${name}`;
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  const shared = { id, name, dir, defaultValue: value ?? "", "aria-invalid": error ? true : undefined, "aria-describedby": described, className: FIELD };
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-small font-medium">
        {label}
        {optional ? <span className="font-regular text-creator-fg-muted">{` (${optional})`}</span> : null}
      </label>
      {multiline ? <textarea rows={3} autoComplete={autoComplete} {...shared} /> : <input type={type} autoComplete={autoComplete} {...shared} />}
      {hint ? (
        <p id={`${id}-hint`} className="text-small text-creator-fg-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-2 text-small font-medium">
          {glyph}
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface SuccessProps {
  outcome: Extract<FlowOutcome, { kind: "success" }>;
  props: DetailsProps;
  busy: boolean;
  hydrated: boolean;
  at: (iso: string, zone?: string) => string;
  day: (iso: string, zone?: string) => string;
  clock: (iso: string, long?: boolean) => string;
  visitorZone: string | null;
  formAction: (form: FormData) => void;
  onCorrect: (event: FormSubmit<HTMLFormElement>) => void;
  stateFields: (booking: ShownState) => ReactNode;
  hidden: (values: Record<string, string>) => ReactNode;
}

/** The success view (§8): what was booked, the e-mail's way, the one correction, the calendar, another booking. */
function Success({ outcome, props, busy, hydrated, at, day, clock, visitorZone, formAction, onCorrect, stateFields, hidden }: SuccessProps) {
  const { words, glyphs, facts } = props;
  const { booking } = outcome;
  const comma = listComma(props.locale);
  const start = booking.startsAt;
  // The visitor's own time when their zone's offset differs (§8: the creator's zone, and the visitor's when it differs).
  const mine = visitorZone && start && offsetMinutes(visitorZone, new Date(start)) !== offsetMinutes(props.zone, new Date(start)) ? visitorZone : null;
  const requested = booking.status === "requested";
  const ended = booking.status !== "confirmed" && !requested && booking.status !== "";
  // A request's first e-mail says it arrived (`request_received`): never "Bestätigung" under "noch nicht bestätigt".
  const mailWord = words[`${requested ? "requestMail" : "mail"}${outcome.mail === "accepted" ? "Sent" : outcome.mail === "failed" ? "Failed" : "Sending"}` as const];
  const base = { token: outcome.token, idempotencyKey: outcome.key, receipt: outcome.receipt, email: outcome.email };
  return (
    <section aria-labelledby="success-title" className="grid gap-5" data-booking-after="" data-booking-success={booking.status}>
      <div className="grid gap-1">
        <h1 id="success-title" tabIndex={-1} className="flex items-center gap-2 font-creator-display text-h2 font-semibold text-balance focus:outline-none">
          {ended ? null : glyphs.done}
          {ended ? words.ended : requested ? words.requested : words.booked}
        </h1>
        {booking.reference ? <p className="text-small text-creator-fg-muted tabular-nums">{fill(words.reference, { reference: booking.reference })}</p> : null}
        {requested && booking.expiresAt ? <p className="text-body">{fill(words.answerBy, { time: clock(booking.expiresAt, true) })}</p> : null}
      </div>
      {start ? (
        <dl className="grid gap-3 rounded-creator-card border border-creator-line bg-creator-surface p-4 text-body">
          <div className="grid gap-0.5">
            <dt className="text-small text-creator-fg-muted">{words.what}</dt>
            <dd className="font-medium">
              {/* What the creator wrote keeps its own direction (a Latin title in Arabic). */}
              <bdi>{facts.what}</bdi>
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-small text-creator-fg-muted">{words.when}</dt>
            <dd className="font-medium tabular-nums">{`${day(start)}${comma}${at(start)}–${at(booking.endsAt)} · ${facts.zone}`}</dd>
            {mine ? (
              <dd className="text-small text-creator-fg-muted tabular-nums" data-your-time="">
                {fill(words.yourTime, { time: `${day(start, mine) === day(start) ? "" : day(start, mine) + comma}${at(start, mine)}–${at(booking.endsAt, mine)}` })}
              </dd>
            ) : null}
          </div>
          <div className="grid gap-0.5">
            <dt className="text-small text-creator-fg-muted">{words.where}</dt>
            <dd className="font-medium">
              <bdi>{facts.where}</bdi>
            </dd>
            {facts.placeNote ? (
              <dd className="text-small text-creator-fg-muted">
                <bdi>{facts.placeNote}</bdi>
              </dd>
            ) : null}
          </div>
        </dl>
      ) : null}
      {outcome.email ? (
        <p role="status" className="text-body">
          {withEmail(mailWord, outcome.email)}
        </p>
      ) : null}
      {outcome.corrected ? <p className="text-small font-medium">{words.corrected}</p> : null}
      {outcome.token && !outcome.corrected && !ended ? (
        <details className="grid gap-2">
          <summary className={`${LINK} cursor-pointer`}>
            {glyphs.edit}
            {`${words.wrongAddress} ${words.correct}`}
          </summary>
          <form action={formAction} onSubmit={onCorrect} className="grid gap-2 pt-2">
            {hidden({ form: "success", intent: "correct", ...base })}
            {stateFields(booking)}
            <label htmlFor="booking-new-email" className="text-small font-medium">
              {words.correctLabel}
            </label>
            <input id="booking-new-email" name="newEmail" type="email" autoComplete="email" dir="ltr" required className={FIELD} />
            {outcome.correctError ? (
              <p className="flex items-start gap-2 text-small font-medium">
                {glyphs.alert}
                {words.failed}
              </p>
            ) : null}
            <div>
              <button type="submit" aria-disabled={busy || undefined} className={QUIET}>
                {words.correctSave}
              </button>
            </div>
          </form>
        </details>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {booking.status === "confirmed" && outcome.token ? (
          <form method="post" action={props.routes.ics}>
            <input type="hidden" name="token" value={outcome.token} />
            <button type="submit" className={QUIET}>
              {glyphs.calendar}
              {words.calendar}
            </button>
          </form>
        ) : null}
        {/* Without JavaScript the view reads the state once; "Aktualisieren" reads it again. */}
        {outcome.token && !hydrated ? (
          <form action={formAction} data-refresh="">
            {hidden({ form: "success", ...base })}
            {stateFields(booking)}
            <button type="submit" className={QUIET}>
              {words.refresh}
            </button>
          </form>
        ) : null}
        <a href={props.addresses.root} className={LINK}>
          {glyphs.next}
          {words.another}
        </a>
      </div>
    </section>
  );
}
