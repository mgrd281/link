"use client";

import { hasImage } from "@linkyo/blocks/rules";
import { SEARCH_DESCRIPTION_MAX, SEARCH_TITLE_MAX, type Visibility } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Avatar, Icon, icons } from "@linkyo/ui";
import { ChevronRight, CirclePause, PanelBottom, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import { useAppMode } from "@/features/app-mode/use-app-mode";
import { desktopQrFit, type DesktopQrFit } from "@/features/creator/desktop-qr";
import { refreshPublicPage } from "@/features/creator/refresh";
import { searchTexts } from "@/features/creator/visibility";
import { themeStyle } from "@/features/creator/theme";
import { plainImageSrc } from "@/features/directions/shared/media";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { CREATOR_DOMAIN, pageAddress } from "@/lib/page-url";

import { dashboardOrigin, DesktopQrPreview } from "../desktop-qr-lazy";
import type { DesktopQrMessages } from "../desktop-qr-messages";
import { previewQrValue } from "../desktop-qr-owner";
import { TextArea, TextInput } from "../form";
import { FieldGroup, ListGroup } from "../list";
import { ManualSwitch } from "../publishing/manual-switch";
import { usePublishing } from "../publishing/publishing-context";
import { SETTINGS_HREF } from "../routes";
import { ColumnGroups, Screen } from "../screen";
import { useSite } from "../site-context";

import { usePlan, type PlanState } from "./plan-screen";
import { SwitchListRow } from "./switch-list-row";

/**
 * The settings as they are stored: only what differs from the default (a pause, search engines off,
 * a title or description that is not blank, the QR code on computers switched off), and nothing at all
 * when everything is the default.
 */
export function storedVisibility(value: Visibility): Visibility | undefined {
  const title = value.title?.trim();
  const description = value.description?.trim();
  const kept: Visibility = {
    ...(value.paused ? { paused: true } : {}),
    ...(value.search === false ? { search: false } : {}),
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(value.desktopQr === false ? { desktopQr: false } : {}),
    ...(value.credit === false ? { credit: false } : {}),
  };
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/**
 * The footer's "Mit Linkyo gemacht" switch (ADR 0121): what it shows, whether the account may change it, and the note
 * under it. Pro: the owner's own switch (`stored`, only false is kept). Free: locked and on, because visitors see the
 * credit whatever is stored (the server decides, public_page's `hideCredit`), with the note that hiding it belongs to
 * Pro. While the plan is not known (loading, a read that failed): locked, showing what is stored, and a failed read
 * says so. The demo has no plans: every demo account is Free (`usePlan`).
 */
export function creditSwitch(plan: PlanState, stored: boolean | undefined): { checked: boolean; locked: boolean; note: "free" | "failed" | null } {
  if (plan.status === "ready") return plan.view.plan === "pro" ? { checked: stored !== false, locked: false, note: null } : { checked: true, locked: true, note: "free" };
  return { checked: stored !== false, locked: true, note: plan.status === "failed" ? "failed" : null };
}

/** What the Settings row says about the page: paused, kept out of search engines, or public. */
export function visibilityState(value: Visibility | undefined): "paused" | "hidden" | "public" {
  if (value?.paused) return "paused";
  return value?.search === false ? "hidden" : "public";
}

/**
 * Once a change of the pause or the texts has reached the database, the cached public page and its link
 * card are dropped (/api/account/revalidate), so the next visitor sees the change, not the copy cached
 * up to a minute ago. Demo accounts have no public page (no token: nothing is sent).
 */
function useRefreshWhenSaved(): () => void {
  const { save } = useSite();
  const waiting = useRef(false);
  useEffect(() => {
    if (save !== "saved" || !waiting.current) return;
    waiting.current = false;
    void refreshPublicPage("");
  }, [save]);
  return () => {
    waiting.current = true;
  };
}

/** A line of the "Auf Computern" group's footer (`app.visibility`). */
export type DesktopQrNoteKey = `desktopQrNote.${DesktopQrFit | "demo" | "paused" | "manual"}`;

/**
 * The "Auf Computern" group's footer, its lines in order (ADR 0101), chosen as the page group's note is: a demo
 * account has no public page, so its note stands alone; otherwise the paused note or where the box stands for the
 * page's template, and, while manual publishing is on (ADR 0098), that this switch still applies at once, as the
 * pause and the search engines do (it is a live setting, never an unpublished change).
 */
export function desktopQrNoteKeys({ demo, paused, manual, fit }: { demo: boolean; paused: boolean; manual: boolean; fit: DesktopQrFit }): DesktopQrNoteKey[] {
  if (demo) return ["desktopQrNote.demo"];
  return [paused ? "desktopQrNote.paused" : `desktopQrNote.${fit}`, ...(manual ? (["desktopQrNote.manual"] as const) : [])];
}

/**
 * What the QR preview shows: the box while visitors on a computer get it (`drawn`), else why they do not: the switch
 * is off (`off`), or the page is paused and shows no code at all (`paused`), as the search preview says so then.
 */
export function desktopQrPreviewState({ desktopQr, paused }: { desktopQr: boolean; paused: boolean }): "drawn" | "off" | "paused" {
  if (!desktopQr) return "off";
  return paused ? "paused" : "drawn";
}

/**
 * One preview with its small heading; a picture of what others will show, not a control. Each note is a line under it.
 * Without `children` only the heading and the notes stand (a preview of something switched off).
 */
function PreviewFrame({ title, notes = [], children }: { title: string; notes?: readonly (string | null)[]; children?: ReactNode }) {
  const id = useId();
  return (
    <figure aria-labelledby={id} className="grid min-w-0 gap-2">
      <figcaption id={id} className="px-4 text-small font-semibold text-fg-secondary">
        {title}
      </figcaption>
      {children ? <div className="min-w-0 rounded-lg bg-group p-4 lg:border lg:border-line">{children}</div> : null}
      {notes.map((note) =>
        note ? (
          <p key={note} className="px-4 text-small text-fg-secondary">
            {note}
          </p>
        ) : null,
      )}
    </figure>
  );
}

/**
 * Settings › Sichtbarkeit (D-09): pause the page, keep it out of search engines, and the title and
 * description search results and link cards show, with a live preview of both. Every switch is one
 * undoable change of the page, saved like any other; the texts are written when their field is left.
 *
 * Manual publishing (ADR 0098) has its group after "Deine Seite" (`ManualSwitch`). While it is on, the pause and
 * the search engines still apply at once, and the page's footer says so. The previews keep showing the saved page;
 * with changes still private, the card says its name and photo are those visitors get once they are published.
 *
 * "Auf Computern" (ADR 0101) switches the page's QR code on computers (`visibility.desktopQr`, only `false` stored),
 * a live setting like the pause. Its note says where the box stands for the page's template, and under manual
 * publishing that the switch applies at once (`desktopQrNoteKeys`). While the switch is on and the page is not paused,
 * its preview draws the box in the page's look and language (`qrMessages`, from the route in every language), loaded
 * lazily with the encoder (desktop-qr-lazy.tsx). The preview's code is never marked, so the owner's own scans are not
 * counted.
 *
 * "Fußzeile" (ADR 0121, `CreditGroup`) holds "Mit Linkyo gemacht" (`visibility.credit`, only `false` stored), a live
 * setting too. Everyone sees the switch; only Pro can turn the note off (`creditSwitch`). Free sees it on and locked,
 * with a note and a link to the plan; `public_page()` decides for visitors, so a page whose Pro ended shows the note
 * again. Impressum, Datenschutz and "Melden" are not part of it and always stay.
 */
export function VisibilityScreen({ qrMessages }: { qrMessages: DesktopQrMessages }) {
  const t = useTranslations("app.visibility");
  const tApp = useTranslations("app");
  const dashboardLocale = useLocale() as Locale;
  const { doc, dispatch, account } = useSite();
  const { state: plan } = usePlan(account.id);
  const publishing = usePublishing();
  const manual = publishing?.manual === true;
  const visibility = useMemo(() => doc.profile.visibility ?? {}, [doc.profile.visibility]);
  const refreshSoon = useRefreshWhenSaved();
  const set = (patch: Visibility) => {
    const next = storedVisibility({ ...visibility, ...patch });
    if (JSON.stringify(next) === JSON.stringify(doc.profile.visibility)) return;
    dispatch({ type: "profile", patch: { visibility: next } });
    refreshSoon();
  };

  // The texts as typed: the previews follow every key, the page is changed once the field is left.
  const [title, setTitle] = useState(visibility.title ?? "");
  const [description, setDescription] = useState(visibility.description ?? "");
  // An undo, a redo or a change from another device brings other texts: the fields follow them.
  const [shown, setShown] = useState({ title: visibility.title, description: visibility.description });
  if (shown.title !== visibility.title || shown.description !== visibility.description) {
    setShown({ title: visibility.title, description: visibility.description });
    setTitle(visibility.title ?? "");
    setDescription(visibility.description ?? "");
  }
  // Leaving the screen with a field still focused writes it too.
  const typed = useRef({ title, description });
  const write = useRef(set);
  useEffect(() => {
    typed.current = { title, description };
    write.current = set;
  });
  useEffect(() => () => write.current(typed.current), []);
  const commit = () => set({ title, description });

  const paused = visibility.paused === true;
  const texts = searchTexts({ ...doc.profile, visibility: { ...visibility, title, description } });
  const theme = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: doc.profile.locale === "ar" }), [doc.theme, doc.profile.locale]);
  const avatar = doc.profile.avatar;
  const address = pageAddress(account.username);
  // The QR code on computers: on unless switched off. Its note follows the account, the pause and the template, in
  // that order, never this switch (so it is no live region).
  const desktopQr = visibility.desktopQr !== false;
  const qrFit = desktopQrFit(theme.layout, { photo: hasImage(doc.profile.hero ?? avatar), project: false });
  const qrNote = desktopQrNoteKeys({ demo: accountStore.demo, paused, manual, fit: qrFit })
    .map((key) => t(key))
    .join(" ");
  const qrPreview = desktopQrPreviewState({ desktopQr, paused });
  const qrValue = previewQrValue({ demo: accountStore.demo, origin: dashboardOrigin(), username: account.username, dashboardLocale });
  const count = (value: string, max: number) => (
    <span aria-hidden className="shrink-0 text-caption text-fg-tertiary tabular-nums">
      {Array.from(value).length}/{max}
    </span>
  );

  return (
    <Screen title={t("title")} lead={t("lead")} back={{ href: SETTINGS_HREF, label: tApp("nav.settings") }} preview grow>
      <ColumnGroups>
        <ListGroup
          title={t("groups.page")}
          titleId="visibility-page"
          footer={
            // Read out when the pause changes: the owner hears what visitors now see.
            <span role="status">{paused ? t("pausedNote") : accountStore.demo ? t("demoNote") : manual ? t("liveNoteManual") : t("liveNote")}</span>
          }
        >
          <SwitchListRow icon={CirclePause} label={t("pause")} description={t("pauseHint")} checked={paused} onChecked={(next) => set({ paused: next })} />
          <SwitchListRow
            icon={Search}
            label={t("search")}
            description={paused ? t("searchPaused") : t("searchHint")}
            checked={visibility.search !== false}
            onChecked={(next) => set({ search: next })}
          />
        </ListGroup>

        <ManualSwitch />

        <FieldGroup title={t("groups.texts")} titleId="visibility-texts" footer={t("textsFooter")}>
          <TextInput
            label={t("titleLabel")}
            hint={t("titleHint")}
            value={title}
            onValue={(typed) => setTitle(Array.from(typed).slice(0, SEARCH_TITLE_MAX).join(""))}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") commit();
            }}
            maxLength={SEARCH_TITLE_MAX}
            placeholder={doc.profile.displayName}
            trailing={count(title, SEARCH_TITLE_MAX)}
            enterKeyHint="done"
          />
          <TextArea
            label={t("descriptionLabel")}
            hint={t("descriptionHint")}
            value={description}
            onValue={(typed) => setDescription(Array.from(typed.replace(/\n/g, " ")).slice(0, SEARCH_DESCRIPTION_MAX).join(""))}
            onBlur={commit}
            max={SEARCH_DESCRIPTION_MAX}
            rows={3}
            count
          />
        </FieldGroup>

        <PreviewFrame title={t("previewSearch")} notes={[visibility.search === false || paused ? t("previewSearchOff") : null]}>
          {/* A search result as most engines draw it: where it lives, the title, the description. */}
          <div className="grid min-w-0 gap-1">
            <p className="flex min-w-0 items-center gap-2 text-small text-fg-secondary">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-tinted text-caption font-semibold text-tinted-fg">
                L
              </span>
              <bdi dir="ltr" className="truncate">
                {`${CREATOR_DOMAIN} › ${account.username}`}
              </bdi>
            </p>
            <p data-preview-title className="truncate text-body-lg font-semibold">
              <bdi>{texts.title}</bdi>
            </p>
            <p data-preview-description className="line-clamp-2 text-small text-fg-secondary">
              {texts.description ? <bdi>{texts.description}</bdi> : t("previewNoDescription")}
            </p>
          </div>
        </PreviewFrame>

        <PreviewFrame title={t("previewCard")} notes={[t("previewCardNote"), manual && publishing.unpublished ? t("previewCardManual") : null]}>
          {/* The card a message app shows for the link: our picture (in the page's colours) and its texts. */}
          <div className="overflow-hidden rounded-md border border-line">
            <div lang={doc.profile.locale} dir={doc.profile.locale === "ar" ? "rtl" : "ltr"} style={themeStyle(theme)} className="flex aspect-og items-center gap-4 bg-creator-bg p-4 text-creator-fg">
              <Avatar name={doc.profile.displayName} src={hasImage(avatar) ? plainImageSrc(avatar.src) : undefined} size="lg" className="shrink-0" />
              <span className="grid min-w-0 gap-1">
                <span className="line-clamp-2 font-creator-display text-title break-words">
                  <bdi>{texts.title}</bdi>
                </span>
                {texts.description && !paused ? (
                  <span className="line-clamp-2 text-small text-creator-fg-muted">
                    <bdi>{texts.description}</bdi>
                  </span>
                ) : null}
                <bdi dir="ltr" className="truncate text-caption text-creator-fg-muted">
                  {address}
                </bdi>
              </span>
            </div>
            <div className="grid gap-0.5 border-t border-line bg-surface px-3 py-2">
              <span className="truncate text-small font-semibold">
                <bdi>{texts.title}</bdi>
              </span>
              {texts.description && !paused ? (
                <span className="line-clamp-2 text-caption text-fg-secondary">
                  <bdi>{texts.description}</bdi>
                </span>
              ) : null}
              <bdi dir="ltr" className="text-caption text-fg-tertiary">
                {CREATOR_DOMAIN}
              </bdi>
            </div>
          </div>
        </PreviewFrame>

        <ListGroup title={t("groups.computers")} titleId="visibility-computers" footer={qrNote}>
          <SwitchListRow
            id="visibility-desktop-qr"
            icon={icons.qrCode}
            label={t("desktopQr")}
            description={t("desktopQrHint")}
            checked={desktopQr}
            onChecked={(next) => set({ desktopQr: next })}
          />
        </ListGroup>

        <PreviewFrame title={t("previewDesktopQr")} notes={[qrPreview === "off" ? t("previewDesktopQrOff") : qrPreview === "paused" ? t("previewDesktopQrPaused") : null]}>
          {qrPreview === "drawn" ? (
            // The box on the page's own background, in its colours (every --creator-* class inside resolves, the
            // loading square's too) and its language: the card and the code as visitors on a computer see them.
            <div style={themeStyle(theme)} className="grid place-items-center rounded-md bg-creator-bg p-6">
              <DesktopQrPreview value={qrValue} config={doc.theme} theme={theme} pageLocale={doc.profile.locale} qrMessages={qrMessages} />
            </div>
          ) : null}
        </PreviewFrame>

        <CreditGroup plan={plan} stored={visibility.credit} manual={manual} onChecked={(next) => set({ credit: next })} />
      </ColumnGroups>
    </Screen>
  );
}

