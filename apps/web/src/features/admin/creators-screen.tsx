"use client";

import { hasImage } from "@linkyo/blocks";
import { Avatar, Badge, Button, cn, EmptyState, Icon, icons, Segmented, Skeleton, TextField } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";

import { useOwnerPictureSrc } from "@/features/app/owner-picture";
import { Screen } from "@/features/app/plain-screen";
import { useNow } from "@/features/directions/poster/live-island";
import { Link } from "@/i18n/navigation";
import { pageAddress } from "@/lib/page-url";
import { touchSegmented } from "@/lib/touch";

import { madeHere, useCreatorRows, usePublished, type CreatorRow } from "./data";
import { WRAPS } from "./fits";
import { timeAgo } from "./format";
import { LoadFailed } from "./orders/load";
import { NewPageSheet } from "./new-page-lazy";
import { DeviceDrafts } from "./prepared/device-drafts";
import { refreshPrepared, useUnsaved } from "./prepared/pages";
import { Unread } from "./prepared/unread";
import { useAdmin } from "./session";
import { StatusBadge } from "./status-badge";
import { LOCALES, nameIn } from "./types";
import { oneOf, useSearchText, useUrlState } from "./url-state";

const FILTERS = ["all", "draft", "ready", "published"] as const;
type Filter = (typeof FILTERS)[number];
/** `/admin/creators?status=ready`; what somebody searched for stays in this tab (url-state.ts). */
const FIELDS = { status: oneOf(FILTERS, "all") };

function CreatorAvatar({ row }: { row: CreatorRow }) {
  const locale = useLocale();
  const avatar = row.page?.profile.avatar;
  const src = useOwnerPictureSrc(hasImage(avatar) ? avatar.src : undefined);
  return <Avatar name={nameIn(row.name, locale) || row.username} src={src} size="md" />;
}

function Row({ row, now }: { row: CreatorRow; now: number | null }) {
  const t = useTranslations("admin.creators");
  const locale = useLocale();
  const name = nameIn(row.name, locale) || row.username;
  const unsaved = useUnsaved(row.slug, Boolean(row.draft?.server));
  return (
    <li>
      <Link
        href={`/admin/creators/${row.slug}`}
        className="group flex min-w-0 items-center gap-3 rounded-lg border border-line bg-surface p-3 transition-colors duration-micro hover:border-line-input focus-visible:focus-ring"
      >
        <CreatorAvatar row={row} />
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex min-w-0 items-center gap-1">
            {/* Whole, in its own direction: a Latin name in an Arabic row too. */}
            <bdi className="min-w-0 text-body font-semibold wrap-anywhere [[dir=rtl]_&]:text-right">{name}</bdi>
            {row.verified ? <Icon icon={icons.verified} size="sm" label={t("verified")} className="shrink-0 text-link" /> : null}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-secondary">
            {unsaved ? (
              <Badge size="sm" tone="danger">
                {t("unsaved")}
              </Badge>
            ) : null}
            {/* The list of the published pages says so above; a draft says where it stands. */}
            {row.draft && row.status !== "published" ? <StatusBadge status={row.status} /> : null}
            {row.draft && row.status !== "published" && (row.published || row.draft.server?.online) ? (
              <Badge size="sm" tone="outline">
                {t("live")}
              </Badge>
            ) : null}
            <span dir="ltr" className="min-w-0 wrap-anywhere rtl:text-end">
              {pageAddress(row.username)}
            </span>
            <span className="inline-flex max-w-full items-center gap-1">
              <Icon icon={icons.email} size="sm" className="shrink-0" />
              <span className="min-w-0 wrap-anywhere">{t("invites", { count: row.invites })}</span>
            </span>
            {row.updatedAt && now !== null ? <span>{timeAgo(row.updatedAt, now, locale)}</span> : null}
          </span>
        </span>
        <Icon icon={icons.next} size="md" className="shrink-0 text-fg-tertiary" />
      </Link>
    </li>
  );
}

/** One of the screen's lists, named by its heading. `action` stands between its lead and its rows. */
function Part({ title, lead, busy, action, children }: { title: string; lead?: string; busy?: boolean; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-1">
        <h2 id={id} className="text-title">
          {title}
        </h2>
        {lead ? <p className="text-small text-fg-secondary">{lead}</p> : null}
      </div>
      {action}
      {busy ? (
        <div className="grid grid-cols-1 gap-2" aria-busy>
          {children}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-2">{children}</ul>
      )}
    </section>
  );
}

/**
 * Every prepared page, in up to three lists: what the team is working on, the drafts only this browser holds, and what is
 * published for a creator to claim. Search and filter keep it quick with many creators. Until the server and the database
 * have answered nothing here counts their pages, says that there are none or calls an address free. In the demo, and on a
 * database without prepared pages, the first list does not exist (`prepared`).
 */
