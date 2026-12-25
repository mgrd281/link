"use client";

import { addedLanguages } from "@linkyo/blocks/translations";
import {
  assistantIcon,
  cancelContractIcon,
  ConfirmDialog,
  Icon,
  icons,
  languageIcon,
  legalIcon,
  privacyIcon,
  profileIcon,
  themeAutoIcon,
  toast,
  visibilityIcon,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { ThemeSwitch } from "@/components/theme-switch";
import { accountStore } from "@/features/account/store";
import { useOnTeam } from "@/features/admin/live";
import { openExternal } from "@/features/app-mode/bridge";
import { appDownload } from "@/features/app-mode/bridge-files";
import { useAppMode } from "@/features/app-mode/use-app-mode";
import { legalLinksVisible } from "@/features/legal/company";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { paymentsEnabled } from "@/lib/flags";
import { pageAddress } from "@/lib/page-url";
import { browserSupabase } from "@/lib/supabase/browser";

import { useLegalDraft } from "./drafts";
import { pickFiles } from "./images";
import type { ImportedSite } from "./import";
import { importedKit } from "./imported-kit";
import { InstallRow } from "./install/install-row";
import { legalStatus } from "./legal";
import { ListGroup, ListRow, PickerRow, SegmentedRow } from "./list";
import { LANGUAGES_HREF } from "./languages/href";
import { KitDoor } from "./media-kit/kit-door";
import { ProfileSheet } from "./profile-sheet-lazy";
import { usePublishing } from "./publishing/publishing-context";
import { helpLink, INVITE_HREF } from "./routes";
import { Screen } from "./screen";
import { LogOutGroup } from "./settings/log-out-group";
import { PlanRow } from "./settings/plan-screen";
import { visibilityState, VisibilityValue } from "./settings/visibility-screen";
import { ProfileAvatar } from "./shell";
import { useSite, type SiteDoc } from "./site-context";

/** Each language in its own name and voice. */
const LANGUAGES = [
  { value: "de", label: "Deutsch", lang: "de" },
  { value: "en", label: "English", lang: "en" },
  { value: "ar", label: "العربية", lang: "ar" },
] as const satisfies readonly { value: Locale; label: string; lang: string }[];

/**
 * Links and bookmarks to the sections of the old one-page Settings (the Home checklist, emails):
 * a section that became a pane opens it; one that stayed here is scrolled to.
 */
const PANES: Record<string, string> = {
  "#legal": "/app/settings/legal",
  "#address-title": "/app/settings/address",
  "#account-title": "/app/settings/account",
  "#signins-title": "/app/settings/account#signins",
};
const GROUPS: Record<string, string> = { "#dashboard-title": "app", "#data-title": "data" };

function useOldHashes(openProfile: () => void) {
  const router = useRouter();
  useEffect(() => {
    const follow = () => {
      const { hash } = window.location;
      const pane = PANES[hash];
      if (pane) {
        router.replace(pane);
        return;
      }
      const group = GROUPS[hash];
      const profile = hash === "#profile-title";
      if (!group && !profile) return;
      // The address loses the old hash, so a reload or Back does not repeat this.
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      if (profile) openProfile();
      else document.getElementById(group ?? "")?.scrollIntoView({ block: "start" });
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [router, openProfile]);
}

/**
 * Downloads everything the account holds as one JSON file (Settings › Data, and the delete dialog's
 * "export first"), and answers the file's name. A change still waiting for autosave goes in too. In
 * the iPhone app the file goes to the app, which offers to save or share it (a WebView downloads
 * nothing from a link). What cannot be read makes no file: it says so and answers null.
 */
export function useExportData(): () => Promise<string | null> {
  const t = useTranslations("app");
  const { account, flush } = useSite();
  return useCallback(async () => {
    flush();
    const name = `linkyo-${account.username}-export.json`;
    const data = await accountStore.exportData().catch(() => null);
    if (data === null) {
      toast({ title: t("invite.sheet.errors.serverError"), tone: "danger" });
      return null;
    }
    const blob = new Blob([data], { type: "application/json" });
    if (await appDownload(blob, name)) return name;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
    return name;
  }, [account.username, flush, t]);
}

/** Export and import: the page as a file, and a page back from such a file (undoable, the legal notice too). */
function DataGroup() {
  const t = useTranslations("app.settings");
  const tApp = useTranslations("app");
  const { account, site, doc, dispatch, latest } = useSite();
  const manual = usePublishing()?.manual === true;
  const exportData = useExportData();
  const [exporting, setExporting] = useState(false);
  const [legalDraft, setLegalDraft] = useLegalDraft(account.id);
  const [incoming, setIncoming] = useState<ImportedSite | null>(null);
  const chooseImport = async () => {
    const [file] = await pickFiles({ accept: "application/json,.json" });
    if (!file) return;
    // The page's whole rule book (Zod): loaded only by who brings a file.
    const rules = await import("./import").catch(() => null);
    if (!rules) {
      toast({ title: tApp("invite.sheet.errors.serverError"), tone: "danger" });
      return;
    }
    const parsed = rules.parseImport(await file.text());
    if (parsed) setIncoming(parsed);
    else toast({ title: t("importInvalid"), tone: "danger" });
  };
  const applyImport = () => {
    if (!incoming) return;
    const before = doc;
    const imported: SiteDoc = {
      ...doc,
      // The page's own visibility settings stay (the reducer keeps them anyway; the same object lets Undo find it).
      // The file's media kit comes with the page's current switch: an import never publishes one (ADR 0095).
      profile: { ...incoming.page.profile, username: account.username, visibility: doc.profile.visibility, mediaKit: importedKit(incoming.page.profile.mediaKit, doc.profile.mediaKit) },
      blocks: incoming.page.blocks,
      theme: incoming.theme,
    };
    dispatch({ type: "replace", doc: imported, kit: "incoming" });
    const { legal } = incoming;
    const legalBefore = site.legal;
    const draftBefore = legalDraft;
    if (legal) {
      accountStore.updateSite((current) => ({ ...current, legal }));
      // Unsaved edits of the old notice would hide the imported one, and a Save would overwrite it.
      setLegalDraft(null);
    }
    setIncoming(null);
    toast({
      title: t("imported"),
      // With manual publishing on, the imported page waits for "Veröffentlichen" like any change (ADR 0098).
      ...(manual ? { description: tApp("publishing.appliedNote") } : {}),
      tone: "success",
      action: {
        label: t("undo"),
        onAction: () => {
          // Takes back the import only. After a later change (a page language picked meanwhile) a plain
          // undo would take back that change instead, so nothing happens; ⌘Z still steps back through both.
          const now = latest();
          if (now !== imported && now !== before) return;
          // ⌘Z may have taken the page back already; the legal notice is not in that history.
          if (now === imported) dispatch({ type: "undo" });
          if (!legal) return;
          accountStore.updateSite((current) => ({ ...current, legal: legalBefore }));
          if (draftBefore) setLegalDraft(draftBefore);
        },
      },
    });
  };
  return (
    <>
      <ListGroup title={t("groups.data")} titleId="data" footer={t("footers.data")}>
        <ListRow
          icon={icons.download}
          title={t("export")}
          accessory="none"
          busy={exporting}
          onClick={() => {
            setExporting(true);
            void exportData().finally(() => setExporting(false));
          }}
        />
        <ListRow icon={icons.upload} title={t("import")} accessory="none" onClick={() => void chooseImport()} />
      </ListGroup>
      <ConfirmDialog
        open={incoming !== null}
        onOpenChange={(open) => {
          if (!open) setIncoming(null);
        }}
        title={t("importTitle")}
        description={t("importBody", {
          name: incoming?.page.profile.displayName ?? "",
          count: incoming?.page.blocks.length ?? 0,
        })}
        confirmLabel={t("importConfirm")}
        cancelLabel={t("cancel")}
        destructive={false}
        onConfirm={applyImport}
      />
    </>
  );
}

/** The account's newest page-service order, for the Settings row (null while none exists). */
function useNewestOrder(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!paymentsEnabled) return;
    let cancelled = false;
    void browserSupabase()
      .rpc("my_orders")
      .then(({ data }) => {
        const first: unknown = Array.isArray(data) ? data[0] : null;
        const newest = first && typeof first === "object" && "id" in first && typeof first.id === "string" ? first.id : null;
        if (!cancelled) setId(newest);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return id;
}

/**
 * Contracts and legal: the newest order, "Vertrag widerrufen" and "Verträge hier kündigen" where
 * contracts can be made (payments on), and Linkyo's legal pages once they are linked anywhere
 * (`legalLinksVisible`). Withdrawal and cancellation also work signed out (the footer says so).
 *
 * In the iPhone app nothing is sold and nothing leads to a contract (App Store 3.1.1, 3.1.3(f)): no
 * order, withdrawal or cancellation row, and the group is "Rechtliches" (`appMode.settings.legal`),
 * not "Verträge und Rechtliches". The AGB state prices, so the app opens them in Safari; the
 * Impressum and the privacy policy open in the app, without the website's header and footer.
 */
function ContractsGroup() {
  const t = useTranslations("app.settings");
  const tApp = useTranslations("appMode.settings");
  const locale = useLocale();
  const app = useAppMode();
  const newestOrder = useNewestOrder();
  const contracts = paymentsEnabled && !app;
  if (!contracts && !legalLinksVisible) return null;
  return (
    <ListGroup title={app ? tApp("legal") : t("groups.contracts")} titleId="contracts" footer={contracts ? t("footers.contracts") : undefined}>
      {contracts && newestOrder ? <ListRow icon={icons.orders} title={t("rows.orders")} href={`/app/orders/${newestOrder}`} /> : null}
      {contracts ? <ListRow icon={icons.undo} title={t("rows.withdraw")} href="/widerruf" /> : null}
      {contracts ? <ListRow icon={cancelContractIcon} title={t("rows.cancel")} href="/kuendigen" /> : null}
      {legalLinksVisible ? <ListRow icon={legalIcon} title={t("rows.imprint")} href="/impressum" /> : null}
      {legalLinksVisible ? <ListRow icon={privacyIcon} title={t("rows.privacy")} href="/datenschutz" /> : null}
      {legalLinksVisible && app ? (
        <ListRow
          icon={icons.document}
          title={t("rows.terms")}
          accessory={<Icon icon={icons.external} size="sm" className="text-fg-tertiary" />}
          onClick={() => openExternal(`/${locale}/agb`)}
        />
      ) : null}
      {legalLinksVisible && !app ? <ListRow icon={icons.document} title={t("rows.terms")} href="/agb" /> : null}
    </ListGroup>
  );
}

/**
 * Settings, as a grouped list like iOS Settings: every row shows its current value, and what needs
 * typing opens its own pane (address, legal notice, account) or the Profile sheet. Choices that
 * apply at once (page language, appearance, app language) are changed right in their row. The page
 * sits beside it on wide screens, so a new profile or page language shows live.
 *
 * Laptops have the section panel with the panes and the rail with the places beside the list, so a row that only
 * repeats one of them is left out there: the panes' rows come back while the panel is folded, what the rail always
 * shows does not. A row that says what the panel cannot (a legal notice with gaps, a paused page) always stays. The
 * iPhone app has neither panel nor rail and keeps every row at every width.
 */
export function SettingsScreen() {
  const t = useTranslations("app.settings");
  const tApp = useTranslations("app");
  const tInvite = useTranslations("app.invite");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const { account, site, doc, dispatch } = useSite();
  const onTeam = useOnTeam(account.email);
  // The team area stays on the website, and signing out, the app's language and its appearance are the
  // app's own: the iPhone app shows none of them.
  const app = useAppMode();
  const [profileOpen, setProfileOpen] = useState(false);
  const openProfile = useCallback(() => setProfileOpen(true), []);
  useOldHashes(openProfile);

  const legal = legalStatus(site.legal);
  const publishing = usePublishing();
  const paneRow = app ? "" : "lg:hidden lg:nav-folded:list-item";
  const paneGroup = app ? "" : "lg:hidden lg:nav-folded:grid";
  const railRow = app ? "" : "lg:hidden";

  return (
    <Screen title={t("title")} preview grow>
      {/* One grouped list: the group headers already set the groups apart, so they sit closer than the cards of other screens.
          Once the column has the room (a container query, as ColumnGroups), the groups stand in two columns, in the
          phone's reading order: no dead band beside one narrow list at 1920 (leftover 1). */}
      <div className="@container">
      <div className="-mb-4 *:mb-4 *:break-inside-avoid @column-wide:columns-2 @column-wide:gap-6">
        {/* The plan first (D-03): what the account has, AI drafts left, and payments where they exist. */}
        <ListGroup className={paneGroup}>
          <PlanRow icon={icons.billing} />
        </ListGroup>

        <ListGroup title={t("groups.page")} titleId="page" footer={t("footers.pageLanguage")}>
          <ListRow
            leading={<ProfileAvatar size="sm" />}
            title={t("rows.profile")}
            subtitle={doc.profile.displayName}
            subtitleDir="auto"
            onClick={openProfile}
          />
          <ListRow
            icon={icons.link}
            title={t("rows.address")}
            subtitle={pageAddress(account.username)}
            subtitleDir="ltr"
            href="/app/settings/address"
            className={paneRow}
          />
          {/* The page under the creator's own domain (ADR 0125): its pane says what the plan and this server allow. */}
          <ListRow icon={icons.website} title={t("panes.domain")} href="/app/settings/domain" className={paneRow} />
          <ListRow
            icon={legalIcon}
            title={t("rows.legal")}
            value={
              legal === "complete" ? (
                <span className="inline-flex items-center gap-1">
                  <Icon icon={icons.confirm} size="sm" className="text-success-strong" />
                  {t("legalState.complete")}
                </span>
              ) : (
                t(`legalState.${legal}`)
              )
            }
            href="/app/settings/legal"
            className={legal === "complete" ? paneRow : ""}
          />
          <ListRow
            icon={visibilityIcon}
            title={t("rows.visibility")}
            value={<VisibilityValue />}
            href="/app/settings/visibility"
            className={visibilityState(doc.profile.visibility) === "public" ? paneRow : ""}
          />
          {publishing?.available ? (
            <ListRow
              icon={icons.live}
              title={t("panes.publishing")}
              value={tApp(publishing.manual ? "publishing.setting.stateOn" : "publishing.setting.stateOff")}
              href="/app/settings/publishing"
              className={paneRow}
            />
          ) : null}
          {/* Earlier versions of the page, one restored as an edit (ADR 0120). */}
          <ListRow icon={icons.activity} title={t("rows.versions")} href="/app/settings/versions" className={paneRow} />
          {/* AI assistants over MCP: connect, see connections, review their suggestions (ADR 0126). */}
          <ListRow icon={assistantIcon} title={t("rows.assistants")} href="/app/settings/assistants" className={paneRow} />
          {/* The media kit belongs to the page; on phones this row and Home's are its doors (ADR 0095). */}
          <KitDoor place="settings" className={railRow} />
          <PickerRow
            icon={languageIcon}
            label={t("rows.pageLanguage")}
            value={doc.profile.locale}
            options={LANGUAGES}
            onValue={(next) => dispatch({ type: "profile", patch: { locale: next } })}
          />
          {/* The page in more languages (ADR 0124): its own screen. */}
          <ListRow icon={languageIcon} title={t("rows.pageLanguages")} value={t("pageLanguagesValue", { count: addedLanguages(doc.profile).length })} href={LANGUAGES_HREF} />
        </ListGroup>

        <ListGroup className={paneGroup}>
          <ListRow
            icon={profileIcon}
            title={t("rows.account")}
            subtitle={account.email}
            subtitleDir="ltr"
            href="/app/settings/account"
          />
          {onTeam && !app ? <ListRow icon={icons.security} title={tApp("teamArea")} href="/admin" fullLoad className={railRow} /> : null}
          {/* Phones and the iPhone app have no rail: Invite is always reachable from here (its back link says "‹ Settings"). */}
          <ListRow icon={icons.invite} title={tInvite("title")} href={INVITE_HREF} className={railRow} />
        </ListGroup>

        {/* Not in the iPhone app: the app sets its language (and the account's, profiles.locale) and its
            appearance natively, and is the app itself (no install row): a web choice "in this browser"
            would disagree with the app's. The page's language, for its visitors, stays above. */}
        {app ? null : (
          <ListGroup title={t("groups.app")} titleId="app" footer={t("footers.app")}>
            <SegmentedRow icon={themeAutoIcon} label={t("theme")}>
              {/* On the smallest phones the words alone: beside their glyphs "Automatisch" was cut. */}
              <ThemeSwitch
                words
                size="md"
                label={t("theme")}
                className="pointer-coarse:h-control-lg w-full *:flex-1 max-xs:[&_svg]:hidden sm:w-auto sm:*:flex-none"
              />
            </SegmentedRow>
            <PickerRow
              icon={languageIcon}
              label={t("rows.appLanguage")}
              value={locale}
              options={LANGUAGES}
              onValue={(next) => router.replace(pathname, { locale: next })}
            />
            <InstallRow />
          </ListGroup>
        )}

        <DataGroup />

        {/* Help (W-04): the website's help page in the same tab; also inside the iPhone app, where help is one of the pages it opens. */}
        <ListGroup>
          <ListRow icon={icons.help} title={t("rows.help")} subtitle={t("rows.helpSubtitle")} subtitleWrap href={helpLink(locale)} />
        </ListGroup>

        <ContractsGroup />

        {/* Logging out is safe (what is not saved yet is asked about), so it is a plain row, not a red one. Last "Log out" on
          the screen. Not in the iPhone app: it signs out natively (its own Settings row), ending this web view's session
          with the app's own; a web-only sign-out would land on the sign-in page, which the app answers by
          signing the web view straight back in. */}
        {app ? null : (
          <LogOutGroup />
        )}
      </div>
      </div>

      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} ahead />
    </Screen>
  );
}
