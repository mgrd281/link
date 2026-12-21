"use client";

import { Banner, Button, Icon, TextArea, TextField, TimeSlotGroup } from "@linkyo/ui";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Mail, Phone } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import type { ManageAct, ManageAuth, ManageCreator, ManageMessage, ManageScreen } from "./model";

/**
 * Draws a manage screen made on the server (screens.ts), in the product tone: plain, every word and time already in
 * place. Every button submits the island's one form with its `op`; the token, or the reference and code, travel in
 * hidden fields. No ThemeSwitch, no storage: light and dark follow the system.
 */

const LINK =
  "inline-flex min-h-touch-target items-center gap-2 justify-self-start rounded-sm text-body font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring motion-reduce:transition-none";

const ICONS = { calendar: CalendarDays, ics: CalendarPlus } as const;

function Act({ act }: { act: ManageAct }) {
  return (
    <Button type="submit" name="op" value={act.op} variant={act.variant} icon={act.icon ? ICONS[act.icon] : undefined}>
      {act.label}
    </Button>
  );
}

function Acts({ acts }: { acts: ManageAct[] }) {
  return (
    <div className="flex flex-wrap gap-3">
      {acts.map((act) => (
        <Act key={act.op} act={act} />
      ))}
    </div>
  );
}

function Messages({ messages }: { messages: ManageMessage[] }) {
  return messages.map((message) => (
    <div key={message.key} {...(message.done ? { "data-manage-done": message.key } : { "data-manage-notice": message.key })}>
      <Banner status={message.tone} announce={message.done ? "polite" : "assertive"} title={message.text} />
    </div>
  ));
}

function Auth({ auth }: { auth: ManageAuth }) {
  return "token" in auth ? (
    <input type="hidden" name="token" value={auth.token} />
  ) : (
    <>
      <input type="hidden" name="reference" value={auth.reference} />
      <input type="hidden" name="code" value={auth.code} />
    </>
  );
}

/** The creator's picture with the ring in their accent, and the screen's heading. */
function Creator({ creator }: { creator: ManageCreator }) {
  return (
    <div className="flex items-center gap-3" style={{ "--creator-accent": creator.accent } as CSSProperties}>
      <span data-manage-avatar="" className="relative grid size-avatar-md shrink-0 place-items-center overflow-hidden rounded-full border-emphasis border-creator-accent bg-surface">
        {creator.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element -- the optimizer's attributes, made on the server (screens.ts)
          <img src={creator.avatar.src} srcSet={creator.avatar.srcSet ?? undefined} sizes={creator.avatar.sizes ?? undefined} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span aria-hidden className="text-small font-semibold">
            {creator.initials}
          </span>
        )}
      </span>
      <h1 id="manage-title" tabIndex={-1} className="min-w-0 text-h2 tracking-tight text-balance focus:outline-none">
        {creator.title}
      </h1>
    </div>
  );
}

function Frame({ kind, children }: { kind: ManageScreen["kind"]; children: ReactNode }) {
  return (
    <section aria-labelledby="manage-title" data-manage-screen={kind} className="grid gap-5">
      {children}
    </section>
  );
}

const DAY = "grid min-h-touch-target place-items-center rounded-md border px-0.5 py-1 text-small tabular-nums transition-colors duration-micro focus-visible:focus-ring motion-reduce:transition-none";
const DAY_STATE = {
  chosen: "border-primary bg-selected font-semibold text-selected-fg",
  free: "border-line-input bg-surface-elevated font-medium hover:bg-hover",
  full: "border-line text-fg-secondary hover:bg-hover",
  outside: "cursor-not-allowed border-line text-fg-secondary",
} as const;

/** A week back or ahead; at the window's edge a quiet space of the same size, so the heading stays put. */
function WeekButton({ step, icon }: { step: { op: string; label: string } | null; icon: typeof ChevronLeft }) {
  if (!step) return <span aria-hidden className="size-control-sm" />;
  return (
    <Button type="submit" name="op" value={step.op} variant="ghost" size="sm" icon={icon}>
      <span className="sr-only">{step.label}</span>
    </Button>
  );
}

