"use client";

import { useId, type CSSProperties, type ReactNode } from "react";

import type { ManageAct, ManageAuth, ManageCreator, ManageMessage, ManageScreen } from "./model";

/**
 * Draws a manage screen made on the server (screens.ts), in the product tone: plain, every word and time already in
 * place. Every button submits the island's one form with its `op`; the token, or the reference and code, travel in
 * hidden fields. No ThemeSwitch, no storage: light and dark follow the system.
 *
 * The kit's look without the kit's code (plan B4 item 6, the island at most 12 KB): the buttons, fields, banners and
 * times below carry the class lists `@linkyo/ui`'s Button, TextField, TextArea, Banner and TimeSlotGroup render for
 * the variants used here, and the glyphs come drawn by the kit's `Icon` on the server (`ManageGlyphs`, the page), so
 * neither the kit's class merger nor the design tokens reach the browser.
 */

/** The glyphs the screens use, drawn on the server by the kit's `Icon` (app/[locale]/termin/page.tsx). */
export interface ManageGlyphs {
  calendar: ReactNode;
  ics: ReactNode;
  mail: ReactNode;
  phone: ReactNode;
  previous: ReactNode;
  next: ReactNode;
  check: ReactNode;
  info: ReactNode;
  warning: ReactNode;
  success: ReactNode;
}

const LINK =
  "inline-flex min-h-touch-target items-center gap-2 justify-self-start rounded-sm text-body font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring motion-reduce:transition-none";

/** The kit Button's base (button.tsx `BASE`). */
const BUTTON =
  "group/button relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background-color,border-color,color,scale,translate] duration-micro ease-standard focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none disabled:pointer-events-none disabled:opacity-disabled aria-disabled:pointer-events-none aria-disabled:opacity-disabled data-loading:pointer-events-none forced-colors:border forced-colors:border-transparent";
/** Its variants at size md (the framed one with its larger touch extension), and the ghost at size sm. */
const BUTTON_MD = {
  primary: `${BUTTON} rounded-md bg-primary text-primary-fg hover:bg-primary-hover active:bg-primary-pressed h-control-md px-4 text-small before:absolute before:inset-x-0 before:-inset-y-0.5 pointer-fine:before:hidden`,
  secondary: `${BUTTON} rounded-md border-line-strong bg-surface text-fg hover:bg-hover hover:border-line-input active:bg-pressed border h-control-md px-4 text-small before:absolute before:inset-x-0 pointer-fine:before:hidden before:-inset-y-1`,
  ghost: `${BUTTON} rounded-md text-fg hover:bg-hover active:bg-pressed bg-transparent h-control-md px-4 text-small before:absolute before:inset-x-0 before:-inset-y-0.5 pointer-fine:before:hidden`,
} as const;
const BUTTON_GHOST_SM = `${BUTTON} text-fg hover:bg-hover active:bg-pressed bg-transparent h-control-sm rounded-sm px-3 text-small before:absolute before:inset-x-0 before:-inset-y-2 pointer-fine:before:hidden`;

/** The kit's field frame and its words (field-shell.tsx, text-area.tsx). */
const FIELD_LABEL = "text-small font-medium text-fg";
const FIELD_FRAME =
  "group/field flex items-center gap-2 border text-fg transition-[border-color,background-color] duration-micro ease-standard rounded-md border-line-input bg-surface-elevated hover:border-fg-tertiary focus-within:border-focus focus-within:focus-field h-control-md px-3";
const FIELD_INPUT = "h-full w-0 min-w-0 flex-1 bg-transparent text-start text-inherit outline-none disabled:cursor-not-allowed placeholder:text-fg-tertiary";
const FIELD_AREA =
  "w-full min-w-0 resize-none border px-4 py-3 text-start text-body outline-none transition-[border-color,background-color] duration-micro ease-standard lg:pointer-fine:px-3 lg:pointer-fine:py-2 rounded-md text-fg placeholder:text-fg-tertiary focus-visible:focus-field disabled:cursor-not-allowed disabled:opacity-disabled border-line-input bg-surface-elevated hover:border-fg-tertiary focus-visible:border-focus";

/** The kit Banner's frame and title by status (banner.tsx). */
const BANNER = "flex flex-wrap items-start gap-x-3 gap-y-2 border px-4 py-3 text-small rounded-card text-fg";
const BANNER_TONE = {
  info: { frame: "border-line bg-canvas-muted", title: "text-fg" },
  warning: { frame: "border-transparent bg-warning-subtle", title: "text-warning-strong" },
  success: { frame: "border-transparent bg-success-subtle", title: "text-success-strong" },
} as const;

