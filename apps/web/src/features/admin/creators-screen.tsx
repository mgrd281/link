"use client";

import { hasImage, profileSchema, RESERVED_USERNAMES } from "@linkyo/blocks";
import { Avatar, Badge, Button, cn, EmptyState, Icon, icons, Segmented, Select, Sheet, Skeleton, TextField } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode, type SubmitEvent } from "react";
import { z } from "zod";

import { Screen } from "@/features/app/screen";
import { useNow } from "@/features/directions/poster/live";
import { resolveMedia } from "@/features/directions/shared/media";
import { Link, useRouter } from "@/i18n/navigation";
import { CREATOR_DOMAIN, pageAddress } from "@/lib/page-url";
import { touchSegmented } from "@/lib/touch";
import { haptic } from "@/lib/haptics";

import { useCreatorRows, usePublished, type CreatorRow } from "./data";
import { isolate } from "./bidi";
import { WRAPS } from "./fits";
import { timeAgo } from "./format";
import { LoadFailed } from "./orders/load";
import { useAdmin } from "./session";
import { adminStore, blankPreparedPage } from "./store";
import { LOCALES, nameIn, type Locale } from "./types";
import { oneOf, useSearchText, useUrlState } from "./url-state";

const FILTERS = ["all", "draft", "ready", "published"] as const;
type Filter = (typeof FILTERS)[number];
/** `/admin/creators?status=ready`; what somebody searched for stays in this tab (url-state.ts). */
const FIELDS = { status: oneOf(FILTERS, "all") };

export function StatusBadge({ status }: { status: CreatorRow["status"] }) {
  const t = useTranslations("admin.status");
  return (
    <Badge size="sm" tone={status === "published" ? "success" : status === "ready" ? "primary" : "neutral"} dot>
      {t(status)}
    </Badge>
  );
}

function CreatorAvatar({ row }: { row: CreatorRow }) {
  const locale = useLocale();
  const avatar = row.page?.profile.avatar;
  const src = hasImage(avatar) ? resolveMedia(avatar.src) : undefined;
  return <Avatar name={nameIn(row.name, locale) || row.username} src={typeof src === "string" ? src : src?.src} size="md" />;
}

