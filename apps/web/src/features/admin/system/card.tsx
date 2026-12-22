"use client";

import { Badge, Button, ChartTable, cn, Icon, IconButton, icons, Skeleton } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";

import { bdi, isolate } from "@/features/admin/bidi";
import { count, timeAgo } from "@/features/admin/format";
import { LoadFailed } from "@/features/admin/orders/load";
import { Panel } from "@/features/app/screen";
import { supabaseEnabled } from "@/lib/supabase/config";

import { useSystem, type SystemReading } from "./read";
import { SETUP_IDS, type Heartbeat, type Judged, type Level, type MailCounts, type Problem, type SystemDatabase } from "./state";

/** Each level's glyph and tint. The word always stands beside it: colour is never the only sign. */
const LOOK: Record<Level, { icon: LucideIcon; tint: string; tile: string }> = {
  ok: { icon: icons.success, tint: "text-success-strong", tile: "bg-canvas-muted" },
  look: { icon: icons.warning, tint: "text-warning-strong", tile: "bg-warning-subtle" },
  act: { icon: icons.error, tint: "text-danger-strong", tile: "bg-danger-subtle" },
  idle: { icon: icons.unchanged, tint: "text-fg-secondary", tile: "bg-canvas-muted" },
  unknown: { icon: icons.help, tint: "text-fg-secondary", tile: "bg-canvas-muted" },
};
const TONE = { ok: "success", look: "warning", act: "danger" } as const;
/** A small button whose words wrap instead of leaving a narrow screen or large text (as the media kit's `FIX_BUTTON`). */
const WRAPPING_BUTTON = "h-auto min-h-control-sm max-w-full justify-self-start py-1 text-start whitespace-normal";
/** A figure nobody can read here: a dash, never a 0. */
const DASH = "–";

const useWords = () => useTranslations("admin.overview.system");
type Words = ReturnType<typeof useWords>;

/** A cron job by its name in the reader's language; one without a label yet by its own. */
const jobName = (t: Words, job: string) => (t.has(`jobs.${job}`) ? t(`jobs.${job}`) : isolate(job));

const summaryOf = (t: Words, { level, problems }: Judged) => t(`summary.${level}`, { count: problems.filter((problem) => problem.level === level).length });
/** "14:32", in the reader's own time zone. */
const clock = (iso: string, locale: string) => new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(new Date(iso));