/** The kit TimeSlotGroup's time (time-slot-group.tsx). */
const SLOT =
  "group/slot relative flex min-h-touch-target flex-col items-center justify-center px-2 py-1 text-small tabular-nums has-focus-visible:focus-ring transition-colors duration-micro motion-reduce:transition-none rounded-md cursor-pointer border font-medium has-checked:border-emphasis has-checked:font-semibold border-line-input bg-surface-elevated not-has-checked:hover:bg-hover has-checked:border-primary has-checked:bg-selected has-checked:text-selected-fg";

function Act({ act, glyphs }: { act: ManageAct; glyphs: ManageGlyphs }) {
  return (
    <button type="submit" name="op" value={act.op} className={BUTTON_MD[act.variant]}>
      {act.icon ? glyphs[act.icon] : null}
      <span className="inline-flex items-center gap-2">{act.label}</span>
    </button>
  );
}

function Acts({ acts, glyphs }: { acts: ManageAct[]; glyphs: ManageGlyphs }) {
  return (
    <div className="flex flex-wrap gap-3">
      {acts.map((act) => (
        <Act key={act.op} act={act} glyphs={glyphs} />
      ))}
    </div>
  );
}

function Messages({ messages, glyphs }: { messages: ManageMessage[]; glyphs: ManageGlyphs }) {
  return messages.map((message) => (
    <div key={message.key} {...(message.done ? { "data-manage-done": message.key } : { "data-manage-notice": message.key })}>
      <div role={message.done ? "status" : "alert"} data-status={message.tone} className={`${BANNER} ${BANNER_TONE[message.tone].frame}`}>
        {glyphs[message.tone]}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className={`font-semibold ${BANNER_TONE[message.tone].title}`}>{message.text}</p>
        </div>
      </div>
    </div>
  ));
}

/** A one-line field with its label and hint, written left to right (a reference, a code). */
function Field({ label, hint, name, value }: { label: string; hint: string; name: string; value?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <div dir="ltr" className={FIELD_FRAME}>
        <input id={id} name={name} defaultValue={value} aria-describedby={`${id}-message`} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} className={FIELD_INPUT} />
      </div>
      <div id={`${id}-message`} className="text-small">
        <span className="block font-regular text-fg-secondary">{hint}</span>
      </div>
    </div>
  );
}

function Area({ label, hint, name }: { label: string; hint: string; name: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <textarea id={id} name={name} rows={3} maxLength={300} aria-describedby={`${id}-message`} className={FIELD_AREA} />
      <div id={`${id}-message`} className="text-small">
        <span className="block font-regular text-fg-secondary">{hint}</span>
      </div>
    </div>
  );
}