function Row({ row, now }: { row: CreatorRow; now: number | null }) {
  const t = useTranslations("admin.creators");
  const locale = useLocale();
  const name = nameIn(row.name, locale) || row.username;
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
            <bdi className="min-w-0 text-body font-semibold wrap-anywhere">{name}</bdi>
            {row.verified ? <Icon icon={icons.verified} size="sm" label={t("verified")} className="shrink-0 text-link" /> : null}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-secondary">
            {/* The list of the published pages says so above; a draft says where it stands. */}
            {row.draft ? <StatusBadge status={row.status} /> : null}
            {row.draft && row.published ? (
              <Badge size="sm" tone="outline">
                {t("live")}
              </Badge>
            ) : null}
            <span dir="ltr" className="min-w-0 wrap-anywhere">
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

/** One of the screen's two lists, named by its heading. */
function Part({ title, lead, busy, children }: { title: string; lead?: string; busy?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-1">
        <h2 id={id} className="text-title">
          {title}
        </h2>
        {lead ? <p className="text-small text-fg-secondary">{lead}</p> : null}
      </div>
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
 * Every prepared page, in two lists: what is being built, which only this browser holds, and what the server has
 * published for a creator to claim. Search and filter keep it quick with many creators. Until the server has answered
 * nothing here counts its pages, says that there are none or calls an address free.
 */
export function CreatorsScreen() {
  const t = useTranslations("admin.creators");
  const tStatus = useTranslations("admin.status");
  const locale = useLocale();
  const { db, can } = useAdmin();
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
  const listed = published.status === "ready";
  const drafts = visible.filter((row) => row.draft);
  const live = visible.filter((row) => !row.draft);
  /** What this device alone knows is counted at once; the rest once the server has answered. */
  const counted = (status: Filter) =>
    listed || status === "draft" || status === "ready" ? { count: status === "all" ? rows.length : rows.filter((row) => row.status === status).length } : {};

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

      {listed && visible.length === 0 ? (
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
        <Part title={t("draftsTitle")} lead={t("draftsLead")}>
          {drafts.map((row) => (
            <Row key={row.slug} row={row} now={now} />
          ))}
        </Part>
      ) : null}

      {published.status === "error" ? (
        <LoadFailed title={t("publishedError")} onRetry={published.reload} />
      ) : published.status === "loading" ? (
        <Part title={t("publishedTitle")} busy>
          <Skeleton className="h-control-xl rounded-lg" />
          <Skeleton className="h-control-xl rounded-lg" />
        </Part>
      ) : live.length > 0 ? (
        <Part title={t("publishedTitle")}>
          {live.map((row) => (
            <Row key={row.slug} row={row} now={now} />
          ))}
        </Part>
      ) : null}

      <NewPageSheet open={creating} onOpenChange={setCreating} taken={rows} defaultLocale={LOCALES.find((code) => code === locale) ?? "de"} />
    </Screen>
  );
}

const slugPattern = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/;
const clean = (value: string) => value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64);

/** Name, address, language and (optionally) the creator's email: everything else happens in the editor. */
function NewPageSheet({ open, onOpenChange, taken, defaultLocale }: { open: boolean; onOpenChange: (open: boolean) => void; taken: CreatorRow[]; defaultLocale: Locale }) {
  const t = useTranslations("admin.creators.create");
  const tLocales = useTranslations("admin.locales");
  const { me } = useAdmin();
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [locale, setLocale] = useState<Locale>(defaultLocale);
  const [email, setEmail] = useState("");
  const [tried, setTried] = useState(false);

  const address = slug ?? username;
  const usernameError = !profileSchema.shape.username.safeParse(username).success
    ? "invalid"
    : RESERVED_USERNAMES.has(username)
      ? "reserved"
      : taken.some((row) => row.username === username)
        ? "taken"
        : null;
  const slugError = !slugPattern.test(address) ? "invalid" : taken.some((row) => row.slug === address) ? "taken" : null;
  const emailError = email.trim() && !z.email().safeParse(email.trim()).success ? "invalid" : null;
  const nameError = name.trim() ? null : "missing";

  const reset = () => {
    setName("");
    setUsername("");
    setSlug(null);
    setEmail("");
    setTried(false);
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTried(true);
    const first = nameError ? "new-name" : usernameError ? "new-username" : slugError ? "new-slug" : emailError ? "new-email" : null;
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    const displayName = name.trim();
    adminStore.createDraft(me.email, {
      slug: address,
      name: { [locale]: displayName },
      username,
      pages: { [locale]: blankPreparedPage(displayName, username, locale) },
      theme: { template: "nocturne" },
      invites: email.trim() ? [email.trim().toLowerCase()] : [],
      verified: false,
      status: "draft",
    });
    onOpenChange(false);
    reset();
    router.push(`/admin/creators/${address}`);
  };

  return (
    <Sheet onDragClose={haptic}
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
      title={t("title")}
      description={t("lead")}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button variant="primary" type="submit" form="new-page-form">
            {t("submit")}
          </Button>
        </>
      }
    >
      <form id="new-page-form" noValidate onSubmit={submit} className="grid grid-cols-1 gap-5">
        <TextField id="new-name" label={t("name")} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required error={tried && nameError ? t("nameMissing") : undefined} />
        <TextField
          id="new-username"
          label={t("username")}
          ltr
          leading={`${CREATOR_DOMAIN}/`}
          value={username}
          onChange={(event) => setUsername(clean(event.target.value).slice(0, 30))}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          required
          hint={t("usernameHint")}
          error={(tried || username.length >= 3) && usernameError ? t.markup(`usernameErrors.${usernameError}`, { bdi: isolate }) : undefined}
        />
        <TextField
          id="new-slug"
          label={t("slug")}
          ltr
          leading="/p/"
          value={address}
          onChange={(event) => setSlug(clean(event.target.value))}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          hint={t("slugHint")}
          error={tried && slugError ? t.markup(`slugErrors.${slugError}`, { bdi: isolate }) : undefined}
        />
        <Select size="auto" label={t("locale")} value={locale} onValueChange={setLocale} options={LOCALES.map((value) => ({ value, label: tLocales(value) }))} />
        <TextField
          id="new-email"
          label={t("email")}
          type="email"
          ltr
          icon={icons.email}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="off"
          inputMode="email"
          hint={t("emailHint")}
          error={tried && emailError ? t("emailInvalid") : undefined}
        />
      </form>
    </Sheet>
  );
}
