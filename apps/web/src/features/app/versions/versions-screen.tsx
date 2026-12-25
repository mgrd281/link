"use client";

import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Button, ConfirmDialog, Icon, icons, Sheet, Skeleton, toast } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { STORAGE_KEY } from "@/features/account/local-store";
import { accountStore } from "@/features/account/store";
import { themeStyle } from "@/features/creator/theme";
import { haptic } from "@/lib/haptics";
import { browserSupabase } from "@/lib/supabase/browser";

import { useFeedMerge } from "../event-feeds/feed-context";
import { ListGroup, ListRow } from "../list";
import { PhoneFrame } from "../phone-frame";
import { browserTimeZone, publishedDateOptions } from "../publishing/dates";
import { usePublishing } from "../publishing/publishing-context";
import { SETTINGS_HREF } from "../routes";
import { ColumnGroups, Screen } from "../screen";
import { useSite } from "../site-context";

import { demoVersionRows, keepDemoVersion, restoredDoc, sameAsNow, VERSION_COLUMNS, versionRows, VERSIONS_KEPT, type VersionRow, type VersionSite } from "./versions";

// The creator page's renderer, as the dashboard's preview loads it (the same chunk): read-only here.
const PosterRenderer = dynamic(() => import("@/features/directions/poster/renderer").then((module) => module.PosterRenderer));

type ListState = { status: "loading" } | { status: "failed" } | { status: "ready"; rows: VersionRow[] };
type VersionState = { status: "loading" } | { status: "failed" } | { status: "unreadable" } | { status: "ready"; version: VersionSite };

const bdi = { bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi> };

/** The demo store's JSON (its versions live there, ADR 0120); read again whenever the store says it changed. */
const readDemo = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
};
const subscribe = (listener: () => void) => accountStore.subscribe(listener);

/**
 * The account's versions, newest first. Real accounts: public.site_versions under row-level security (the owner's
 * rows; the query names the account too, as the export does), only the columns the list shows, read again after each
 * save of the page (`saved`) and on `reload`. The demo: the store's JSON in this browser.
 */