function LevelWord({ level, children }: { level: Level; children: ReactNode }) {
  return (
    // The word gives the line its baseline, not the glyph: it then sits level with the label beside it.
    <span className="inline-flex max-w-full items-baseline gap-1">
      <Icon icon={LOOK[level].icon} size="sm" className={cn("shrink-0 self-center", LOOK[level].tint)} />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

function Tile({ check, level, label, value }: { check: string; level: Level; label: ReactNode; value: string }) {
  const t = useWords();
  return (
    // Three rows of the grid, shared with the tiles beside it: a label of two lines moves its row's figures down together.
    <div data-system-check={check} data-level={level} className={cn("row-span-3 grid min-w-0 grid-cols-1 grid-rows-subgrid content-start gap-1 rounded-md p-3", LOOK[level].tile)}>
      <dt className={cn("text-caption text-pretty break-words", LOOK[level].tile === "bg-canvas-muted" ? "text-fg-secondary" : "text-fg")}>{label}</dt>
      <dd className="text-title break-words tabular-nums">{value}</dd>
      <dd className="text-caption text-fg">
        <LevelWord level={level}>{t(`level.${level}`)}</LevelWord>
      </dd>
    </div>
  );
}

function Tiles({ answer, judged, at }: SystemReading) {
  const t = useWords();
  const locale = useLocale();
  const { site } = answer;
  const db = answer.database === "missing" ? null : answer.database;
  const { tiles, cronFine, cronAll } = judged;
  const lastOkAt = db?.heartbeats?.find((beat) => beat.job === "bookings")?.lastOkAt ?? null;
  const outbox = db?.outbox ?? null;
  const known = (level: Level, value: string) => (level === "unknown" ? DASH : value);
  return (
    // Two tiles side by side need 14 rem: with text at 200 % on a phone they stand one below the other.
    <div className="@container">
      <dl className="grid grid-cols-2 gap-3 @max-menu:grid-cols-1 lg:grid-cols-4">
        <Tile check="bookings-job" level={tiles.job} label={t("tiles.job")} value={known(tiles.job, lastOkAt === null ? t("tiles.jobNever") : timeAgo(lastOkAt, Date.parse(at), locale))} />
        <Tile
          check="booking-mails"
          level={tiles.mails}
          label={t.rich("tiles.mails", { bdi })}
          value={
            outbox === null
              ? DASH
              : // Switched off with e-mails still queued: they wait there, whatever a rehearsed heartbeat says.
                tiles.mails === "idle" && outbox.queued > 0
                ? t("tiles.mailsQueued", { count: outbox.queued })
                : known(tiles.mails, t("tiles.mailsValue", { count: count(outbox.day.sent, locale) }))
          }
        />
        <Tile
          check="cron"
          level={tiles.cron}
          label={t("tiles.cron")}
          value={cronAll === 0 ? DASH : t("tiles.cronValue", { fine: count(cronFine, locale), all: count(cronAll, locale) })}
        />
        <Tile
          check="client-errors"
          level={tiles.errors}
          label={t("tiles.errors")}
          value={site.errorReports ? known(tiles.errors, count(db?.clientErrors?.sinceYesterday ?? 0, locale)) : t("states.off")}
        />
      </dl>
    </div>
  );
}

/** What a line's sentence needs: a time in words, tasks and settings by their names. */
function useProblemValues(at: string) {
  const t = useWords();
  const locale = useLocale();
  return ({ count: many, when, jobs, stale, connected, what }: Problem) => ({
    bdi,
    count: many ?? 0,
    when: when === undefined ? t("rows.never") : timeAgo(when, Date.parse(at), locale),
    jobs: new Intl.ListFormat(locale, { type: "conjunction" }).format((jobs ?? []).map((job) => jobName(t, job))),
    stale: count(stale ?? 0, locale),
    connected: count(connected ?? 0, locale),
    what: what === undefined ? "" : t(`setup.${what}`),
  });
}

function Problems({ problems, at }: { problems: readonly Problem[]; at: string }) {
  const t = useWords();
  const values = useProblemValues(at);
  return (
    <ul aria-label={t("problemsLabel")} className="grid grid-cols-1 gap-3">
      {problems.map((problem) => (
        <li key={`${problem.id}-${problem.what ?? ""}`} data-problem={problem.id} data-level={problem.level} className="flex items-start gap-3">
          <span className={cn("grid size-control-sm shrink-0 place-items-center rounded-md", LOOK[problem.level].tile, LOOK[problem.level].tint)}>
            <Icon icon={LOOK[problem.level].icon} size="sm" />
          </span>
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-1 break-words">
            <p className="text-small font-medium">
              <span className="sr-only">{t(`level.${problem.level}`)}: </span>
              {t.rich(`problems.${problem.id}.what`, values(problem))}
            </p>
            <p className="text-small text-fg-secondary">{t.rich(`problems.${problem.id}.fix`, { bdi })}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 grid-cols-1 content-start gap-2">
      <h3 className="text-small font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** The kit's table in a column no wider than the card: on a phone it scrolls inside its frame, never the page. */
const WITHIN = "min-w-0 grid-cols-1";

/** Label and value on one line each; where both do not fit (large text), the value goes below, still at the end. */
function Rows({ rows }: { rows: readonly { key: string; label: ReactNode; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
      {rows.map(({ key, label, value }) => (
        <div key={key} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-small">
          <dt className="min-w-0 break-words text-fg-secondary">{label}</dt>
          <dd className="ms-auto max-w-full text-end tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const JOBS = [
  ["bookings", "bookingsJob"],
  ["booking-calendars", "calendarsJob"],
  ["bookings-parity", "parity"],
] as const;
const RESULTS = ["sent", "delivered", "undeliverable", "failed", "expired", "unknown"] as const satisfies readonly (keyof MailCounts)[];

function Bookings({ db, at }: { db: SystemDatabase; at: string }) {
  const t = useWords();
  const locale = useLocale();
  const { heartbeats, outbox, calendars } = db;
  const last = (beat: Heartbeat | undefined) => (heartbeats === null ? DASH : beat?.lastOkAt ? timeAgo(beat.lastOkAt, Date.parse(at), locale) : t("rows.never"));
  const figure = (value: number | undefined) => (value === undefined ? DASH : count(value, locale));
  const others = (heartbeats ?? []).filter((beat) => !JOBS.some(([job]) => job === beat.job));
  return (
    <Group title={t("details.bookings")}>
      <Rows
        rows={[
          ...JOBS.map(([job, label]) => ({ key: job, label: t(`rows.${label}`), value: last(heartbeats?.find((beat) => beat.job === job)) })),
          // A heartbeat without a rule: shown as it is, never judged.
          ...others.map((beat) => ({ key: beat.job, label: t("rows.otherJob", { job: isolate(beat.job) }), value: last(beat) })),
          { key: "queued", label: t("rows.queued"), value: figure(outbox?.queued) },
          { key: "due", label: t("rows.due"), value: figure(outbox?.due) },
          { key: "retrying", label: t("rows.retrying"), value: figure(outbox?.retrying) },
          { key: "connected", label: t("rows.connected"), value: figure(calendars?.connected) },
          { key: "stale", label: t("rows.stale"), value: figure(calendars?.stale) },
          { key: "broken", label: t("rows.broken"), value: figure(calendars?.broken) },
        ]}
      />
      {outbox === null ? null : (
        <ChartTable
          caption={t("mails.caption")}
          showLabel={t("mails.show")}
          hideLabel={t("mails.hide")}
          defaultOpen
          className={WITHIN}
          rowKey={(result) => result}
          rows={RESULTS}
          columns={[
            { key: "result", label: t("mails.result"), cell: (result) => t(`mails.${result}`) },
            { key: "day", label: t.markup("mails.day", { bdi: isolate }), numeric: true, cell: (result) => count(outbox.day[result], locale) },
            { key: "week", label: t.markup("mails.week", { bdi: isolate }), numeric: true, cell: (result) => count(outbox.week[result], locale) },
          ]}
        />
      )}
    </Group>
  );
}

function Runs({ readable, jobs, at }: { readable: boolean; jobs: Judged["cron"]; at: string }) {
  const t = useWords();
  const locale = useLocale();
  if (jobs.length === 0) return <p className="text-small text-fg-secondary">{t(readable ? "runs.none" : "runs.unknown")}</p>;
  return (
    <ChartTable
      caption={t("runs.caption")}
      showLabel={t("runs.show")}
      hideLabel={t("runs.hide")}
      defaultOpen
      className={WITHIN}
      rowKey={(job) => job.job}
      rows={jobs}
      columns={[
        {
          key: "job",
          label: t("runs.job"),
          cell: ({ job }) => (
            // The kit keeps a row's name on one line; here it wraps, so a phone shows the state beside it.
            <span className="grid whitespace-normal">
              {t.has(`jobs.${job}`) ? <span>{t(`jobs.${job}`)}</span> : null}
              <span className="text-caption text-fg-secondary">
                <bdi dir="ltr">{job}</bdi>
              </span>
            </span>
          ),
        },
        { key: "state", label: t("runs.state"), cell: ({ level }) => <LevelWord level={level}>{t(`level.${level}`)}</LevelWord> },
        { key: "last", label: t("runs.last"), cell: ({ lastRunAt }) => (lastRunAt === null ? t("runs.never") : timeAgo(lastRunAt, Date.parse(at), locale)) },
      ]}
    />
  );
}

/** The card's body for one answer, without a request or a clock of its own (card.test.tsx draws it). */
export function SystemView({ answer, judged, at }: SystemReading) {
  const t = useWords();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const id = useId();
  const { level, problems, setup } = judged;
  const db = answer.database === "missing" ? null : answer.database;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge tone={TONE[level]}>
          <Icon icon={LOOK[level].icon} size="xs" />
          {summaryOf(t, judged)}
        </Badge>
        <time dateTime={at} className="text-small text-fg-secondary tabular-nums">
          {t("asOf", { time: clock(at, locale) })}
        </time>
      </div>
      <Tiles answer={answer} judged={judged} at={at} />
      {problems.length > 0 ? <Problems problems={problems} at={at} /> : null}
      <Button variant="ghost" size="sm" className={WRAPPING_BUTTON} aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        <Icon icon={icons.expand} size="sm" className={cn("transition-transform duration-standard ease-standard motion-reduce:transition-none", open && "rotate-180")} />
        {t(open ? "details.hide" : "details.show")}
      </Button>
      <div id={id} hidden={!open}>
        <div className="grid grid-cols-1 gap-6">
          <Group title={t("details.setup")}>
            <Rows
              rows={SETUP_IDS.map((what) => ({
                key: what,
                label: t(`setup.${what}`),
                value: <LevelWord level={setup[what].level}>{t(`states.${setup[what].state}`)}</LevelWord>,
              }))}
            />
          </Group>
          {db?.has.bookings ? <Bookings db={db} at={at} /> : null}
          <Group title={t("details.cron")}>
            <Runs readable={db !== null && db.cron !== null} jobs={judged.cron} at={at} />
          </Group>
        </div>
      </div>
    </>
  );
}

/**
 * "System": whether the work nobody sees is being done (programme H3.3). Owners only; the database decides that again
 * (`admin_system_state()`). It reads and never gates: when it fails, the rest of the Overview stands as it is.
 */
export function SystemCard() {
  const t = useWords();
  const locale = useLocale();
  const { state, busy, news, refresh } = useSystem();
  const said = news === null ? "" : news.pressed ? t("refreshed", { summary: summaryOf(t, news.reading.judged), time: clock(news.reading.at, locale) }) : summaryOf(t, news.reading.judged);
  const retry = async () => {
    // The button goes with the notice it stands in: the card's title takes the focus.
    if (await refresh()) document.getElementById("system-title")?.focus();
  };
  return (
    <div data-system data-level={state.status === "ready" ? state.data.judged.level : undefined} className="min-w-0">
      <Panel title={t("title")} id="system-title" action={<IconButton icon={icons.refresh} label={t("refresh")} loading={busy} onClick={() => void refresh()} />}>
        {state.status === "ready" ? <SystemView {...state.data} /> : null}
        {state.status === "failed" ? <LoadFailed onRetry={() => void retry()} /> : null}
        {state.status === "loading" ? (
          <div aria-busy className="grid grid-cols-1 gap-4">
            <Skeleton className="h-6 w-24" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {["job", "mails", "cron", "errors"].map((tile) => (
                <Skeleton key={tile} className="h-24 rounded-md" />
              ))}
            </div>
          </div>
        ) : null}
        {supabaseEnabled ? null : <p className="text-caption text-fg-secondary">{t("demo")}</p>}
        <p role="status" className="sr-only">
          {said}
        </p>
      </Panel>
    </div>
  );
}
