"use client";

import { Banner, Button, Card, Combobox, IconButton, icons, Segmented, Select, Sheet, Skeleton, Switch } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState, type ReactNode, type RefObject } from "react";

import { listComma, zoneLabel } from "@/features/bookings/format";
import { HOLIDAY_REGIONS, holidayClosed, holidaysBetween, isHolidayRegion, type Holiday } from "@/features/bookings/holidays";
import { orderedWeekdays, presetHours, WEEK_PRESETS, weekStart, type WeekPreset } from "@/features/bookings/week";
import { zoneCountry, zoneOptions } from "@/features/bookings/zone-names";
import { haptic } from "@/lib/haptics";
import { addDays, dayIn, formatRangeIn, formatterIn, type Day, type IsoWeekday } from "@/lib/time/zoned";
import { touchSegmented } from "@/lib/touch";

import { useRowFocus } from "../row-focus";
import { useBookings } from "./context";
import { toFirstInvalid } from "./first-invalid";
import { useKeptDraft } from "./kept-draft";
import { OpeningNote } from "./opening-note";
import type { CalendarData, HoursRange } from "./types";
import { dayWords, minutesOf, weekdayWords } from "./ui";
import { useDiscard } from "./use-discard";
import { useSave } from "./use-save";
import { useBookingWords } from "./words";

/*
 * Zeiten (ADR 0110 §14, §6, §7): the zone (a Combobox of city names), the week (a switch per day with its ranges, and
 * the presets Mo–Fr, Mo–Sa, So–Do), "Sind deine Buchungszeiten deine Öffnungszeiten?", other hours on single dates,
 * Abwesenheit, and the holidays: in Germany the Bundesland, the next 12 months with "geöffnet" per date and the partial
 * holidays with "Hier geschlossen?"; elsewhere §6's note and the way to Abwesenheit, with no Bundesland field.
 * Changing the zone or the hours moves no booking: bookings outside get flagged (booking_flag_outside).
 */

const MAX_RANGES = 6;
const PRESETS = Object.keys(WEEK_PRESETS) as WeekPreset[];

interface RangeDraft {
  key: string;
  start: string;
  end: string;
}

let rangeCount = 0;
const rangeKey = () => `range-${String((rangeCount += 1))}`;

