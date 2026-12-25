"use client";

import type { Page } from "@linkyo/blocks";
import { withoutStoredSources } from "@linkyo/blocks/feed-source";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import {
  Badge,
  Button,
  cn,
  ConfirmDialog,
  Icon,
  IconButton,
  icons,
  languageIcon,
  Segmented,
  Select,
  Skeleton,
  TabPanel,
  TabsRoot,
  TabStrip,
  TextField,
  toast,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import type { Account, Result, Site } from "@/features/account/types";
import { DesignScreen } from "@/features/app/design-screen";
import { EditorScreen } from "@/features/app/editor-screen";
import { MediaOwnerProvider } from "@/features/app/media-owner";
import { Panel, Screen } from "@/features/app/plain-screen";
import { PhonePreview } from "@/features/app/preview";
import { AddSheet, EditSheet } from "@/features/app/sheets-lazy";
import { EditorProvider, useSite, type SiteDoc } from "@/features/app/site-context";
import { SwitchRow } from "@/features/app/switch-row";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { Link, useRouter } from "@/i18n/navigation";
import { copyText } from "@/lib/clipboard";
import { CREATOR_DOMAIN, pageAddress } from "@/lib/page-url";
import { touchSegmented } from "@/lib/touch";

import { bdi, isolate } from "./bidi";
import { onlineAsIs, usePublished, type PublishedPage } from "./data";
import { useOrigin } from "./format";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { LoadFailed } from "./orders/load";
import { inviteProblem, usernameProblem } from "./page-checks";
import { usePageActions } from "./prepared/actions";
import { exportPrepared } from "./prepared/device";
import { TeamInvitesPanel } from "./prepared/invites-panel";
import { Locked } from "./prepared/locked";
import { TeamPublishPanel } from "./prepared/publish-panel";
import { HeldBack, SaveLine, SaveNotice } from "./prepared/save-line";
import { readOf, typeOn } from "./prepared/store";
import { Unread } from "./prepared/unread";
import { usePreparedPage } from "./prepared/use-page";
import { useStored } from "./prepared/use-stored";
import { useAdmin } from "./session";
import { StatusBadge } from "./status-badge";
import { adminStore } from "./store";
import { LOCALES, nameIn, type Locale, type PreparedDraft } from "./types";

const EMPTY_LEGAL = { name: "", address: "", email: "", phone: "" };

/**
 * The prepared page in a phone frame, without an editor (published pages, read-only roles). A stored `source` (only a
 * merge may set one, and with it the offsale mark: ADR 0104) is dropped first, so a row draws as its own status says;
 * from @linkyo/blocks/feed-source, which the Poster brings anyway, never the merge.
 */
export function StaticPhone({ page, theme, className }: { page: Page; theme: CreatorThemeConfig; className?: string }) {
  const resolved = useMemo(() => resolveCreatorTheme(theme, { rtlScript: page.profile.locale === "ar" }), [theme, page.profile.locale]);
  const shown = useMemo(() => ({ ...page, blocks: page.blocks.map(withoutStoredSources) }), [page]);
  return (
    <div className={cn("relative mx-auto w-full max-w-preview overflow-hidden rounded-xl border border-line-strong bg-ink p-1", className)}>
      <div className="relative size-full overflow-hidden rounded-lg" style={{ transform: "translateZ(0)" }}>
        <div className="absolute inset-0 overflow-y-auto overscroll-contain" tabIndex={0} role="region" aria-label={page.profile.displayName}>
          <PosterRenderer page={shown} theme={resolved} preview />
        </div>
      </div>
    </div>
  );
}

const pickLocale = (pages: Partial<Record<Locale, Page>>, preferred: string): Locale =>
  LOCALES.find((code) => code === preferred && pages[code]) ?? LOCALES.find((code) => pages[code]) ?? "de";

/**
 * One creator's prepared page. Drafts open in the same editor creators use (page, design), plus the
 * team's own controls: invites, verification, languages, status, publishing. Pages that are already
 * live can be looked at and copied into a draft to change them.
 */
export function CreatorScreen({ slug }: { slug: string }) {
  const t = useTranslations("admin.creator");
  const tNav = useTranslations("admin.nav");
  const { db, prepared } = useAdmin();
  const published = usePublished(db.token);
  const router = useRouter();
  const { draft, status, moved, retry } = usePreparedPage(slug);
  // The screen goes along with the draft that was open here: the page of the team that has its link never takes its place.
  const [leaving, setLeaving] = useState<string | null>(null);
  if (moved !== undefined && leaving !== moved) setLeaving(moved);
  useEffect(() => {
    if (leaving === null) return;
    router.replace(`/admin/creators/${leaving}`);
    toast({ title: t.markup("moved", { link: leaving, bdi: isolate }) });
  }, [leaving, router, t]);
  const server = published.status === "ready" ? published.pages.find((page) => page.slug === slug) : undefined;

  if (leaving !== null && leaving !== slug) return <Coming />;
  if (draft) return <DraftEditor key={slug} draft={draft} server={server} published={published} />;
  // Something with this link is known here and is on its way: the page of the code would only flash up before it.
  if (server && (status === "ready" || !db.drafts[slug])) return <PublishedView page={server} />;
  if (status === "loading" || (status === "ready" && published.status === "loading")) return <Coming />;
  // Not read is not "not found".
  if (status === "failed" || published.status === "error") {
    return (
      <Screen title={tNav("creators")}>
        <BackLink />
        {status === "failed" ? <Unread onRetry={retry} /> : <LoadFailed onRetry={published.reload} />}
      </Screen>
    );
  }
  return (
    <Screen title={t("notFoundTitle")} lead={prepared === "team" ? t("notFoundTeam") : t("notFoundLead")}>
      <BackLink />
    </Screen>
  );
}

/** The room of a page that is on its way. */
function Coming() {
  return (
    <div className="mx-auto grid max-w-content grid-cols-1 gap-4 px-4 pt-10 md:px-8" aria-busy>
      <Skeleton className="h-control-xl w-1/2 rounded-md" />
      <Skeleton className="h-control-xl rounded-lg" />
    </div>
  );
}

function BackLink() {
  const t = useTranslations("admin.creator");
  return (
    <Link href="/admin/creators" className="inline-flex min-h-touch-target items-center gap-2 justify-self-start rounded-sm text-small font-semibold text-link focus-visible:focus-ring hover:text-fg transition-colors duration-micro">
      <Icon icon={icons.back} size="sm" />
      {t("back")}
    </Link>
  );
}

/** Copyable link with a label, for the links the team sends to a creator. */
function LinkRow({ label, href, note }: { label: string; href: string; note?: string | undefined }) {
  const t = useTranslations("admin.creator");
  return (
    <div className="grid grid-cols-1 gap-1">
      <p className="text-small font-medium">{label}</p>
      <div className="flex min-w-0 items-center gap-2 rounded-md border border-line bg-canvas-muted ps-3 pe-1">
        <span dir="ltr" className="min-w-0 flex-1 truncate py-2 text-start text-small text-fg-secondary">
          {href}
        </span>
        <IconButton
          icon={icons.copy}
          size="sm"
          label={t("copy", { label })}
          onClick={() => void copyText(href).then((ok) => toast({ title: ok ? t("copied") : t("copyFailed"), tone: ok ? "success" : "danger" }))}
        />
      </div>
      {note ? <p className="text-caption text-fg-tertiary">{note}</p> : null}
    </div>
  );
}

function CreatorLinks({ slug, username, locales, live }: { slug: string; username: string; locales: Locale[]; live: Live }) {
  const t = useTranslations("admin.creator.links");
  const tLocales = useTranslations("admin.locales");
  const origin = useOrigin();
  return (
    <Panel title={t("title")} id="links-title">
      {locales.map((locale) => (
        <div key={locale} className="grid grid-cols-1 gap-3">
          {locales.length > 1 ? <p className="text-caption font-semibold tracking-wide text-fg-tertiary uppercase">{tLocales(locale)}</p> : null}
          <LinkRow label={t("preview")} href={`${origin}/${locale}/p/${slug}`} />
          <LinkRow label={t("invite")} href={`${origin}/${locale}/signup?name=${username}&invite=${slug}`} />
        </div>
      ))}
      {live === null ? null : (
        <p className={cn("rounded-md px-3 py-2 text-small", live ? "bg-success-subtle text-success-strong" : "bg-canvas-muted text-fg-secondary")}>{live ? t("live") : t("notLive")}</p>
      )}
    </Panel>
  );
}

/** A page that is live on the server: look at it, share its links, or copy it into a draft to change it. */
function PublishedView({ page }: { page: PublishedPage }) {
  const t = useTranslations("admin.creator");
  const tLocales = useTranslations("admin.locales");
  const uiLocale = useLocale();
  const { me, can } = useAdmin();
  const locales = LOCALES.filter((code) => page.pages[code]);
  const [locale, setLocale] = useState(pickLocale(page.pages, uiLocale));
  const shown = page.pages[locale];

  const copy = () => {
    adminStore.createDraft(
      me.email,
      { slug: page.slug, name: page.name, username: page.username, pages: page.pages, theme: page.theme, invites: [], publishedInvites: page.invites, verified: page.verified, status: "draft" },
      "page.copy",
    );
    toast({ title: t("copiedToDraft"), tone: "success" });
  };

  return (
    <Screen
      title={nameIn(page.name, uiLocale) || page.username}
      lead={t("publishedLead")}
      wide
      actions={
        can("pages.edit") ? (
          <Button variant="primary" icon={icons.edit} onClick={copy}>
            {t("editCopy")}
          </Button>
        ) : null
      }
    >
      <BackLink />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <Panel>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status="published" />
              {page.verified ? (
                <Badge size="sm" tone="primary">
                  <Icon icon={icons.verified} size="sm" />
                  {t("verified")}
                </Badge>
              ) : null}
              <Badge size="sm">
                <Icon icon={icons.email} size="sm" />
                {t("invitesCount", { count: page.invites })}
              </Badge>
              {page.examples ? <Badge size="sm" tone="warning">{t("examples")}</Badge> : null}
            </div>
            <p className="text-small text-fg-secondary">{t("publishedBody")}</p>
          </Panel>
          <CreatorLinks slug={page.slug} username={page.username} locales={locales} live />
        </div>
        <div className="grid grid-cols-1 content-start gap-3">
          {locales.length > 1 ? <Segmented label={t("language")} value={locale} onValueChange={setLocale} options={locales.map((value) => ({ value, label: tLocales(value) }))} className={touchSegmented} /> : null}
          {shown ? <StaticPhone page={shown} theme={page.theme} className="aspect-short" /> : null}
        </div>
      </div>
    </Screen>
  );
}

/**
 * The editor's bar stays at the top while it leaves the page the larger half of the window. With letters at twice their
 * size on a phone, or a line about a change that is not stored, it goes with the page instead of covering it.
 */
function EditorBar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  useEffect(() => {
    const here = bar.current;
    if (!here) return undefined;
    const measure = () => {
      setTall(here.offsetHeight > window.innerHeight / 2);
    };
    const watching = new ResizeObserver(measure);
    watching.observe(here);
    window.addEventListener("resize", measure);
    return () => {
      watching.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div ref={bar} className={cn("layer-sticky sticky top-16 border-b border-line bg-canvas lg:top-0", tall && "static")}>
      {children}
    </div>
  );
}

type Tab = "page" | "design" | "settings";

/** Whether the page is published; null while the list of those is on its way or could not be read: then nobody says "not yet". */
type Live = boolean | null;
type PublishedList = ReturnType<typeof usePublished>;

function DraftEditor({ draft, server, published }: { draft: PreparedDraft; server: PublishedPage | undefined; published: PublishedList }) {
  const t = useTranslations("admin.creator");
  const tLocales = useTranslations("admin.locales");
  const uiLocale = useLocale();
  const { can } = useAdmin();
  const actions = usePageActions();
  const editable = can("pages.edit");
  const [chosenTab, setTab] = useState<Tab>(editable ? "page" : "settings");
  // Viewing as a role without editing (owners can switch any time): Design falls back to the preview.
  const tab: Tab = !editable && chosenTab === "design" ? "page" : chosenTab;
  const [chosen, setChosen] = useState<Locale>(pickLocale(draft.pages, uiLocale));
  const locale = draft.pages[chosen] ? chosen : pickLocale(draft.pages, uiLocale);
  const locales = LOCALES.filter((code) => draft.pages[code]);
  const page = draft.pages[locale];
  const name = nameIn(draft.name, locale) || draft.username;
  const slug = draft.slug;
  const read = draft.server?.read;

  const write = useCallback(
    (doc: SiteDoc): Result => {
      // An editor writes its last change once more when it closes. On a page that was read anew since, that would be the
      // old document on top of the new one: it is dropped, as `SiteProvider` does it for a creator's own page.
      if (readOf(slug) !== read) return { ok: true };
      const stored = actions.edit(slug, (current) => ({
        ...current,
        theme: doc.theme,
        pages: { ...current.pages, [locale]: { profile: { ...doc.profile, username: current.username, verified: current.verified }, blocks: doc.blocks } },
      }));
      return stored ? { ok: true } : { ok: false, error: "storageFull" };
    },
    [actions, slug, locale, read],
  );

  if (!page) return null;
  // The editor works on a stand-in account: the prepared page's address, no login behind it.
  const account: Account = { id: `prepared:${slug}`, email: draft.invites[0] ?? "", username: draft.username, createdAt: draft.updatedAt };
  const site: Site = { page: { ...page, profile: { ...page.profile, verified: draft.verified } }, theme: draft.theme, legal: EMPTY_LEGAL, onboarded: true, updatedAt: draft.updatedAt };
  const tabs: { value: Tab; label: string }[] = [
    ...(editable
      ? [
          { value: "page" as const, label: t("tabs.page") },
          { value: "design" as const, label: t("tabs.design") },
        ]
      : [{ value: "page" as const, label: t("tabs.preview") }]),
    { value: "settings", label: t("tabs.settings") },
  ];

  /** A page of the team online with changes, or a copy of a page of the code: beside the draft there is a live one. */
  const beside = draft.server ? Boolean(draft.server.online) && !onlineAsIs(draft) : Boolean(server);

  return (
    <EditorProvider key={`${slug}:${locale}`} account={account} site={site} write={write} revision={read} previewHref={`/admin/preview/${slug}?lang=${locale}`}>
      <HeldBack slug={slug} />
      {/* The pictures of a page of the team lie in the page's own folder, and not in the account of whoever adds them. */}
      <MediaOwnerProvider value={draft.server ? `prepared/${slug}` : null}>
      {/* The bar's strip and the panels below are one set of tabs. A real box, not `contents`: it holds the whole screen, so
          the bar stays stuck to its end, and Next.js looks for the first box of a new page to open it at its top. */}
      <TabsRoot value={tab} onValueChange={setTab}>
        <EditorBar>
          {/* Phones: who and what on the first row, the tabs on a row of their own, so nothing covers the status (A-11). */}
          <div data-editor-header className="mx-auto grid max-w-content grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 md:flex md:flex-wrap md:gap-x-4 md:px-8">
            <Link
              href="/admin/creators"
              aria-label={t("back")}
              className="grid size-touch-target shrink-0 place-items-center rounded-md text-fg hover:bg-hover focus-visible:focus-ring"
            >
              <Icon icon={icons.back} size="md" />
            </Link>
            <div className="grid min-w-0 gap-0.5 md:flex-1">
              <p className="flex min-w-0 items-center gap-2">
                {/* The box takes the name's own direction: a Latin name loses its end in Arabic too, not its beginning. */}
                <bdi className="min-w-0 truncate text-body-lg font-semibold">{name}</bdi>
                {draft.verified ? <Icon icon={icons.verified} size="sm" label={t("verified")} className="shrink-0 text-link" /> : null}
              </p>
              <p data-editor-status className="flex min-w-0 flex-wrap items-center gap-2 text-caption text-fg-secondary">
                <StatusBadge status={onlineAsIs(draft) ? "published" : draft.status} />
                {beside ? (
                  <Badge size="sm" tone="outline">
                    {t("liveVersion")}
                  </Badge>
                ) : null}
                <span dir="ltr" className="min-w-0 truncate">
                  {pageAddress(draft.username)}
                </span>
                {draft.server && editable ? <SaveLine slug={slug} /> : null}
              </p>
            </div>
            <div className="col-span-full flex min-w-0 flex-wrap items-center gap-2 md:col-auto">
              {/* Phones: with several languages the switch goes below the tabs, before it takes one of them off the screen. */}
              <TabStrip label={t("tabsLabel")} onValueChange={setTab} tabs={tabs} scroll className="max-md:grow max-md:[&>*]:flex-1" />
              {locales.length > 1 ? (
                <Segmented size="sm" label={t("language")} value={locale} onValueChange={setChosen} options={locales.map((value) => ({ value, label: tLocales(value) }))} className={cn(touchSegmented, "max-md:grow max-md:[&>button]:grow")} />
              ) : null}
            </div>
          </div>
          {/* Also for a role that may not change it any more: what it had typed is not stored. */}
          {draft.server ? <SaveNotice slug={slug} /> : null}
        </EditorBar>

        <TabPanel key={tab} value={tab}>
          {tab === "page" && editable ? <EditorScreen title={t("pageTitle")} lead={t.markup("pageLead", { name, bdi: isolate })} /> : null}
          {tab === "page" && !editable ? (
            <Screen title={t("tabs.preview")} lead={t("readOnly")}>
              <PhonePreview className="aspect-short" />
            </Screen>
          ) : null}
          {tab === "design" && editable ? <DesignScreen /> : null}
          {tab === "settings" ? <SettingsTab draft={draft} locale={locale} server={server} published={published} onLanguage={setChosen} /> : null}
        </TabPanel>
      </TabsRoot>
      {editable ? (
        <>
          <AddSheet />
          <EditSheet />
        </>
      ) : null}
      </MediaOwnerProvider>
    </EditorProvider>
  );
}

/** Everything that is not the page itself: who it is for, who may take it over, and getting it live. */
export function SettingsTab({ draft, locale, server, published, onLanguage }: { draft: PreparedDraft; locale: Locale; server: PublishedPage | undefined; published: Pick<PublishedList, "status" | "reload">; onLanguage: (locale: Locale) => void }) {
  const t = useTranslations("admin.creator");
  const tCreators = useTranslations("admin.creators");
  const live: Live = draft.server ? draft.server.online !== null : published.status === "ready" ? Boolean(server) : null;
  const locales = LOCALES.filter((code) => draft.pages[code]);

  return (
    <Screen title={t("settingsTitle")} lead={t("settingsLead")} wide>
      {published.status === "error" && !draft.server ? <LoadFailed title={tCreators("publishedError")} onRetry={published.reload} /> : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          {draft.server ? <TeamPublishPanel draft={draft} server={draft.server} /> : <PublishPanel draft={draft} />}
          {draft.server ? <TeamInvitesPanel slug={draft.slug} server={draft.server} /> : <InvitesPanel draft={draft} />}
          <VerifyPanel draft={draft} />
        </div>
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          <IdentityPanel key={`${draft.slug}:${locale}`} draft={draft} locale={locale} />
          <LanguagesPanel draft={draft} locale={locale} onLanguage={onLanguage} />
          <CreatorLinks slug={draft.slug} username={draft.username} locales={locales} live={live} />
          <DeletePanel draft={draft} live={live} />
        </div>
      </div>
    </Screen>
  );
}

function VerifyPanel({ draft }: { draft: PreparedDraft }) {
  const t = useTranslations("admin.creator");
  const { can } = useAdmin();
  const actions = usePageActions();
  const { flush } = useSite();
  /** Where the switch was just put, until it is stored. */
  const [wanted, setWanted] = useState<boolean | null>(null);
  const allowed = can("creators.verify");

  const verify = async (on: boolean) => {
    if (wanted !== null) return;
    setWanted(on);
    flush();
    const outcome = await actions.verify(draft.slug, on);
    setWanted(null);
    // What is not stored is said by the save line; a browser that is full never said anything here.
    if (draft.server && outcome !== true && outcome !== STEP_UP_CANCELLED && outcome !== "unsaved") toast({ title: t(outcome === "conflict" ? "publish.errors.conflict" : "publish.errors.failed"), tone: "danger" });
  };

  return (
    <Panel title={t("verify.title")} id="verify-title">
      <SwitchRow label={t("verify.label")} description={t("verify.description")} checked={wanted ?? draft.verified} disabled={!allowed} onChecked={(on) => void verify(on)} />
      {allowed ? null : <Locked>{t("verify.locked")}</Locked>}
    </Panel>
  );
}

/** Getting a draft of this browser live: a file, a command and a release. A page of the team has `TeamPublishPanel`. */
function PublishPanel({ draft }: { draft: PreparedDraft }) {
  const t = useTranslations("admin.creator.publish");
  const tStatus = useTranslations("admin.status");
  const { me, can, prepared } = useAdmin();
  const actions = usePageActions();
  const stored = useStored(draft.slug);
  const allowed = can("pages.publish");
  const file = `linkyo-${draft.slug}.json`;
  const command = `node apps/web/scripts/prepare-page.mjs --add ${file}`;

  const download = async () => {
    // The last edit may still be waiting for autosave: save it, then export what is stored.
    const data = await exportPrepared((await stored()) ?? draft);
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: "application/json" }));
    const anchor = Object.assign(document.createElement("a"), { href: url, download: file });
    anchor.click();
    URL.revokeObjectURL(url);
    adminStore.record(me.email, "page.export", draft.slug);
  };

  return (
    <Panel title={t("title")} id="publish-title">
      {allowed ? (
        <Segmented
          label={t("status")}
          value={draft.status}
          onValueChange={(status) => void actions.status(draft.slug, status)}
          options={(["draft", "ready"] as const).map((value) => ({ value, label: tStatus(value) }))}
          className={touchSegmented}
        />
      ) : (
        <div className="flex items-center gap-2">
          <StatusBadge status={draft.status} />
        </div>
      )}
      <p className="text-small text-fg-secondary">{draft.status === "ready" ? t("readyBody") : t("draftBody")}</p>
      {allowed ? (
        <ol className="grid grid-cols-1 gap-3">
          <li className="grid grid-cols-1 gap-2">
            <p className="text-small font-medium">{t.rich("step1", { bdi })}</p>
            <Button icon={icons.download} disabled={draft.status !== "ready"} onClick={() => void download()} className="justify-self-start">
              {t("download")}
            </Button>
            {draft.status === "ready" ? null : <p className="text-caption text-fg-tertiary">{t("readyFirst")}</p>}
          </li>
          <li className="grid grid-cols-1 gap-2">
            <p className="text-small font-medium">{t.rich("step2", { bdi })}</p>
            <div className="flex min-w-0 items-center gap-2 rounded-md border border-line bg-canvas-muted ps-3 pe-1">
              <code dir="ltr" className="min-w-0 flex-1 py-2 text-start text-caption break-all">
                {command}
              </code>
              <IconButton
                icon={icons.copy}
                size="sm"
                label={t("copyCommand")}
                onClick={() => void copyText(command).then((ok) => toast({ title: ok ? t("copied") : t("copyFailed"), tone: ok ? "success" : "danger" }))}
              />
            </div>
          </li>
          <li className="text-small font-medium">{t.rich("step3", { bdi })}</li>
        </ol>
      ) : (
        <Locked>{t("locked")}</Locked>
      )}
      {/* The one press it speaks of is there as soon as the team's pages are in the database. */}
      {prepared === "device" ? <p className="text-caption text-fg-tertiary">{t("phase1")}</p> : null}
    </Panel>
  );
}