export function CreatorsScreen() {
  const t = useTranslations("admin.creators");
  const tStatus = useTranslations("admin.status");
  const tTeam = useTranslations("admin.team");
  const locale = useLocale();
  const { db, can, prepared, preparedOld } = useAdmin();
  const published = usePublished(db.token);
  const rows = useCreatorRows(db, published);
  const now = useNow();
  const [{ status: filter }, set] = useUrlState(FIELDS);
  const [query, setQuery] = useSearchText();
  const [creating, setCreating] = useState(false);

  const needle = query.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (filter === "all" || row.status === filter) &&
      (!needle || [row.slug, row.username, ...Object.values(row.name)].some((text) => text.toLowerCase().includes(needle))),
  );
  const team = prepared === "team";
  /** The team's pages are not here (yet): then only what is not said cannot be wrong. */
  const unread = prepared === "loading" || prepared === "failed";
  const listed = published.status === "ready" && !unread;
  const inWork = visible.filter((row) => row.draft?.server && row.status !== "published");
  const drafts = visible.filter((row) => row.draft && !row.draft.server);
  const live = visible.filter((row) => !row.draft || (row.draft.server && row.status === "published"));
  const here = Object.values(db.drafts).filter(madeHere);
  /** What this device alone knows is counted at once; the rest once everybody has answered. */
  const counted = (status: Filter) =>
    listed || (!team && !unread && (status === "draft" || status === "ready"))
      ? { count: status === "all" ? rows.length : rows.filter((row) => row.status === status).length }
      : {};

  const unlisted = published.status === "error" ? <LoadFailed title={t("publishedError")} onRetry={published.reload} /> : null;

  return (
    <Screen
      title={t("title")}
      lead={t("lead")}
      wide
      actions={
        <>
          <Button asChild variant="ghost" icon={icons.templates} className={cn(WRAPS.md, "max-md:hidden")}>
            <Link href="/admin/templates">{t("templates")}</Link>
          </Button>
          {can("pages.create") ? (
            // The sheet looks an address up in the rows: without the server's it would call a taken one free.
            <Button variant="primary" icon={icons.add} className={WRAPS.md} disabled={!listed} onClick={() => setCreating(true)}>
              {t("new")}
            </Button>
          ) : null}
        </>
      }
    >
      {/* Beside two buttons a phone's title breaks inside its words: there the templates have a line of their own. */}
      <Button asChild variant="ghost" icon={icons.templates} className={cn(WRAPS.md, "justify-self-start md:hidden")}>
        <Link href="/admin/templates">{t("templates")}</Link>
      </Button>

      {/* A finger gets 44 px: the field is 48 px tall on touch screens ("auto"), the segments 44 (touchSegmented). */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <TextField id="creators-search" label={t("search")} icon={icons.search} value={query} onChange={(event) => setQuery(event.target.value)} type="search" autoComplete="off" size="auto" />
        <Segmented
          label={t("filter")}
          value={filter}
          onValueChange={(next) => set({ status: next })}
          className={touchSegmented}
          // The count is the segment's badge: one line, never "Alle ·" over "14" (A-11).
          formatCount={(value) => new Intl.NumberFormat(locale).format(value)}
          options={FILTERS.map((value) => ({
            value,
            label: value === "all" ? t("all") : tStatus(value),
            ...counted(value),
          }))}
        />
      </div>

      {preparedOld ? <Unread title={tTeam("stale")} onRetry={refreshPrepared} /> : null}
      {prepared === "failed" ? (
        <Unread title={t("teamError")} onRetry={refreshPrepared} />
      ) : prepared === "loading" ? (
        <Part title={t("teamTitle")} lead={t("teamLead")} busy>
          <Skeleton className="h-control-xl rounded-lg" />
          <Skeleton className="h-control-xl rounded-lg" />
        </Part>
      ) : inWork.length > 0 ? (
        <Part title={t("teamTitle")} lead={t("teamLead")}>
          {inWork.map((row) => (
            <Row key={row.slug} row={row} now={now} />
          ))}
        </Part>
      ) : listed && visible.length === 0 ? (
        <EmptyState
          framed
          size="lg"
          icon={icons.creators}
          title={rows.length === 0 ? t("emptyTitle") : t("noMatch")}
          description={rows.length === 0 ? t("emptyBody") : undefined}
          action={
            rows.length === 0 && can("pages.create") ? (
              <Button variant="primary" size="lg" icon={icons.add} onClick={() => setCreating(true)}>
                {t("new")}
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {drafts.length > 0 ? (
        <Part
          title={t("draftsTitle")}
          lead={t("draftsLead")}
          action={team && here.length > 0 && can("pages.create") ? <DeviceDrafts drafts={here} taken={published.status === "ready" ? published.taken : null} /> : null}
        >
          {drafts.map((row) => (
            <Row key={row.slug} row={row} now={now} />
          ))}
        </Part>
      ) : null}

      {published.status === "error" && live.length === 0 ? (
        unlisted
      ) : published.status === "loading" ? (
        <Part title={t("publishedTitle")} busy>
          <Skeleton className="h-control-xl rounded-lg" />
          <Skeleton className="h-control-xl rounded-lg" />
        </Part>
      ) : live.length > 0 ? (
        <Part title={t("publishedTitle")} action={unlisted}>
          {live.map((row) => (
            <Row key={row.slug} row={row} now={now} />
          ))}
        </Part>
      ) : null}

      <NewPageSheet open={creating} onOpenChange={setCreating} taken={rows} team={team} links={published.status === "ready" ? published.taken : []} defaultLocale={LOCALES.find((code) => code === locale) ?? "de"} />
    </Screen>
  );
}