/** Minutes of the day as a time field's value ("09:00"); the end of the day is "00:00". */
const fieldText = (minutes: number) => `${String(Math.floor((minutes % 1440) / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "9:00", "9:00 AM", in the reader's language; 1440 is the end of the day. */
export function minuteText(locale: string, minutes: number): string {
  const text = formatterIn(locale, "UTC", { hour: "numeric", minute: "2-digit" }).format(new Date(Date.UTC(1970, 0, 1, 0, minutes % 1440)));
  return minutes === 1440 ? text.replace(/^0?0(?=\D)/, "24") : text;
}

const rangesText = (locale: string, ranges: readonly { start: number; end: number }[]) =>
  ranges.map((range) => `${minuteText(locale, range.start)}–${minuteText(locale, range.end)}`).join(listComma(locale));

/** Checks a day's ranges: each one ends after it starts, none overlaps another. Null when they are fine. */
function rangeProblem(ranges: readonly RangeDraft[]): { key: string; problem: "time" | "order" | "overlap" } | null {
  const read: { key: string; start: number; end: number }[] = [];
  for (const range of ranges) {
    const start = minutesOf(range.start);
    let end = minutesOf(range.end);
    if (end === 0) end = 1440;
    if (start === null || end === null) return { key: range.key, problem: "time" };
    if (end <= start) return { key: range.key, problem: "order" };
    read.push({ key: range.key, start, end });
  }
  read.sort((a, b) => a.start - b.start);
  for (let index = 1; index < read.length; index++) {
    const current = read[index];
    const before = read[index - 1];
    if (current && before && current.start < before.end) return { key: current.key, problem: "overlap" };
  }
  return null;
}

/** An end of "00:00" is midnight at the day's end. */
const endMinute = (text: string) => {
  const minute = minutesOf(text);
  return minute === null || minute === 0 ? 1440 : minute;
};

const toRanges = (ranges: readonly RangeDraft[]) =>
  ranges
    .map((range) => ({ start: minutesOf(range.start) ?? 0, end: endMinute(range.end) }))
    .sort((a, b) => a.start - b.start);

const draftOf = (ranges: readonly { start: number; end: number }[]): RangeDraft[] => ranges.map((range) => ({ key: rangeKey(), start: fieldText(range.start), end: fieldText(range.end) }));

type WeekDraft = Record<IsoWeekday, RangeDraft[]>;

function weekDraft(hours: readonly HoursRange[]): WeekDraft {
  const week = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] } as WeekDraft;
  for (const range of [...hours].sort((a, b) => a.start - b.start)) week[range.weekday as IsoWeekday].push(...draftOf([range]));
  return week;
}

const weekRows = (week: WeekDraft): HoursRange[] => (Object.keys(week).map(Number) as IsoWeekday[]).flatMap((weekday) => toRanges(week[weekday]).map((range) => ({ weekday, ...range })));

/** The preset the week is, if it is one exactly. */
function presetOf(rows: readonly HoursRange[]): WeekPreset | "own" {
  const key = (list: readonly HoursRange[]) =>
    [...list]
      .sort((a, b) => a.weekday - b.weekday || a.start - b.start)
      .map((range) => `${String(range.weekday)}:${String(range.start)}-${String(range.end)}`)
      .join(",");
  return PRESETS.find((preset) => key(presetHours(preset)) === key(rows)) ?? "own";
}

export function HoursPane() {
  const t = useTranslations("app.bookings.hours");
  const words = useBookingWords();
  const { client, state, version, refresh, failure } = useBookings();
  const [calendar, setCalendar] = useState<CalendarData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!client) return undefined;
    let live = true;
    client.calendar().then(
      (next) => {
        if (live) {
          setCalendar(next);
          setProblem(null);
        }
      },
      (error: unknown) => {
        if (live) setProblem(words.errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [client, version, attempt, words]);

  if (!calendar || !state) {
    return problem || failure ? (
      <Banner
        status="danger"
        title={problem ?? words.errorText(failure)}
        action={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setAttempt((count) => count + 1);
              refresh();
            }}
          >
            {t("retry")}
          </Button>
        }
      />
    ) : (
      <div className="grid gap-3" aria-busy>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-control-lg w-full rounded-md" />
        <Skeleton className="h-32 w-full rounded-lg" />
      </div>
    );
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-10" data-bookings-hours>
      <ZoneSection />
      <WeekSection hours={calendar.hours} />
      <OpeningSection />
      <OverridesSection calendar={calendar} />
      <TimeOffSection calendar={calendar} />
      <HolidaysSection calendar={calendar} />
    </div>
  );
}

/** `list`: the section, for `useRowFocus` (rows that remove themselves). */
function Section({ id, title, lead, children, action, list }: { id: string; title: string; lead?: ReactNode; children: ReactNode; action?: ReactNode; list?: RefObject<HTMLDivElement | null> }) {
  return (
    <section ref={list} aria-labelledby={id} className="grid min-w-0 gap-3">
      <div className="grid gap-1 px-1">
        <h2 id={id} className="text-body font-semibold">
          {title}
        </h2>
        {lead ? <p className="text-small text-pretty text-fg-secondary">{lead}</p> : null}
      </div>
      {children}
      {action}
    </section>
  );
}

function ZoneSection() {
  const t = useTranslations("app.bookings.hours");
  const id = useId();
  const { client, zone, lang, locale } = useBookings();
  const { run } = useSave();
  const options = useMemo(() => zoneOptions(lang, new Date()), [lang]);
  // A zone outside the list (found by its id elsewhere) still shows as chosen.
  const shown = useMemo(() => (options.some((option) => option.value === zone) ? options : [...options, { value: zone, label: zone, keywords: [], hint: "" }]), [options, zone]);
  return (
    <Section id={id} title={t("zone.title")} lead={t("zone.lead")}>
      <Combobox
        label={t("zone.label")}
        hint={zoneLabel(locale, zone, new Date())}
        options={shown}
        value={zone}
        onValueChange={(next) => {
          if (!client || next === zone) return;
          // A German state's holidays mean nothing in another country: the Bundesland goes with the move.
          const patch = zoneCountry(next) === "DE" ? { timeZone: next } : { timeZone: next, holidayRegion: null };
          void run((revision) => client.saveSettings(patch, revision), t("zone.saved"));
        }}
        emptyLabel={t("zone.empty")}
        resultsLabel={(count) => t("zone.results", { count })}
      />
    </Section>
  );
}

function WeekSection({ hours }: { hours: readonly HoursRange[] }) {
  const t = useTranslations("app.bookings.hours");
  const id = useId();
  const { client, locale, zone } = useBookings();
  const { busy, run } = useSave();
  const stored = JSON.stringify(weekRows(weekDraft(hours)));
  // Kept while another pane or place is open; what is saved, here or in another tab, starts it over.
  const [week, setWeek] = useKeptDraft("week", `${zone}:${stored}`, () => weekDraft(hours));
  const [parked, setParked] = useState<Partial<WeekDraft>>({});
  const [error, setError] = useState<{ weekday: IsoWeekday; key: string; text: string } | null>(null);
  const names = weekdayWords(locale).long;
  const order = orderedWeekdays(weekStart(locale));
  const rows = weekRows(week);
  const dirty = JSON.stringify(rows) !== stored;
  const preset = presetOf(rows);

  const setDay = (weekday: IsoWeekday, ranges: RangeDraft[]) => {
    setError(null);
    setWeek((current) => ({ ...current, [weekday]: ranges }));
  };

  async function save() {
    if (!client || !dirty) return;
    for (const weekday of order) {
      const found = rangeProblem(week[weekday]);
      if (found) {
        setError({ weekday, key: found.key, text: t(`errors.${found.problem}`) });
        toFirstInvalid("[data-week-editor]");
        return;
      }
    }
    await run((revision) => client.saveHours(rows, revision), t("week.saved"));
  }

  return (
    <Section id={id} title={t("week.title")} lead={t("week.lead")}>
      <Segmented
        label={t("week.presets")}
        value={preset}
        onValueChange={(next) => {
          if (next === "own") return;
          setError(null);
          setWeek(weekDraft(presetHours(next)));
        }}
        options={[...PRESETS.map((value) => ({ value, label: t(`week.preset.${value}`) })), { value: "own" as const, label: t("week.preset.own") }]}
        className={`justify-self-start ${touchSegmented}`}
      />
      {/* role="list": Safari (VoiceOver) drops the list semantics without it */}
      <Card as="ul" size="none" role="list" className="overflow-hidden" data-week-editor>
        {order.map((weekday) => {
          const ranges = week[weekday];
          const on = ranges.length > 0;
          const name = names[weekday - 1] ?? "";
          return (
            <li key={weekday} className="grid min-w-0 gap-3 border-line px-4 py-3 not-first:border-t" data-weekday={weekday}>
              <div className="flex min-h-control-md items-center justify-between gap-3">
                <span className="text-body font-medium">{name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-small text-fg-secondary" aria-hidden>
                    {on ? t("week.open") : t("week.closed")}
                  </span>
                  <Switch
                    checked={on}
                    label={t("week.dayOpen", { day: name })}
                    onCheckedChange={(next) => {
                      haptic();
                      if (next) {
                        setDay(weekday, parked[weekday]?.length ? (parked[weekday] ?? []) : draftOf([{ start: 540, end: 1020 }]));
                      } else {
                        setParked((current) => ({ ...current, [weekday]: ranges }));
                        setDay(weekday, []);
                      }
                    }}
                  />
                </span>
              </div>
              {on ? <RangeRows day={name} ranges={ranges} onChange={(next) => setDay(weekday, next)} error={error?.weekday === weekday ? error : null} /> : null}
            </li>
          );
        })}
      </Card>
      {rows.length === 0 ? <Banner status="warning" title={t("week.none")} /> : null}
      <div className="flex flex-wrap gap-3">
        {/* `aria-disabled`, not `disabled`: after a save the focus stays where the hand is. */}
        <Button variant="primary" loading={busy} aria-disabled={dirty ? undefined : true} onClick={() => void save()}>
          {t("week.save")}
        </Button>
        {dirty ? (
          <Button
            variant="ghost"
            onClick={(event) => {
              // This button goes with the draft: the focus moves to the one beside it.
              (event.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
              setError(null);
              setWeek(weekDraft(hours));
            }}
          >
            {t("week.reset")}
          </Button>
        ) : null}
      </div>
      <p className="px-1 text-small text-fg-secondary">{t("week.moveNothing")}</p>
    </Section>
  );
}

/** A day's ranges: from and to (time fields), remove, and "Zeitraum hinzufügen" up to six. */
function RangeRows({ day, ranges, onChange, error }: { day: string; ranges: RangeDraft[]; onChange: (ranges: RangeDraft[]) => void; error: { key: string; text: string } | null }) {
  const t = useTranslations("app.bookings.hours");
  const [rowsRef, leaving] = useRowFocus(ranges.length);
  const set = (key: string, patch: Partial<RangeDraft>) => onChange(ranges.map((range) => (range.key === key ? { ...range, ...patch } : range)));
  // On a touch screen "Zeitraum hinzufügen" is reached 8 px above itself and a range's remove button 2 px below
  // itself: 12 px apart, neither takes the other's (8 px left the last remove button 42 px high).
  return (
    <div ref={rowsRef} className="grid min-w-0 gap-2 pointer-coarse:gap-3">
      {ranges.map((range, index) => {
        const wrong = error?.key === range.key;
        const messageId = `${range.key}-message`;
        return (
          <div key={range.key} className="grid min-w-0 gap-1" data-range>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <TimeField label={t("week.from", { day, number: index + 1 })} value={range.start} onValue={(start) => set(range.key, { start })} invalid={wrong} describedBy={wrong ? messageId : undefined} />
              <span aria-hidden className="text-fg-secondary">
                –
              </span>
              <TimeField label={t("week.to", { day, number: index + 1 })} value={range.end} onValue={(end) => set(range.key, { end })} invalid={wrong} describedBy={wrong ? messageId : undefined} />
              {ranges.length > 1 ? (
                <IconButton
                  icon={icons.delete}
                  label={t("week.removeRange", { day, number: index + 1 })}
                  data-row-remove
                  onClick={() => {
                    leaving(index);
                    onChange(ranges.filter((other) => other.key !== range.key));
                  }}
                />
              ) : null}
            </div>
            {wrong ? (
              <p id={messageId} role="alert" className="text-small text-danger-strong">
                {error.text}
              </p>
            ) : null}
          </div>
        );
      })}
      {ranges.length < MAX_RANGES ? (
        <Button
          size="sm"
          variant="ghost"
          icon={icons.add}
          className="justify-self-start"
          data-row-add
          onClick={() => {
            const last = toRanges(ranges).at(-1);
            const start = Math.min(last ? last.end + 60 : 540, 1380);
            onChange([...ranges, ...draftOf([{ start, end: Math.min(start + 60, 1440) }])]);
          }}
        >
          {t("week.addRange")}
        </Button>
      ) : null}
    </div>
  );
}

function TimeField({ label, value, onValue, invalid, describedBy }: { label: string; value: string; onValue: (value: string) => void; invalid: boolean; describedBy: string | undefined }) {
  return (
    <input
      type="time"
      step={300}
      value={value}
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onChange={(event) => onValue(event.target.value)}
      className={
        invalid
          ? "h-control-lg min-w-0 rounded-md border border-danger-strong bg-danger-subtle px-3 text-body text-fg tabular-nums outline-none focus-visible:focus-field lg:pointer-fine:h-control-md"
          : "h-control-lg min-w-0 rounded-md border border-line-input bg-surface-elevated px-3 text-body text-fg tabular-nums outline-none hover:border-fg-tertiary focus-visible:border-focus focus-visible:focus-field lg:pointer-fine:h-control-md"
      }
    />
  );
}

/** Exported for its test (opening-note.test.tsx). */
export function OpeningSection() {
  const t = useTranslations("app.bookings.hours");
  const id = useId();
  const { client, state, zone } = useBookings();
  const { run } = useSave();
  const value = state?.settings.hoursAreOpening ? "yes" : "no";
  return (
    <Section id={id} title={t("opening.title")} lead={t("opening.lead")}>
      <Segmented
        label={t("opening.title")}
        value={value}
        onValueChange={(next) => {
          if (!client || next === value) return;
          void run((revision) => client.saveSettings({ hoursAreOpening: next === "yes" }, revision), t("opening.saved"));
        }}
        options={[
          { value: "no", label: t("opening.no") },
          { value: "yes", label: t("opening.yes") },
        ]}
        className={`justify-self-start ${touchSegmented}`}
      />
      {value === "yes" ? <OpeningNote zone={zone} region={state?.settings.holidayRegion ?? null} /> : null}
    </Section>
  );
}

function OverridesSection({ calendar }: { calendar: CalendarData }) {
  const t = useTranslations("app.bookings.hours");
  const id = useId();
  const { client, zone, locale } = useBookings();
  const { run } = useSave();
  // The day being edited; `day: null` for a new one.
  const [editing, setEditing] = useState<{ day: Day | null } | null>(null);
  const today = dayIn(zone, new Date());
  const days = [...new Set(calendar.overrides.map((entry) => entry.day))].filter((day) => day >= today).sort();
  const [rowsRef, leaving] = useRowFocus(days.length);
  const rangesOf = (day: Day) => calendar.overrides.filter((entry) => entry.day === day).sort((a, b) => a.start - b.start);
  return (
    <Section
      id={id}
      title={t("overrides.title")}
      lead={t("overrides.lead")}
      list={rowsRef}
      action={
        <Button variant="secondary" icon={icons.add} className="justify-self-start" data-row-add onClick={() => setEditing({ day: null })}>
          {t("overrides.add")}
        </Button>
      }
    >
      {days.length > 0 ? (
        // role="list": Safari (VoiceOver) drops the list semantics without it
        <Card as="ul" size="none" role="list" className="overflow-hidden" data-overrides>
          {days.map((day, index) => (
            <li key={day} className="flex min-w-0 items-center gap-2 border-line ps-4 pe-2 py-2 not-first:border-t" data-override={day}>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-body">{dayWords(locale, day, true)}</span>
                <span className="text-small text-fg-secondary">{rangesText(locale, rangesOf(day))}</span>
              </span>
              <IconButton icon={icons.edit} label={t("overrides.edit", { day: dayWords(locale, day) })} onClick={() => setEditing({ day })} />
              <IconButton
                icon={icons.delete}
                label={t("overrides.remove", { day: dayWords(locale, day) })}
                data-row-remove
                onClick={() => {
                  leaving(index);
                  if (client) void run((revision) => client.saveOverride(day, [], revision), t("overrides.removed"));
                }}
              />
            </li>
          ))}
        </Card>
      ) : (
        <Card as="p" size="sm" className="text-small text-fg-secondary">{t("overrides.none")}</Card>
      )}
      {editing ? <OverrideSheet day={editing.day} ranges={editing.day === null ? [] : rangesOf(editing.day)} onClose={() => setEditing(null)} /> : null}
    </Section>
  );
}

function OverrideSheet({ day, ranges, onClose }: { day: Day | null; ranges: readonly { start: number; end: number }[]; onClose: () => void }) {
  const t = useTranslations("app.bookings.hours");
  const tEdit = useTranslations("app.edit");
  const { client, zone, locale, open } = useBookings();
  const { busy, run } = useSave();
  const today = dayIn(zone, new Date());
  const [date, setDate] = useState<string>(day ?? addDays(today, 1));
  const [draft, setDraft] = useState<RangeDraft[]>(() => draftOf(ranges.length > 0 ? ranges : [{ start: 540, end: 1020 }]));
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const dateErrorId = useId();
  const [initial] = useState(() => JSON.stringify({ date, draft }));
  const { close, question } = useDiscard(JSON.stringify({ date, draft }) !== initial, onClose);

  async function save() {
    if (!client) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) {
      setDateError(t("errors.date"));
      toFirstInvalid();
      return;
    }
    setDateError(null);
    const found = rangeProblem(draft);
    if (found) {
      setError({ key: found.key, text: t(`errors.${found.problem}`) });
      toFirstInvalid();
      return;
    }
    // A date moved in the sheet: the old date's hours go back to the weekday's.
    if (day && day !== date && !(await run((revision) => client.saveOverride(day, [], revision)))) return;
    if (await run((revision) => client.saveOverride(date, toRanges(draft), revision), t("overrides.saved"))) onClose();
  }

  return (
    <>
      <Sheet
        open
        onOpenChange={(next) => {
          if (!next) close();
        }}
        onDragClose={haptic}
        title={day ? t("overrides.editTitle", { day: dayWords(locale, day) }) : t("overrides.add")}
        description={t("overrides.sheetLead")}
        closeLabel={tEdit("close")}
        confirm={{ label: tEdit("save"), onConfirm: () => void save(), busy }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              {tEdit("save")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          className="grid min-w-0 gap-5"
          data-override-form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="grid gap-2">
            <span className="text-small font-medium">{t("overrides.date")}</span>
            <input
              type="date"
              value={date}
              min={today}
              onChange={(event) => setDate(event.target.value)}
              aria-invalid={dateError ? true : undefined}
              aria-describedby={dateError ? dateErrorId : undefined}
              className="h-control-lg min-w-0 rounded-md border border-line-input bg-surface-elevated px-3 text-body text-fg outline-none hover:border-fg-tertiary focus-visible:border-focus focus-visible:focus-field lg:pointer-fine:h-control-md"
            />
            {dateError ? (
              <span id={dateErrorId} className="text-small text-danger-strong">
                {dateError}
              </span>
            ) : null}
          </label>
          <RangeRows
            day={/^\d{4}-\d{2}-\d{2}$/.test(date) ? dayWords(locale, date) : ""}
            ranges={draft}
            onChange={(next) => {
              setError(null);
              setDraft(next);
            }}
            error={error}
          />
          {/* A whole day off is time off, not other hours: the way there, below the sentence, never inside it. */}
          <div className="grid justify-items-start gap-2">
            <p className="text-small text-fg-secondary">{t("overrides.closedHint")}</p>
            <Button
              size="sm"
              variant="ghost"
              icon={icons.holiday}
              onClick={() => {
                onClose();
                open({ kind: "timeOff" });
              }}
            >
              {t("timeOff.add")}
            </Button>
          </div>
        </form>
      </Sheet>
      {question}
    </>
  );
}

function TimeOffSection({ calendar }: { calendar: CalendarData }) {
  const t = useTranslations("app.bookings.hours");
  const id = useId();
  const { client, zone, locale, open, now } = useBookings();
  const { run } = useSave();
  const today = dayIn(zone, new Date(now));
  const entries = calendar.timeOff
    .filter((entry) => ("toDay" in entry ? entry.toDay >= today : Date.parse(entry.to) > now))
    .sort((a, b) => ("fromDay" in a ? a.fromDay : dayIn(zone, new Date(a.from))).localeCompare("fromDay" in b ? b.fromDay : dayIn(zone, new Date(b.from))));
  const [rowsRef, leaving] = useRowFocus(entries.length);
  const when = (entry: CalendarData["timeOff"][number]) =>
    "fromDay" in entry
      ? entry.fromDay === entry.toDay
        ? dayWords(locale, entry.fromDay, true)
        : `${dayWords(locale, entry.fromDay)} – ${dayWords(locale, entry.toDay)}`
      : formatRangeIn(locale, zone, new Date(entry.from), new Date(entry.to));
  return (
    <Section
      id={id}
      title={t("timeOff.title")}
      lead={t("timeOff.lead")}
      list={rowsRef}
      action={
        <Button variant="secondary" icon={icons.holiday} className="justify-self-start" data-row-add onClick={() => open({ kind: "timeOff" })}>
          {t("timeOff.add")}
        </Button>
      }
    >
      {entries.length > 0 ? (
        // role="list": Safari (VoiceOver) drops the list semantics without it
        <Card as="ul" size="none" role="list" className="overflow-hidden" data-time-off-list>
          {entries.map((entry, index) => (
            <li key={entry.id} className="flex min-w-0 items-center gap-2 border-line ps-4 pe-2 py-2 not-first:border-t" data-time-off={entry.id}>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-body wrap-anywhere">{entry.label ?? t("timeOff.unnamed")}</span>
                <span className="text-small text-fg-secondary">{when(entry)}</span>
              </span>
              <IconButton
                icon={icons.delete}
                label={t("timeOff.remove", { name: entry.label ?? when(entry) })}
                data-row-remove
                onClick={() => {
                  leaving(index);
                  if (client) void run((revision) => client.deleteTimeOff(entry.id, revision), t("timeOff.removed"));
                }}
              />
            </li>
          ))}
        </Card>
      ) : (
        <Card as="p" size="sm" className="text-small text-fg-secondary">{t("timeOff.none")}</Card>
      )}
    </Section>
  );
}

function HolidaysSection({ calendar }: { calendar: CalendarData }) {
  const t = useTranslations("app.bookings.hours");
  const tHoliday = useTranslations("app.bookings.holidays");
  const id = useId();
  const { client, state, zone, lang, locale, open } = useBookings();
  const { busy, run } = useSave();
  const region = state?.settings.holidayRegion ?? null;
  const country = zoneCountry(zone);
  // Germany by the zone's country; a zone outside the list keeps a Bundesland already chosen.
  const germany = country === "DE" || (country === null && isHolidayRegion(region));
  const today = dayIn(zone, new Date());
  const list: Holiday[] = germany ? holidaysBetween(region, today, addDays(today, 364)) : [];
  const overrides = new Map(calendar.holidayOverrides.map((entry) => [entry.day, entry.open]));
  const regionNames = HOLIDAY_REGIONS.map((code) => ({ value: code, label: t(`regions.${code}`) })).sort((a, b) => a.label.localeCompare(b.label, lang));

  if (!germany) {
    const name = country ? new Intl.DisplayNames([lang], { type: "region" }).of(country) : null;
    return (
      <Section id={id} title={t("holidays.title")}>
        <Card size="sm" className="grid gap-3" data-holidays-elsewhere>
          <p className="text-small text-pretty">{name ? t("holidays.elsewhere", { country: name }) : t("holidays.elsewhereUnknown")}</p>
          <Button variant="secondary" icon={icons.holiday} className="justify-self-start" onClick={() => open({ kind: "timeOff" })}>
            {t("timeOff.add")}
          </Button>
        </Card>
      </Section>
    );
  }

  return (
    <Section id={id} title={t("holidays.title")} lead={region ? t("holidays.lead") : undefined}>
      <Select
        label={t("holidays.region")}
        value={region ?? ""}
        placeholder={t("holidays.noRegion")}
        onValueChange={(next) => {
          if (!client) return;
          void run((revision) => client.saveSettings({ holidayRegion: next === "" ? null : next }, revision), t("holidays.saved"));
        }}
        options={regionNames}
        hint={region ? undefined : t("holidays.noRegionHint")}
        size="auto"
      />
      {list.length > 0 ? (
        // role="list": Safari (VoiceOver) drops the list semantics without it
        <Card as="ul" size="none" role="list" className="overflow-hidden" data-holidays>
          {list.map((holiday) => {
            const name = tHoliday(holiday.name);
            const choice = overrides.get(holiday.day);
            const closed = holidayClosed(holiday, choice);
            const switchLabel = holiday.partial ? t("holidays.closeHere") : t("holidays.open");
            return (
              <li key={`${holiday.day}-${holiday.name}`} className="flex min-w-0 items-center justify-between gap-3 border-line px-4 py-3 not-first:border-t" data-holiday={holiday.day} data-closed={closed ? "" : undefined}>
                <span className="grid min-w-0 gap-0.5">
                  <span className="text-body wrap-anywhere">{name}</span>
                  <span className="text-small text-fg-secondary">
                    {dayWords(locale, holiday.day, true)} · {closed ? t("holidays.closed") : t("holidays.isOpen")}
                    {holiday.partial ? ` · ${t("holidays.partial")}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-small text-fg-secondary" aria-hidden>
                    {switchLabel}
                  </span>
                  <Switch
                    checked={holiday.partial ? choice === false : choice === true}
                    aria-disabled={busy ? true : undefined}
                    label={`${switchLabel} ${name}, ${dayWords(locale, holiday.day)}`}
                    onCheckedChange={(next) => {
                      if (!client || busy) return;
                      haptic();
                      // Statewide: true opens it, no row closes it again. Partial: false closes it, no row opens it again.
                      const value = next ? !holiday.partial : null;
                      void run((revision) => client.saveHolidayOverride(holiday.day, value, revision));
                    }}
                  />
                </span>
              </li>
            );
          })}
        </Card>
      ) : null}
    </Section>
  );
}