function useVersionList(accountId: string, saved: string): { state: ListState; reload: () => void } {
  const demo = accountStore.demo;
  const raw = useSyncExternalStore(subscribe, demo ? readDemo : () => "", () => "");
  const [attempt, setAttempt] = useState(0);
  const [live, setLive] = useState<{ key: string; state: ListState }>({ key: "", state: { status: "loading" } });
  const key = `${accountId}|${saved}|${String(attempt)}`;
  useEffect(() => {
    if (demo) return;
    let current = true;
    void Promise.resolve(
      browserSupabase()
        .from("site_versions")
        .select(VERSION_COLUMNS)
        .eq("profile_id", accountId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(VERSIONS_KEPT),
    )
      .then(({ data, error }) => (error ? { status: "failed" as const } : { status: "ready" as const, rows: versionRows(data) }))
      .catch(() => ({ status: "failed" as const }))
      .then((state) => {
        if (current) setLive((before) => ({ key, state: state.status === "failed" && before.state.status === "ready" ? before.state : state }));
      });
    return () => {
      current = false;
    };
  }, [accountId, demo, key]);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  if (demo) return { state: { status: "ready", rows: demoVersionRows(raw || null, accountId) }, reload };
  // A list already shown stays while it is read again (after a save); a first read shows the skeleton.
  return { state: live.key === key || live.state.status === "ready" ? live.state : { status: "loading" }, reload };
}

/** One version's page and look, read when it is opened (a snapshot can be large: never for the whole list). */
function useVersion(accountId: string, row: VersionRow | null): { state: VersionState; retry: () => void } {
  const demo = accountStore.demo;
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<{ key: string; state: VersionState }>({ key: "", state: { status: "loading" } });
  const key = row ? `${String(row.id)}|${String(attempt)}` : "";
  useEffect(() => {
    if (!row) return;
    let current = true;
    const open = async (): Promise<VersionState> => {
      const { demoVersion, parseVersion } = await import("./read-version");
      if (demo) {
        const kept = demoVersion(readDemo() || null, accountId, row.id);
        return kept ? { status: "ready", version: kept } : { status: "unreadable" };
      }
      const { data, error } = await browserSupabase().from("site_versions").select("snapshot").eq("profile_id", accountId).eq("id", row.id).maybeSingle();
      if (error) return { status: "failed" };
      const version = data ? parseVersion(data.snapshot) : null;
      return version ? { status: "ready", version } : { status: "unreadable" };
    };
    void open()
      .catch((): VersionState => ({ status: "failed" }))
      .then((state) => {
        if (current) setRead({ key, state });
      });
    return () => {
      current = false;
    };
  }, [accountId, demo, key, row]);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  if (!row) return { state: { status: "loading" }, retry };
  return { state: read.key === key ? read.state : { status: "loading" }, retry };
}

/**
 * The page as it is now becomes the newest version, so the restore never loses it (keep_my_page_version, or the demo's
 * own). Real accounts save what is waiting first; a save or a keep that fails answers false, and nothing is restored.
 */
async function keepCurrent(accountId: string): Promise<boolean> {
  if (accountStore.demo) return keepDemoVersion(window.localStorage, accountId);
  try {
    await accountStore.flush();
    const { error } = await browserSupabase().rpc("keep_my_page_version");
    return !error;
  } catch {
    return false;
  }
}

/** The version's page in a phone, drawn by the creator page's renderer: a picture of it, nothing in it reacts. */
function VersionPreview({ version, label }: { version: VersionSite; label: string }) {
  const { account } = useSite();
  const page = useFeedMerge(useMemo(() => ({ ...version.page, profile: { ...version.page.profile, username: account.username } }), [account.username, version.page]));
  const theme = useMemo(() => resolveCreatorTheme(version.theme, { rtlScript: page.profile.locale === "ar" }), [version.theme, page.profile.locale]);
  return (
    <PhoneFrame className="h-[70svh]">
      <div style={themeStyle(theme)} className="absolute inset-0 overflow-y-auto overscroll-contain bg-creator-bg" tabIndex={0} role="region" aria-label={label}>
        <div inert className="grid min-h-full">
          <PosterRenderer page={page} theme={theme} preview />
        </div>
      </div>
    </PhoneFrame>
  );
}

/**
 * Settings › Versionen (ADR 0120): the page's earlier versions, newest first, each with how long ago and when it was
 * saved; one opens in a sheet as the page looked then, and "Wiederherstellen" (after a question) makes it the working
 * copy. The restore is an edit like any other: one step to undo, saved by autosave, waiting for "Veröffentlichen"
 * under manual publishing (ADR 0098). Before it, the page as it is now becomes a version, so restoring that one undoes
 * the restore later too. What a restore never changes: the legal notice, the visibility settings, the media kit, the
 * address and the blue check, and whether a live block is live (`restoredDoc`).
 */
export function VersionsScreen() {
  const t = useTranslations("app.versions");
  const tApp = useTranslations("app");
  const format = useFormatter();
  const locale = useLocale();
  const { account, site, doc, dispatch, flush, latest } = useSite();
  const manual = usePublishing()?.manual === true;
  const { state: list, reload } = useVersionList(account.id, site.updatedAt);
  const [opened, setOpened] = useState<VersionRow | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { state: shown, retry } = useVersion(account.id, opened);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const statusId = useId();
  const [now] = useState(() => Date.now());

  const absolute = (at: string) => format.dateTime(new Date(at), publishedDateOptions(browserTimeZone(), locale));
  const relative = (at: string) => format.relativeTime(new Date(at), { now, numberingSystem: "latn" });
  const ready = shown.status === "ready" ? shown.version : null;
  const same = ready ? sameAsNow(ready, doc) : false;
  const canRestore = ready !== null && !same;

  const ask = () => {
    if (canRestore && !busy) setAsking(true);
  };

  const open = (row: VersionRow) => {
    setOpened(row);
    setSheetOpen(true);
  };

  const restore = async () => {
    if (!ready || busy) return;
    setBusy(true);
    // The change typed a moment ago is saved first, and becomes part of the version kept below.
    flush();
    const kept = await keepCurrent(account.id);
    setBusy(false);
    if (!kept) {
      toast({ title: t("toast.failed"), tone: "danger" });
      return;
    }
    const restored = restoredDoc(ready, latest());
    dispatch({ type: "replace", doc: restored });
    setSheetOpen(false);
    reload();
    toast({
      title: t("toast.restored"),
      // With manual publishing on, the restored page waits for "Veröffentlichen" like any change (ADR 0098).
      ...(manual ? { description: tApp("publishing.appliedNote") } : {}),
      tone: "success",
      action: {
        label: t("undo"),
        onAction: () => {
          // Takes back the restore only: after a later change a plain undo would take back that one instead.
          if (latest() === restored) dispatch({ type: "undo" });
        },
      },
    });
  };

  let rows: ReactNode;
  if (list.status === "loading") {
    rows = (
      <li aria-busy className="grid gap-2 px-4 py-3">
        <span className="sr-only">{t("loading")}</span>
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-1/2" />
      </li>
    );
  } else if (list.status === "failed") {
    rows = (
      <>
        <ListRow icon={icons.error} title={t("failed")} subtitleWrap />
        <ListRow icon={icons.refresh} title={t("retry")} accessory="none" onClick={reload} />
      </>
    );
  } else if (list.rows.length === 0) {
    rows = <ListRow icon={icons.activity} title={t.rich("empty", bdi)} />;
  } else {
    rows = list.rows.map((row) => (
      <ListRow
        key={row.id}
        icon={icons.activity}
        title={<time dateTime={row.at}>{relative(row.at)}</time>}
        subtitle={absolute(row.at)}
        onClick={() => open(row)}
      />
    ));
  }

  const date = opened ? absolute(opened.at) : "";
  return (
    <Screen title={t("title")} lead={t.rich("lead", bdi)} back={{ href: SETTINGS_HREF, label: tApp("nav.settings") }} preview grow>
      <ColumnGroups>
        <ListGroup title={t("groups.list")} titleId="versions-list" footer={t("footer")}>
          {rows}
        </ListGroup>
      </ColumnGroups>

      <Sheet
        onDragClose={haptic}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={t("sheet.title", { date })}
        description={t("sheet.description")}
        closeLabel={t("close")}
        besidePreview
        detent="large"
        confirm={{ label: t("restore"), onConfirm: ask, busy, disabled: !canRestore }}
        cancel={{ label: t("close"), onCancel: () => setSheetOpen(false) }}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSheetOpen(false)}>
              {t("close")}
            </Button>
            <Button
              variant="primary"
              loading={busy}
              aria-disabled={canRestore && !busy ? undefined : true}
              aria-describedby={same || busy ? statusId : undefined}
              onClick={ask}
            >
              {t("restore")}
            </Button>
          </>
        }
      >
        <div data-version-sheet className="grid grid-cols-1 gap-4">
          {shown.status === "ready" ? (
            <VersionPreview version={shown.version} label={t("sheet.region", { date })} />
          ) : shown.status === "loading" ? (
            <div aria-busy className="mx-auto grid w-full max-w-preview gap-2">
              <span className="sr-only">{t("loading")}</span>
              <Skeleton className="h-[70svh] rounded-xl" />
            </div>
          ) : (
            <ListGroup>
              <ListRow icon={icons.error} title={shown.status === "failed" ? t("sheet.failed") : t("sheet.unreadable")} subtitleWrap />
              {shown.status === "failed" ? <ListRow icon={icons.refresh} title={t("retry")} accessory="none" onClick={retry} /> : null}
            </ListGroup>
          )}
          <p id={statusId} role="status" className="flex items-start gap-2 text-small text-fg-secondary">
            {busy ? (
              t("busy")
            ) : same ? (
              <>
                <Icon icon={icons.success} size="sm" className="mt-0.5 shrink-0" />
                {t("sheet.same")}
              </>
            ) : null}
          </p>
        </div>
      </Sheet>

      {/* Its confirm closes it at once (an AlertDialog action): the sheet's button then shows the restore on its way. */}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("confirm.title")}
        description={`${t("confirm.body", { date })} ${manual ? t("confirm.manual") : t("confirm.live")}`}
        confirmLabel={t("restore")}
        cancelLabel={t("confirm.cancel")}
        destructive={false}
        initialFocus="cancel"
        onConfirm={() => void restore()}
      />
    </Screen>
  );
}