/**
 * "Fußzeile" (ADR 0121): the switch for "Mit Linkyo gemacht", with the footer's other links named as always there. On
 * Free the switch is locked and the note says that hiding it belongs to Pro, with a link of its own (bold, a chevron,
 * never inside the sentence) to the plan. In the iPhone app the note names no plan (the "Pro" rule, ADR 0087).
 */
export function CreditGroup({ plan, stored, manual, onChecked }: { plan: PlanState; stored: boolean | undefined; manual: boolean; onChecked: (next: boolean) => void }) {
  const t = useTranslations("app.visibility");
  const tApp = useTranslations("app");
  const tAppMode = useTranslations("appMode");
  const app = useAppMode();
  const credit = creditSwitch(plan, stored);
  const bdi = { bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi> };
  const notes = [
    credit.note === "free" ? (app ? tAppMode("visibility.creditFree") : t.rich("creditNote.free", bdi)) : null,
    credit.note === "failed" ? t("creditNote.failed") : null,
    // A live setting like the QR code: it never waits for "Veröffentlichen" (ADR 0098).
    manual && !credit.locked ? t("desktopQrNote.manual") : null,
  ].filter((note) => note !== null);
  return (
    <ListGroup
      title={t("groups.footer")}
      titleId="visibility-footer"
      footer={
        notes.length > 0 || credit.note === "free" ? (
          <span className="grid justify-items-start gap-1">
            {notes.map((note, index) => (
              <span key={index}>{note}</span>
            ))}
            {credit.note === "free" ? (
              <Link
                href="/app/settings/plan"
                className="inline-flex min-h-touch-target items-center gap-1 rounded-sm font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring"
              >
                {app ? tAppMode("ai.plan") : tApp("settings.plan.open")}
                <Icon icon={ChevronRight} size="sm" className="shrink-0" />
              </Link>
            ) : null}
          </span>
        ) : undefined
      }
    >
      <SwitchListRow
        id="visibility-credit"
        icon={PanelBottom}
        label={t.rich("credit", bdi)}
        description={t("creditHint")}
        checked={credit.checked}
        locked={credit.locked}
        onChecked={onChecked}
      />
    </ListGroup>
  );
}

/**
 * The Settings row's value: "Pausiert" (with the pause's glyph) or "Ohne Suchmaschinen"; nothing while
 * everything is the default (a demo page is not public, so the row never claims it is).
 */
export function VisibilityValue() {
  const t = useTranslations("app.visibility.state");
  const { doc } = useSite();
  const state = visibilityState(doc.profile.visibility);
  if (state === "public") return null;
  return state === "paused" ? (
    <span className="inline-flex items-center gap-1">
      <Icon icon={CirclePause} size="sm" />
      {t("paused")}
    </span>
  ) : (
    t("hidden")
  );
}
