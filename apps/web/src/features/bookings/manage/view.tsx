"use client";

import { useId, type CSSProperties, type ReactNode } from "react";

import { REVOKE_MAX, type ManageAct, type ManageAuth, type ManageCreator, type ManageFact, type ManageMessage, type ManageRetry, type ManageScreen, type RevokeField, type RevokeInput } from "./model";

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
  /** Beside a field's problem, in the words' own colour. */
  error: ReactNode;
}

const LINK =
  "inline-flex min-h-touch-target items-center gap-2 justify-self-start rounded-sm text-body font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring motion-reduce:transition-none";

/** The kit Button's base (button.tsx `BASE`), its words free to wrap: with letters at 200 % they are wider than a phone. */
const BUTTON =
  "group/button relative inline-flex select-none items-center justify-center gap-2 font-medium transition-[background-color,border-color,color,scale,translate] duration-micro ease-standard focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none disabled:pointer-events-none disabled:opacity-disabled aria-disabled:pointer-events-none aria-disabled:opacity-disabled data-loading:pointer-events-none forced-colors:border forced-colors:border-transparent";
/** Its variants at size md (the framed one with its larger touch extension), and the ghost at size sm. */
const BUTTON_MD = {
  primary: `${BUTTON} rounded-md bg-primary text-primary-fg hover:bg-primary-hover active:bg-primary-pressed min-h-control-md px-4 py-1 text-small before:absolute before:inset-x-0 before:-inset-y-0.5 pointer-fine:before:hidden`,
  secondary: `${BUTTON} rounded-md border-line-strong bg-surface text-fg hover:bg-hover hover:border-line-input active:bg-pressed border min-h-control-md px-4 py-1 text-small before:absolute before:inset-x-0 pointer-fine:before:hidden before:-inset-y-1`,
  ghost: `${BUTTON} rounded-md text-fg hover:bg-hover active:bg-pressed bg-transparent min-h-control-md px-4 py-1 text-small before:absolute before:inset-x-0 before:-inset-y-0.5 pointer-fine:before:hidden`,
} as const;
const BUTTON_GHOST_SM = `${BUTTON} shrink-0 text-fg hover:bg-hover active:bg-pressed bg-transparent h-control-sm rounded-sm px-3 text-small before:absolute before:inset-x-0 before:-inset-y-2 pointer-fine:before:hidden`;

/** The kit's field frame and its words (field-shell.tsx, text-area.tsx). */
const FIELD_LABEL = "text-small font-medium text-fg";
const FIELD_BOX = "group/field flex items-center gap-2 border text-fg transition-[border-color,background-color] duration-micro ease-standard rounded-md focus-within:focus-field h-control-md px-3";
const FIELD_FRAME = `${FIELD_BOX} border-line-input bg-surface-elevated hover:border-fg-tertiary focus-within:border-focus`;
/** The same with a problem (`fieldFrame`): its line, fill and focus in the danger role, and the words say what is missing. */
const FIELD_WRONG = "border-danger-strong bg-danger-subtle [--color-focus:var(--color-danger-strong)] focus-within:border-danger-strong";
const FIELD_INPUT = "h-full w-0 min-w-0 flex-1 bg-transparent text-start text-inherit outline-none disabled:cursor-not-allowed placeholder:text-fg-tertiary";
/** An entry of the error summary leads to a field: it stops below the page's header, with its label. */
const FIELD_ROOM = "scroll-mt-32";
const FIELD_AREA_BOX =
  "w-full min-w-0 resize-none border px-4 py-3 text-start text-body outline-none transition-[border-color,background-color] duration-micro ease-standard lg:pointer-fine:px-3 lg:pointer-fine:py-2 rounded-md text-fg placeholder:text-fg-tertiary focus-visible:focus-field disabled:cursor-not-allowed disabled:opacity-disabled";
const FIELD_AREA = `${FIELD_AREA_BOX} border-line-input bg-surface-elevated hover:border-fg-tertiary focus-visible:border-focus`;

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