function InvitesPanel({ draft }: { draft: PreparedDraft }) {
  const t = useTranslations("admin.creator.invites");
  const { can } = useAdmin();
  const actions = usePageActions();
  const allowed = can("invites.manage");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<"invalid" | "duplicate" | null>(null);

  const add = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = email.trim().toLowerCase();
    const problem = inviteProblem(value, draft.invites);
    if (problem) {
      setError(problem);
      return;
    }
    void actions.invite(draft.slug, value);
    setEmail("");
    setError(null);
  };

  return (
    <Panel title={t("title")} id="invites-title">
      <p className="text-small text-fg-secondary">{t("body")}</p>
      {draft.invites.length > 0 ? (
        <ul className="grid grid-cols-1 gap-2">
          {draft.invites.map((invite) => (
            <li key={invite} className="flex min-w-0 items-center gap-2 rounded-md border border-line ps-3 pe-1">
              <Icon icon={icons.email} size="sm" className="shrink-0 text-fg-tertiary" />
              <span dir="ltr" className="min-w-0 flex-1 truncate py-2 text-start text-small">
                {invite}
              </span>
              {allowed ? (
                <IconButton icon={icons.close} size="sm" label={t.markup("remove", { email: invite, bdi: isolate })} onClick={() => void actions.uninvite(draft.slug, invite)} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-md bg-warning-subtle px-3 py-2 text-small text-warning-strong">{draft.publishedInvites ? t("noneNew") : t("none")}</p>
      )}
      {draft.publishedInvites ? <p className="text-small text-fg-secondary">{t("published", { count: draft.publishedInvites })}</p> : null}
      {allowed ? (
        <form noValidate onSubmit={add} className="grid grid-cols-1 gap-2">
          <TextField
            id="invite-email"
            label={t("add")}
            type="email"
            ltr
            icon={icons.email}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
            autoComplete="off"
            inputMode="email"
            error={error ? t(`errors.${error}`) : undefined}
          />
          <Button type="submit" icon={icons.add} className="justify-self-start">
            {t("addButton")}
          </Button>
        </form>
      ) : (
        <Locked>{t("locked")}</Locked>
      )}
      <p className="text-caption text-fg-tertiary">{t.rich("privacy", { bdi })}</p>
    </Panel>
  );
}

/** The name in the preview label and the address the creator gets. */
function IdentityPanel({ draft, locale }: { draft: PreparedDraft; locale: Locale }) {
  const t = useTranslations("admin.creator.identity");
  const tCreate = useTranslations("admin.creators.create");
  const tLocales = useTranslations("admin.locales");
  const { can, db } = useAdmin();
  const actions = usePageActions();
  const stored = useStored(draft.slug);
  // Null: not typed in. Then the field shows what is stored, also when a colleague has just changed it.
  const [typedName, setName] = useState<string | null>(null);
  const [typedUsername, setUsername] = useState<string | null>(null);
  const name = typedName ?? draft.name[locale] ?? "";
  const username = typedUsername ?? draft.username;
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const allowed = can("pages.edit");
  // A draft that lies on this device alone never stops anybody from saving the team's page, nor the other way round.
  const usernameError = usernameProblem(username, (wanted) =>
    Object.values(db.drafts).some((other) => other.slug !== draft.slug && other.username === wanted && Boolean(other.server) === Boolean(draft.server)),
  );
  const changed = name.trim() !== (draft.name[locale] ?? "") || username !== draft.username;
  // What is typed here is no part of the page yet: no newer version slips in under it.
  useEffect(() => (changed ? typeOn(draft.slug) : undefined), [changed, draft.slug]);

  const save = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTried(true);
    if (busy || !name.trim() || usernameError) return;
    setBusy(true);
    if (await stored()) {
      actions.edit(draft.slug, (current) => ({ ...current, name: { ...current.name, [locale]: name.trim() }, username }));
      setName(null);
      setUsername(null);
      // Said once this change is stored too; why it is not says the save line.
      if (await stored()) toast({ title: t("saved"), tone: "success" });
    }
    setBusy(false);
  };

  return (
    <Panel title={t("title")} id="identity-title">
      <form noValidate onSubmit={(event) => void save(event)} className="grid grid-cols-1 gap-4">
        <TextField
          id="identity-name"
          label={t("name", { language: tLocales(locale) })}
          hint={t("nameHint")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={60}
          disabled={!allowed}
          error={tried && !name.trim() ? tCreate("nameMissing") : undefined}
        />
        <TextField
          id="identity-username"
          label={tCreate("username")}
          ltr
          leading={`${CREATOR_DOMAIN}/`}
          value={username}
          onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30))}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          disabled={!allowed}
          hint={t("usernameHint")}
          error={usernameError && (tried || username !== draft.username) ? tCreate.markup(`usernameErrors.${usernameError}`, { bdi: isolate }) : undefined}
        />
        {allowed ? (
          <Button type="submit" variant="primary" disabled={!changed} loading={busy} className="justify-self-start">
            {t("save")}
          </Button>
        ) : null}
      </form>
    </Panel>
  );
}

function LanguagesPanel({ draft, locale, onLanguage }: { draft: PreparedDraft; locale: Locale; onLanguage: (locale: Locale) => void }) {
  const t = useTranslations("admin.creator.languages");
  const tLocales = useTranslations("admin.locales");
  const { can } = useAdmin();
  const actions = usePageActions();
  const stored = useStored(draft.slug);
  const allowed = can("pages.edit");
  const present = LOCALES.filter((code) => draft.pages[code]);
  const missing = LOCALES.filter((code) => !draft.pages[code]);
  const [next, setNext] = useState<Locale | undefined>(missing[0]);
  const target = next && missing.includes(next) ? next : missing[0];

  const add = async () => {
    // The copy starts from what is stored, the sentence typed a moment ago included.
    const source = (await stored())?.pages[locale];
    if (!target || !source) return;
    actions.edit(
      draft.slug,
      (current) => ({
        ...current,
        name: { ...current.name, [target]: current.name[locale] ?? "" },
        pages: { ...current.pages, [target]: { ...source, profile: { ...source.profile, locale: target } } },
      }),
      "page.language",
    );
    onLanguage(target);
    toast({ title: t("added", { language: tLocales(target) }), tone: "success" });
  };

  const remove = async (code: Locale) => {
    if (!(await stored())) return;
    actions.edit(
      draft.slug,
      (current) => ({
        ...current,
        name: Object.fromEntries(Object.entries(current.name).filter(([key]) => key !== code)),
        pages: Object.fromEntries(Object.entries(current.pages).filter(([key]) => key !== code)),
      }),
      "page.language",
    );
  };

  return (
    <Panel title={t("title")} id="languages-title">
      <p className="text-small text-fg-secondary">{t("body")}</p>
      <ul className="flex flex-wrap gap-2">
        {present.map((code) => (
          <li key={code} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface ps-3 pe-1 text-small">
            <Icon icon={languageIcon} size="sm" className="text-fg-tertiary" />
            <span className="px-1 py-1">{tLocales(code)}</span>
            {allowed && present.length > 1 ? <IconButton icon={icons.close} size="sm" label={t("remove", { language: tLocales(code) })} onClick={() => void remove(code)} /> : null}
          </li>
        ))}
      </ul>
      {allowed && target ? (
        <div className="flex flex-wrap items-end gap-2">
          <Select size="auto" label={t("add")} value={target} onValueChange={setNext} options={missing.map((value) => ({ value, label: tLocales(value) }))} className="min-w-0 flex-1" />
          <Button icon={icons.add} onClick={() => void add()}>
            {t("addButton")}
          </Button>
        </div>
      ) : null}
      {allowed && target ? <p className="text-caption text-fg-tertiary">{t("copyHint", { language: tLocales(locale) })}</p> : null}
    </Panel>
  );
}

function DeletePanel({ draft, live }: { draft: PreparedDraft; live: Live }) {
  const t = useTranslations("admin.creator.delete");
  const { can } = useAdmin();
  const actions = usePageActions();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const team = draft.server !== undefined;
  // A page of the team goes as a whole. Of a draft of this browser only the draft goes, whatever is published: the button
  // calls it the page's end only where that is known.
  const button = team || live === false ? t("button") : t("buttonLive");
  if (!can("pages.delete")) return null;

  const remove = async () => {
    setBusy(true);
    const outcome = await actions.remove(draft.slug, () => router.replace("/admin/creators"));
    setBusy(false);
    if (outcome !== true && outcome !== STEP_UP_CANCELLED) toast({ title: t("failed"), tone: "danger" });
  };
  return (
    <Panel title={t("title")} id="delete-title">
      <p className="text-small text-fg-secondary">{team ? (live ? t("bodyTeamOnline") : t("bodyTeam")) : live ? t("bodyLive") : t("body")}</p>
      <Button variant="destructive" icon={icons.delete} loading={busy} onClick={() => setOpen(true)} className="justify-self-start">
        {button}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("confirmTitle")}
        description={t.rich(team ? "confirmBodyTeam" : "confirmBody", { name: draft.username, bdi })}
        confirmLabel={button}
        cancelLabel={t("cancel")}
        onConfirm={() => void remove()}
      />
    </Panel>
  );
}