/** Times to choose from, as radios grouped by part of the day (the kit's TimeSlotGroup). */
function Times({ legend, note, periods, glyphs }: { legend: string; note?: string | undefined; periods: { label: string; slots: { value: string; label: string }[] }[]; glyphs: ManageGlyphs }) {
  const id = useId();
  return (
    <fieldset aria-describedby={note ? `${id}-note` : undefined} className="@container grid min-w-0 gap-4 text-fg">
      <legend className="mb-1 text-small font-semibold">{legend}</legend>
      {note ? (
        <p id={`${id}-note`} className="text-small font-regular text-fg-secondary">
          {note}
        </p>
      ) : null}
      {periods.map((period, index) => (
        <div key={period.label || index} role="group" aria-labelledby={period.label ? `${id}-period-${String(index)}` : undefined} className="grid gap-2">
          {period.label ? (
            <p id={`${id}-period-${String(index)}`} className="text-caption font-medium text-fg-secondary">
              {period.label}
            </p>
          ) : null}
          <div className="grid grid-cols-3 gap-2 @preview-compact:grid-cols-4 @prose:grid-cols-6">
            {period.slots.map((slot) => (
              <label key={slot.value} className={SLOT}>
                <input type="radio" className="sr-only" name="startsAt" value={slot.value} />
                <span className="flex items-center gap-1">
                  {glyphs.check}
                  <span>{slot.label}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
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
function WeekButton({ step, glyph }: { step: { op: string; label: string } | null; glyph: ReactNode }) {
  if (!step) return <span aria-hidden className="size-control-sm" />;
  return (
    <button type="submit" name="op" value={step.op} className={BUTTON_GHOST_SM}>
      {glyph}
      <span className="sr-only">{step.label}</span>
    </button>
  );
}

export function ManageView({ screen, glyphs }: { screen: ManageScreen; glyphs: ManageGlyphs }) {
  switch (screen.kind) {
    case "code":
      return (
        <Frame kind="code">
          <h1 id="manage-title" tabIndex={-1} className="text-h1 tracking-tight text-balance focus:outline-none">
            {screen.title}
          </h1>
          <p className="text-body text-pretty text-fg-secondary">{screen.intro}</p>
          <Messages messages={screen.messages} glyphs={glyphs} />
          <Field label={screen.reference.label} hint={screen.reference.hint} name="reference" value={screen.reference.value} />
          <Field label={screen.code.label} hint={screen.code.hint} name="code" />
          <div>
            <Act act={screen.open} glyphs={glyphs} />
          </div>
          <p className="text-small text-pretty text-fg-secondary">{screen.lost}</p>
        </Frame>
      );
    case "booking":
      return (
        <Frame kind="booking">
          <Creator creator={screen.creator} />
          <Messages messages={screen.messages} glyphs={glyphs} />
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
          {screen.acts.length > 0 ? <Acts acts={screen.acts} glyphs={glyphs} /> : null}
          {screen.closed ? (
            <div className="grid gap-2" data-manage-closed="">
              <p className="text-body text-pretty">{screen.closed.text}</p>
              {screen.closed.email || screen.closed.phone ? (
                <div className="grid gap-1">
                  <p className="text-small font-semibold">{screen.closed.title}</p>
                  {screen.closed.email ? (
                    <a href={`mailto:${screen.closed.email}`} className={LINK}>
                      {glyphs.mail}
                      <bdi dir="ltr">{screen.closed.email}</bdi>
                    </a>
                  ) : null}
                  {screen.closed.phone ? (
                    <a href={`tel:${screen.closed.phone.replace(/[^\d+]/g, "")}`} className={LINK}>
                      {glyphs.phone}
                      <bdi dir="ltr">{screen.closed.phone}</bdi>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {screen.ics ? (
            // A native POST of the token to the .ics route: an attachment, no address in any history.
            <button type="submit" formAction="/api/bookings/ics" formMethod="post" className={`${BUTTON_MD.ghost} justify-self-start`}>
              {glyphs.ics}
              <span className="inline-flex items-center gap-2">{screen.ics}</span>
            </button>
          ) : null}
          {screen.bookNew ? (
            <a href={screen.bookNew.href} className={LINK} data-manage-book-new="">
              {glyphs.calendar}
              {screen.bookNew.label}
            </a>
          ) : null}
          {screen.forget ? (
            <div>
              <Act act={screen.forget} glyphs={glyphs} />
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
          <Area label={screen.reason.label} hint={screen.reason.hint} name="reason" />
          <input type="hidden" name="idempotencyKey" value={screen.key} />
          <Acts acts={screen.acts} glyphs={glyphs} />
          <Auth auth={screen.auth} />
        </Frame>
      );
    case "forget":
      return (
        <Frame kind="forget">
          <Creator creator={screen.creator} />
          <h2 className="text-h3 font-semibold">{screen.title}</h2>
          <p className="text-body text-pretty">{screen.body}</p>
          <Acts acts={screen.acts} glyphs={glyphs} />
          <Auth auth={screen.auth} />
        </Frame>
      );
    case "forgotten":
      return (
        <Frame kind="forgotten">
          <Creator creator={screen.creator} />
          <Messages messages={screen.messages} glyphs={glyphs} />
          <a href={screen.bookNew.href} className={LINK} data-manage-book-new="">
            {glyphs.calendar}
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
          <Messages messages={screen.messages} glyphs={glyphs} />
          {screen.nearest ? <Times legend={screen.nearest.legend} periods={[{ label: "", slots: screen.nearest.slots }]} glyphs={glyphs} /> : null}
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <WeekButton step={screen.previous} glyph={glyphs.previous} />
              <p className="text-small font-semibold">{screen.heading}</p>
              <WeekButton step={screen.next} glyph={glyphs.next} />
            </div>
            {/* 44 px a day: below 360 px seven do not fit beside each other, so the row scrolls (room kept for the ring). */}
            <ul className="-m-1 flex snap-x scroll-px-1 gap-0.5 overflow-x-auto p-1 xs:m-0 xs:grid xs:grid-cols-7 xs:overflow-visible xs:p-0 sm:gap-1" data-manage-days="">
              {screen.days.map((day) => (
                <li key={day.op} className="grid min-w-touch-target flex-1 shrink-0 snap-start xs:min-w-0">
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
            <Times legend={screen.times.legend} note={screen.times.note} periods={screen.times.periods} glyphs={glyphs} />
          ) : (
            <p className="text-body text-fg-secondary" data-manage-no-times="">
              {screen.empty}
            </p>
          )}
          <input type="hidden" name="idempotencyKey" value={screen.key} />
          <input type="hidden" name="day" value={screen.day} />
          <Acts acts={screen.acts} glyphs={glyphs} />
          <Auth auth={screen.auth} />
        </Frame>
      );
  }
}