/** `retry`: the link's opening once more, by the island alone: a submit button here would take the form's Enter key. */
function Messages({ messages, glyphs, retry }: { messages: ManageMessage[]; glyphs: ManageGlyphs; retry?: { label: string; run: () => void } | null }) {
  return messages.map((message) => (
    <div key={message.key} {...(message.done ? { "data-manage-done": message.key } : { "data-manage-notice": message.key })}>
      <div role={message.done ? "status" : "alert"} data-status={message.tone} className={`${BANNER} ${BANNER_TONE[message.tone].frame}`}>
        {glyphs[message.tone]}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className={`font-semibold wrap-anywhere ${BANNER_TONE[message.tone].title}`}>{message.text}</p>
          {retry ? (
            <button type="button" onClick={retry.run} className={`${BUTTON_MD.secondary} mt-2 justify-self-start`} data-manage-again="">
              {retry.label}
            </button>
          ) : null}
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

function Area({ label, hint, name, value }: { label: string; hint: string; name: string; value: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <textarea id={id} name={name} defaultValue={value} rows={3} maxLength={300} aria-describedby={`${id}-message`} className={FIELD_AREA} />
      <div id={`${id}-message`} className="text-small wrap-anywhere">
        <span className="block font-regular text-fg-secondary">{hint}</span>
      </div>
    </div>
  );
}

/** How each field of the withdrawal form is typed: the browser's own help for a name and an address. */
const REVOKE_INPUT: Record<RevokeField, { type: "text" | "email"; autoComplete: string; dir: "auto" | "ltr" }> = {
  name: { type: "text", autoComplete: "name", dir: "auto" },
  contract: { type: "text", autoComplete: "off", dir: "auto" },
  creator: { type: "text", autoComplete: "off", dir: "auto" },
  email: { type: "email", autoComplete: "email", dir: "ltr" },
};

/** A field of the withdrawal form: its label, the hint, and the problem beside it (the error summary leads here). */
function RevokeText({ field, glyph }: { field: RevokeInput; glyph: ReactNode }) {
  const id = `field-${field.name}`;
  const { type, autoComplete, dir } = REVOKE_INPUT[field.name];
  const shared = {
    id,
    name: field.name,
    defaultValue: field.value,
    autoComplete,
    dir,
    required: true,
    maxLength: REVOKE_MAX[field.name],
    "aria-invalid": field.error ? true : undefined,
    "aria-describedby": field.hint || field.error ? `${id}-message` : undefined,
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={FIELD_LABEL}>
        {field.label}
      </label>
      {field.name === "contract" ? (
        <textarea rows={2} {...shared} className={`${FIELD_ROOM} ${field.error ? `${FIELD_AREA_BOX} ${FIELD_WRONG}` : FIELD_AREA}`} />
      ) : (
        <div className={field.error ? `${FIELD_BOX} ${FIELD_WRONG}` : FIELD_FRAME}>
          <input type={type} {...shared} className={`${FIELD_ROOM} ${FIELD_INPUT}`} />
        </div>
      )}
      {field.hint || field.error ? (
        <div id={`${id}-message`} className="grid gap-1 text-small wrap-anywhere">
          {field.error ? (
            <span className="flex items-start gap-2 text-danger-strong">
              {glyph}
              {field.error}
            </span>
          ) : null}
          {field.hint ? <span className="block font-regular text-fg-secondary">{field.hint}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Times to choose from, as radios grouped by part of the day (the kit's TimeSlotGroup). */
function Times({ legend, note, periods, picked, glyphs }: { legend: string; note?: string | undefined; picked: string; periods: { label: string; slots: { value: string; label: string }[] }[]; glyphs: ManageGlyphs }) {
  const id = useId();
  return (
    <fieldset aria-describedby={note ? `${id}-note` : undefined} className="@container grid min-w-0 gap-4 text-fg">
      <legend className="mb-1 text-small font-semibold">{legend}</legend>
      {note ? (
        <p id={`${id}-note`} className="text-small text-fg-secondary">
          {note}
        </p>
      ) : null}
      {periods.map((period, index) => (
        <div key={period.label || index} role="group" aria-labelledby={period.label ? `${id}-period-${String(index)}` : undefined} className="grid gap-2">
          {period.label ? (
            <p id={`${id}-period-${String(index)}`} className="text-caption text-fg-secondary">
              {period.label}
            </p>
          ) : null}
          <div className="grid grid-cols-3 gap-2 @preview-compact:grid-cols-4 @prose:grid-cols-6">
            {period.slots.map((slot) => (
              <label key={slot.value} className={SLOT}>
                <input type="radio" className="sr-only" name="startsAt" value={slot.value} defaultChecked={slot.value === picked} />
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
      <h1 id="manage-title" tabIndex={-1} className="min-w-0 scroll-mt-20 text-h2 text-balance wrap-anywhere focus:outline-none">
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

/** What a booking is about, or what was declared: label and value, the visitor's own words kept in their direction. */
function Facts({ facts }: { facts: ManageFact[] }) {
  return (
    <dl className="grid gap-3 rounded-lg border border-line bg-surface p-4">
      {facts.map((fact) => (
        <div key={fact.label} className="grid min-w-0 gap-0.5">
          <dt className="text-small text-fg-secondary">{fact.label}</dt>
          <dd className="text-body font-medium wrap-anywhere">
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
  );
}

/** `pending`: the form is on its way, so its button says so and takes no second tap. `again` opens the address's link once more. */
export function ManageView({ screen, glyphs, pending = false, again }: { screen: ManageScreen; glyphs: ManageGlyphs; pending?: boolean; again?: () => void }) {
  const retryOf = ({ label, shown }: ManageRetry) => (shown && again ? { label, run: again } : null);
  switch (screen.kind) {
    case "code":
      return (
        <Frame kind="code">
          <h1 id="manage-title" tabIndex={-1} className="scroll-mt-20 text-h1 text-balance wrap-anywhere focus:outline-none">
            {screen.title}
          </h1>
          <p className="text-body text-pretty text-fg-secondary">{screen.intro}</p>
          <Messages messages={screen.messages} glyphs={glyphs} retry={retryOf(screen.retry)} />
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
          <Facts facts={screen.facts} />
          {screen.lines.length > 0 ? (
            <div className="grid gap-1">
              {screen.lines.map((line) => (
                <p key={line} className="text-small text-pretty wrap-anywhere text-fg-secondary">
                  {line}
                </p>
              ))}
            </div>
          ) : null}
          {screen.acts.length > 0 ? <Acts acts={screen.acts} glyphs={glyphs} /> : null}
          {screen.closed ? (
            <div className="grid gap-2" data-manage-closed="">
              <p className="text-body text-pretty wrap-anywhere">{screen.closed.text}</p>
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
          <h2 className="text-h3">{screen.title}</h2>
          <Messages messages={screen.messages} glyphs={glyphs} />
          <p className="text-body">{screen.when}</p>
          <Area label={screen.reason.label} hint={screen.reason.hint} name="reason" value={screen.reason.value} />
          <input type="hidden" name="idempotencyKey" value={screen.key} />
          <Acts acts={screen.acts} glyphs={glyphs} />
          {screen.revoke ? (
            <div className="grid justify-items-start gap-3 border-t border-line pt-5" data-manage-instead="">
              <p className="text-small text-pretty wrap-anywhere text-fg-secondary">{screen.revoke.text}</p>
              <Act act={screen.revoke.act} glyphs={glyphs} />
            </div>
          ) : null}
          <Auth auth={screen.auth} />
        </Frame>
      );
    case "revoke": {
      const wrong = screen.fields.filter((field) => field.error !== null);
      return (
        <Frame kind="revoke">
          <h1 id="manage-title" tabIndex={-1} className="scroll-mt-20 text-h1 text-balance wrap-anywhere focus:outline-none">
            {screen.title}
          </h1>
          <p className="text-body text-pretty wrap-anywhere text-fg-secondary">{screen.intro}</p>
          <Messages messages={screen.messages} glyphs={glyphs} retry={retryOf(screen.retry)} />
          {wrong.length > 0 ? (
            // Takes the focus after a sent form (island.tsx); without JavaScript `autofocus` can, as on step 3 of the flow.
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the summary of a refused form, never an initial page
            <div id="manage-errors" tabIndex={-1} role="alert" autoFocus className={`${BANNER} scroll-mt-20 border-transparent bg-danger-subtle focus-visible:focus-ring`}>
              <p className="font-semibold text-danger-strong">{screen.errorsTitle}</p>
              <ul className="grid w-full gap-1 wrap-anywhere">
                {wrong.map((field) => (
                  <li key={field.name}>
                    <a href={`#field-${field.name}`} className={LINK}>
                      {field.error}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {screen.fields.map((field) => (
            <RevokeText key={field.name} field={field} glyph={glyphs.error} />
          ))}
          <div className="grid text-small text-pretty wrap-anywhere text-fg-secondary" data-revoke-privacy="">
            <p>{screen.privacy.text}</p>
            {/* A page of its own, so nothing typed is lost. */}
            <a href={screen.privacy.href} target="_blank" rel="noopener" className={LINK}>
              {screen.privacy.label}
            </a>
          </div>
          <p className="text-body font-medium text-pretty" data-revoke-statement="">
            {screen.statement}
          </p>
          <div>
            <button type="submit" name="op" value={screen.submit.op} aria-disabled={pending || undefined} className={BUTTON_MD.primary}>
              {pending ? screen.sending : screen.submit.label}
            </button>
          </div>
          <div className="grid gap-2 border-t border-line pt-5">
            <p className="text-small text-pretty text-fg-secondary">{screen.free}</p>
            {screen.linkyo ? (
              <a href={screen.linkyo.href} className={LINK} data-revoke-linkyo="">
                {screen.linkyo.label}
              </a>
            ) : null}
          </div>
          <input type="hidden" name="idempotencyKey" value={screen.key} />
          <input type="hidden" name="handle" value={screen.handle} />
          {screen.auth ? <Auth auth={screen.auth} /> : null}
        </Frame>
      );
    }
    case "revoked":
      return (
        <Frame kind="revoked">
          <h1 id="manage-title" tabIndex={-1} className="scroll-mt-20 text-h1 text-balance wrap-anywhere focus:outline-none">
            {screen.title}
          </h1>
          <div className="grid gap-2 text-body text-pretty wrap-anywhere">
            <p className="font-medium" data-revoke-received="">
              {screen.received}
            </p>
            {screen.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          {screen.back && screen.auth ? (
            <div>
              <Act act={screen.back} glyphs={glyphs} />
              <Auth auth={screen.auth} />
            </div>
          ) : null}
          <h2 className="text-h3">{screen.content.title}</h2>
          <Facts facts={screen.content.facts} />
          <p className="text-body font-medium text-pretty">{screen.content.statement}</p>
          <p className="text-small text-pretty wrap-anywhere text-fg-secondary">{screen.contact}</p>
        </Frame>
      );
    case "forget":
      return (
        <Frame kind="forget">
          <Creator creator={screen.creator} />
          <h2 className="text-h3">{screen.title}</h2>
          <Messages messages={screen.messages} glyphs={glyphs} />
          <p className="text-body text-pretty">{screen.body}</p>
          {screen.proof ? <p className="text-body text-pretty">{screen.proof}</p> : null}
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
          <h2 className="text-h3">{screen.title}</h2>
          <p data-manage-pinned="" className="rounded-lg border border-line bg-surface px-4 py-3 text-body font-medium">
            {screen.pinned}
          </p>
          <Messages messages={screen.messages} glyphs={glyphs} />
          {screen.nearest ? <Times legend={screen.nearest.legend} periods={[{ label: "", slots: screen.nearest.slots }]} picked={screen.picked} glyphs={glyphs} /> : null}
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
            <Times legend={screen.times.legend} note={screen.times.note} periods={screen.times.periods} picked={screen.picked} glyphs={glyphs} />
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
