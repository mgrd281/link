"use client";

import { Button, Card, EmptyState, Icon, icons, Skeleton, TextField } from "@linkyo/ui";
import { type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

import { Screen } from "@/features/app/plain-screen";
import { useNow } from "@/features/directions/poster/live-island";
import { supabaseEnabled } from "@/lib/supabase/config";

import { ACTIVITY_GROUPS, groupsFor, type ActivityGroup } from "./activity/groups";
import { useActivity, type Activity } from "./activity/use-activity";
import { ACTIVITY_ICONS } from "./activity-icons";
import { bdi, ltr } from "./bidi";
import { useRefresh } from "./customers/gate";
import { EmailText } from "./email-text";
import { FilterSegments } from "./filter-segments";
import { timeAgo } from "./format";
import { LoadFailed } from "./orders/load";
import { useAdmin } from "./session";
import type { ActivityEvent } from "./types";
import { oneOf, useSearchText, useUrlState } from "./url-state";

/** Real accounts read actions straight from the database, which may know names this build does not. */
const iconFor = (action: string): LucideIcon => (ACTIVITY_ICONS as Partial<Record<string, LucideIcon>>)[action] ?? icons.activity;

/** One sentence per change, newest first, grouped by day: who did what to which page. */
export function ActivityList({ events, now }: { events: ActivityEvent[]; now: number | null }) {
  const t = useTranslations("admin.activity");
  const locale = useLocale();
  const { db } = useAdmin();
  const who = (email: string) => db.members.find((member) => member.email === email)?.name ?? email;
  // The database may write an action this build has no sentence for yet: show its raw name, never crash.
  const describe = (event: ActivityEvent) => {
    const key = `actions.${event.action.replace(".", "_")}`;
    return t.has(key) ? t.rich(key, { actor: who(event.actor), target: event.target, bdi: event.action.startsWith("ip.") ? ltr : bdi }) : `${who(event.actor)} · ${event.action} · ${event.target}`;
  };
  return (
    <ol className="grid grid-cols-1 gap-1">
      {events.map((event) => (
        <li key={event.id} className="flex min-w-0 items-start gap-3 rounded-md px-1 py-2">
          <span className="grid size-control-md shrink-0 place-items-center rounded-full bg-canvas-muted text-fg-secondary">
            <Icon icon={iconFor(event.action)} size="sm" />
          </span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            {/* A member's name may be a 30-letter username without a break: it wraps, never widens the page. */}
            <span className="text-small wrap-anywhere">
              <EmailText>{describe(event)}</EmailText>
            </span>
            <time dateTime={event.at} className="text-caption text-fg-tertiary">
              {now === null ? "" : timeAgo(event.at, now, locale)}
            </time>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What stands in the address (url-state.ts); what somebody searches for never does. */
const FIELDS = { kind: oneOf(Object.keys(ACTIVITY_GROUPS) as ActivityGroup[], "all") };

/**
 * The whole log of the team, a page at a time, with a filter and a search. A log that could not be read is never "no
 * entries", and "that's the whole log" stands only where it is: not under the newest 300 an older database gives.
 */
export function ActivityScreen() {
  const t = useTranslations("admin.activity");
  const { can, membersFailed, prepared } = useAdmin();
  const { busy, refresh } = useRefresh();
  const now = useNow();
  const [address, setAddress] = useUrlState(FIELDS);
  const [search, setSearch] = useSearchText();
  const groups = groupsFor(can);
  // The address of the bookings, opened by a role that sees none of them.
  const kind = groups.includes(address.kind) ? address.kind : "all";
  const { status, events, more, partial, old, loadMore, reload } = useActivity({ kinds: ACTIVITY_GROUPS[kind], search });
  const chosen = kind !== "all" || search.trim() !== "";

  return (
    <Screen title={t("title")} lead={t("lead")} wide>
      {/* Beside each other only from xl: eight segments are wide. A finger gets 48 px for the field and 44 for a segment. */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_auto] xl:items-end">
        <TextField id="activity-search" label={t("search")} icon={icons.search} value={search} onChange={(event) => setSearch(event.target.value)} type="search" autoComplete="off" size="auto" />
        <FilterSegments label={t("filter")} value={kind} onValueChange={(next) => setAddress({ kind: next })} options={groups.map((value) => ({ value, label: t(`filters.${value}`) }))} />
      </div>
      {/* A name is found through the team's list; without it the log is only searched for what stands in its entries. */}
      {membersFailed && search.trim() !== "" ? <LoadFailed title={t("namesFailed")} busy={busy} onRetry={refresh} /> : null}
      {old ? <LoadFailed title={t("stale")} onRetry={reload} /> : null}
      {status === "loading" ? (
        <div className="grid grid-cols-1 gap-2" aria-busy>
          {[0, 1, 2, 3].map((line) => (
            <Skeleton key={line} className="h-control-xl rounded-lg" />
          ))}
        </div>
      ) : status === "failed" ? (
        <LoadFailed onRetry={reload} />
      ) : events.length === 0 && more === "none" ? (
        <EmptyState framed icon={icons.activity} title={chosen ? t("noMatch") : t("empty")} />
      ) : (
        <Days events={events} now={now} />
      )}
      <Foot shown={status === "ready" ? events.length : null} more={more} loadMore={loadMore} end={partial !== null || events.length === 0 ? null : chosen ? t("endFiltered") : t("end")} />
      <div className="grid gap-1 text-caption text-fg-tertiary">
        {partial === null ? null : <p>{t.rich("notePartial", { count: partial, bdi })}</p>}
        <p>{t.rich(prepared === "team" ? "noteTeam" : supabaseEnabled ? "noteReal" : "note", { bdi })}</p>
      </div>
    </Screen>
  );
}

/** One card per day; a day that goes on with the next page stays one card. A day of another year says which. */
function Days({ events, now }: { events: ActivityEvent[]; now: number | null }) {
  const locale = useLocale();
  const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const dayOfYear = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const year = now === null ? null : new Date(now).getFullYear();
  const groups = events.reduce<{ key: string; label: string; events: ActivityEvent[] }[]>((all, event) => {
    const at = new Date(event.at);
    const label = (year === null || at.getFullYear() === year ? day : dayOfYear).format(at);
    const last = all.at(-1);
    if (last?.label === label) last.events.push(event);
    else all.push({ key: event.id, label, events: [event] });
    return all;
  }, []);
  return groups.map((group) => (
    <Card as="section" size="lg" key={group.key} aria-label={group.label} className="grid grid-cols-1 gap-2 p-4">
      <h2 className="text-small font-semibold text-fg-secondary">{group.label}</h2>
      <ActivityList events={group.events} now={now} />
    </Card>
  ));
}

/**
 * Under the entries: how many there are (`shown`, null while nobody knows), and the way to the next page, a notice where
 * that one failed, or the sentence that this is all. The line with the number stands there in every state, so that a
 * screen reader hears it change with each filter and each page.
 */
function Foot({ shown, more, loadMore, end }: Pick<Activity, "more" | "loadMore"> & { shown: number | null; end: string | null }) {
  const t = useTranslations("admin.activity");
  const heldRef = useRef(false);
  return (
    <div className="grid grid-cols-1 justify-items-start gap-3">
      <p role="status" className={shown ? "text-small text-fg-secondary tabular-nums" : "sr-only"}>
        {shown === null ? "" : t("shown", { count: shown })}
      </p>
      {shown === null ? null : more === "failed" ? (
        <WayOn key="failed" heldRef={heldRef}>
          <LoadFailed title={t("moreFailed")} onRetry={loadMore} />
        </WayOn>
      ) : more !== "none" ? (
        <WayOn key="more" heldRef={heldRef}>
          <Button variant="secondary" loading={more === "loading"} onClick={loadMore}>
            {t("more")}
          </Button>
        </WayOn>
      ) : end ? (
        <WayOn key="end" heldRef={heldRef}>
          <p tabIndex={-1} className="text-small text-fg-secondary outline-none">
            {end}
          </p>
        </WayOn>
      ) : null}
    </div>
  );
}

/** What stands at the end of the list. When something else takes its place while it has the focus, that gets the focus. */
function WayOn({ heldRef, children }: { heldRef: RefObject<boolean>; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // A layout effect: its end runs while the pressed button is still there, and the next one's start after it is gone.
  useLayoutEffect(() => {
    const here = box.current;
    if (heldRef.current) here?.querySelector<HTMLElement>("button, [tabindex]")?.focus({ preventScroll: true });
    heldRef.current = false;
    return () => {
      heldRef.current = here?.contains(document.activeElement) ?? false;
    };
  }, [heldRef]);
  return <div ref={box}>{children}</div>;
}