export function ManageView({ screen }: { screen: ManageScreen }) {
  switch (screen.kind) {
    case "code":
      return (
        <Frame kind="code">
          <h1 id="manage-title" tabIndex={-1} className="text-h1 tracking-tight text-balance focus:outline-none">
            {screen.title}
          </h1>
          <p className="text-body text-pretty text-fg-secondary">{screen.intro}</p>
          <Messages messages={screen.messages} />
          <TextField
            label={screen.reference.label}
            hint={screen.reference.hint}
            name="reference"
            defaultValue={screen.reference.value}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            ltr
          />
          <TextField label={screen.code.label} hint={screen.code.hint} name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} ltr />
          <div>
            <Act act={screen.open} />
          </div>
          <p className="text-small text-pretty text-fg-secondary">{screen.lost}</p>
        </Frame>
      );
    case "booking":
      return (
        <Frame kind="booking">
          <Creator creator={screen.creator} />
          <Messages messages={screen.messages} />
          <dl className="grid gap-3 rounded-lg border border-line bg-surface p-4">
            {screen.facts.map((fact) => (
              <div key={fact.label} className="grid gap-0.5">
                <dt className="text-small text-fg-secondary">{fact.label}</dt>
                <dd className="text-body font-medium">
                  {fact.status ? (
                    <span data-manage-status={fact.status}>{fact.value}</span>
                  ) : (
                    <bdi dir={fact.ltr ? "ltr" : undefined} className={fact.ltr ? "tabular-nums" : undefined}>
                      {fact.value}
                    </bdi>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {screen.lines.length > 0 ? (
            <div className="grid gap-1">
              {screen.lines.map((line) => (
                <p key={line} className="text-small text-pretty text-fg-secondary">
                  {line}
                </p>
              ))}
            </div>
          ) : null}
          {screen.acts.length > 0 ? <Acts acts={screen.acts} /> : null}
          {screen.closed ? (
            <div className="grid gap-2" data-manage-closed="">
              <p className="text-body text-pretty">{screen.closed.text}</p>
              {screen.closed.email || screen.closed.phone ? (
                <div className="grid gap-1">
                  <p className="text-small font-semibold">{screen.closed.title}</p>
                  {screen.closed.email ? (
                    <a href={`mailto:${screen.closed.email}`} className={LINK}>
                      <Icon icon={Mail} size="sm" />
                      <bdi dir="ltr">{screen.closed.email}</bdi>
                    </a>
                  ) : null}
                  {screen.closed.phone ? (
                    <a href={`tel:${screen.closed.phone.replace(/[^\d+]/g, "")}`} className={LINK}>
                      <Icon icon={Phone} size="sm" />
                      <bdi dir="ltr">{screen.closed.phone}</bdi>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {screen.ics ? (
            // A native POST of the token to the .ics route: an attachment, no address in any history.
            <Button type="submit" formAction="/api/bookings/ics" formMethod="post" variant="ghost" icon={CalendarPlus} className="justify-self-start">
              {screen.ics}
            </Button>
          ) : null}
          {screen.bookNew ? (
            <a href={screen.bookNew.href} className={LINK} data-manage-book-new="">
              <Icon icon={CalendarDays} size="sm" />
              {screen.bookNew.label}
            </a>
          ) : null}
          {screen.forget ? (
            <div>
              <Act act={screen.forget} />
            </div>
          ) : null}
          <Auth auth={screen.auth} />
        </Frame>
      );
    case "cancel":
      return (
        <Frame kind="cancel">
          <Creator creator={screen.creator} />
          <h2 className="text-h3 font-semibold">{screen.title}</h2>
          <p className="text-body">{screen.when}</p>
          <TextArea label={screen.reason.label} hint={screen.reason.hint} name="reason" maxLength={300} rows={3} />
          <input type="hidden" name="idempotencyKey" value={screen.key} />
          <Acts acts={screen.acts} />
          <Auth auth={screen.auth} />
        </Frame>
      );
    case "forget":
      return (
        <Frame kind="forget">
          <Creator creator={screen.creator} />
          <h2 className="text-h3 font-semibold">{screen.title}</h2>
          <p className="text-body text-pretty">{screen.body}</p>
          <Acts acts={screen.acts} />
          <Auth auth={screen.auth} />
        </Frame>
      );
    case "forgotten":
      return (
        <Frame kind="forgotten">
          <Creator creator={screen.creator} />
          <Messages messages={screen.messages} />
          <a href={screen.bookNew.href} className={LINK} data-manage-book-new="">
            <Icon icon={CalendarDays} size="sm" />
            {screen.bookNew.label}
          </a>
        </Frame>
      );
    case "move":
      return (
        <Frame kind="move">
          <Creator creator={screen.creator} />
          <h2 className="text-h3 font-semibold">{screen.title}</h2>
          <p data-manage-pinned="" className="rounded-lg border border-line bg-surface px-4 py-3 text-body font-medium">
            {screen.pinned}
          </p>
          <Messages messages={screen.messages} />
          {screen.nearest ? <TimeSlotGroup name="startsAt" legend={screen.nearest.legend} periods={[{ label: "", slots: screen.nearest.slots }]} /> : null}
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <WeekButton step={screen.previous} icon={ChevronLeft} />
              <p className="text-small font-semibold">{screen.heading}</p>
              <WeekButton step={screen.next} icon={ChevronRight} />
            </div>
            <ul className="grid grid-cols-7 gap-0.5 sm:gap-1">
              {screen.days.map((day) => (
                <li key={day.op} className="grid">
                  <button type="submit" name="op" value={day.op} disabled={day.state === "outside"} aria-pressed={day.state === "chosen"} className={`${DAY} ${DAY_STATE[day.state]}`}>
                    <span aria-hidden className="text-caption">
                      {day.weekday}
                    </span>
                    <span aria-hidden className={day.state === "free" || day.state === "chosen" ? undefined : "line-through"}>
                      {day.number}
                    </span>
                    <span className="sr-only">{day.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {screen.times ? (
            <TimeSlotGroup name="startsAt" legend={screen.times.legend} note={screen.times.note} periods={screen.times.periods} />
          ) : (
            <p className="text-body text-fg-secondary" data-manage-no-times="">
              {screen.empty}
            </p>
          )}
          <input type="hidden" name="idempotencyKey" value={screen.key} />
          <input type="hidden" name="day" value={screen.day} />
          <Acts acts={screen.acts} />
          <Auth auth={screen.auth} />
        </Frame>
      );
  }
}
