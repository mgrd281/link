import { articleListed, HELP_ARTICLES, helpHref, type HelpSlug, type HelpSwitches } from "@/features/help/articles";
import { manualPublishingEnabled } from "@/lib/flags";

/*
 * The dashboard's places, in one table: the name each screen shows in the bars, the tab it belongs
 * to, where "back" leads and the rail place (section) it lives under. Settings is pushed over the
 * tab it was opened from (its "origin"), and its panes and Invite are pushed over Settings, as
 * in iOS. "Arbeiten" (/app/work) is a second view of the Page tab, beside the content list.
 */

export type TabKey = "home" | "page" | "design" | "analytics";

export const TABS: readonly TabKey[] = ["home", "page", "design", "analytics"];

export const TAB_HREF: Record<TabKey, string> = {
  home: "/app",
  page: "/app/editor",
  design: "/app/design",
  analytics: "/app/analytics",
};

export const SETTINGS_HREF = "/app/settings";

/** "Arbeiten": the page's projects as covers, a second view of the Page tab (beside "Inhalte"). */
export const WORK_HREF = "/app/work";

/** The invite program's screen. Code, data and URLs say "referral"; only the copy says "invite". */
export const INVITE_HREF = "/app/invite";

/** The media kit's editor (ADR 0095): a place of its own in the rail, a pushed screen on phones. */
export const MEDIA_KIT_HREF = "/app/media-kit";

/** A place in the wide-screen rail: the four tabs, the media kit, Invite and Settings. */
export type SectionKey = TabKey | "mediaKit" | "invite" | "settings";

export const SECTION_HREF: Record<SectionKey, string> = { ...TAB_HREF, mediaKit: MEDIA_KIT_HREF, invite: INVITE_HREF, settings: SETTINGS_HREF };

/** A message key under `app`. */
export type RouteTitle =
  | "nav.home"
  | "nav.page"
  | "nav.design"
  | "nav.analytics"
  | "nav.work"
  | "nav.mediaKit"
  | "nav.fans"
  | "nav.languages"
  | "nav.settings"
  | "settings.panes.account"
  | "settings.panes.address"
  | "settings.panes.legal"
  | "settings.panes.plan"
  | "settings.panes.visibility"
  | "settings.panes.versions"
  | "settings.panes.domain"
  | "settings.panes.assistants"
  | "invite.title";

export interface RouteInfo {
  title: RouteTitle;
  /** The tab this screen is; null for pushed screens. */
  tab: TabKey | null;
  /** Where back leads: the tab Settings was opened from, Settings itself, or nowhere (a tab). */
  parent: "origin" | typeof SETTINGS_HREF | null;
  /** The rail place this screen belongs to; the section panel lists its parts. */
  section: SectionKey;
}

const ROUTES: Record<string, RouteInfo> = {
  "/app": { title: "nav.home", tab: "home", parent: null, section: "home" },
  "/app/editor": { title: "nav.page", tab: "page", parent: null, section: "page" },
  // A view of the Page tab, not a pushed screen: the tab bar and the rail keep Page marked, no back link.
  "/app/work": { title: "nav.work", tab: "page", parent: null, section: "page" },
  "/app/design": { title: "nav.design", tab: "design", parent: null, section: "design" },
  "/app/analytics": { title: "nav.analytics", tab: "analytics", parent: null, section: "analytics" },
  "/app/settings": { title: "nav.settings", tab: null, parent: "origin", section: "settings" },
  "/app/settings/account": { title: "settings.panes.account", tab: null, parent: SETTINGS_HREF, section: "settings" },
  "/app/settings/address": { title: "settings.panes.address", tab: null, parent: SETTINGS_HREF, section: "settings" },
  "/app/settings/legal": { title: "settings.panes.legal", tab: null, parent: SETTINGS_HREF, section: "settings" },
  // The plan and billing pane (Stage 3, WP3.5 builds its screen).
  "/app/settings/plan": { title: "settings.panes.plan", tab: null, parent: SETTINGS_HREF, section: "settings" },
  // Pause, search engines, search title and description (Stage 4, WP4.5, D-09).
  "/app/settings/visibility": { title: "settings.panes.visibility", tab: null, parent: SETTINGS_HREF, section: "settings" },
  // Earlier versions of the page, one restored into the working copy (ADR 0120).
  "/app/settings/versions": { title: "settings.panes.versions", tab: null, parent: SETTINGS_HREF, section: "settings" },
  "/app/settings/domain": { title: "settings.panes.domain", tab: null, parent: SETTINGS_HREF, section: "settings" },
  // AI assistants over MCP: connecting, connections, waiting suggestions (ADR 0126).
  "/app/settings/assistants": { title: "settings.panes.assistants", tab: null, parent: SETTINGS_HREF, section: "settings" },
  // Phones reach Invite from a Settings row (always there), so back leads to Settings, like the
  // legal notice opened from Home. Wide screens reach it from the rail and show no back link.
  "/app/invite": { title: "invite.title", tab: null, parent: SETTINGS_HREF, section: "invite" },
  // Pushed over the tab it was opened from (Home's row, Settings › Your page, ⌘K), as Settings is: back
  // leads to that tab even when it came from Settings (ADR 0095, accepted). Wide screens: its own rail place.
  "/app/media-kit": { title: "nav.mediaKit", tab: null, parent: "origin", section: "mediaKit" },
  // The fan list (ADR 0122), pushed over the tab it was opened from (Stats, the sign-up block's form, ⌘K). Its addresses
  // come from the page's sign-up blocks: the rail keeps Page marked.
  "/app/fans": { title: "nav.fans", tab: null, parent: "origin", section: "page" },
  // The page's languages (ADR 0124), pushed over the tab it was opened from (Settings › Your page, ⌘K).
  "/app/languages": { title: "nav.languages", tab: null, parent: "origin", section: "page" },
};

/** Session storage: the last dashboard path ("Fertig" on the own page returns there). */
export const LAST_APP_PATH_KEY = "linkyo.lastAppPath";

/** Session storage: the tab Settings was opened from. */
export const ORIGIN_TAB_KEY = "linkyo.originTab";

/** A path "Fertig" may lead back to: inside the dashboard, not the own page itself. */
export const isReturnPath = (path: string | null): path is string =>
  !!path && (path === "/app" || path.startsWith("/app/")) && path !== "/app/preview" && !path.startsWith("/app/preview/");

/** Settings and everything under it. */
export const isSettingsPath = (pathname: string): boolean => pathname === SETTINGS_HREF || pathname.startsWith(`${SETTINGS_HREF}/`);

/** What the shell shows for a path (without the locale prefix). Unknown paths count as Start. */
export function routeInfo(pathname: string): RouteInfo {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const known = ROUTES[path];
  if (known) return known;
  if (isSettingsPath(path)) return { title: "nav.settings", tab: null, parent: SETTINGS_HREF, section: "settings" };
  return { title: "nav.home", tab: "home", parent: null, section: "home" };
}

/**
 * The tab the phone's tab bar marks: the tab being opened (tapped, its screen still loading), else
 * the screen's own tab. A pushed screen (Settings, its panes, Invite) belongs to no tab, so the bar
 * marks none: it does not claim that Settings is "Stats" because Settings was opened from there.
 * Back still leads to that tab (`RouteInfo.parent`).
 */
export function markedTab(pathname: string, pendingTab?: TabKey | null): TabKey | null {
  return pendingTab ?? routeInfo(pathname).tab;
}

/**
 * The places whose parts the section panel lists on wide screens (ADR 0063, narrowed by the
 * "dashboard on laptops" decision): only places with four or more parts, or with parts that are
 * pages of their own (Settings). Home, Page (with Arbeiten) and Design have two or three parts and
 * use the width for their content instead; Design keeps its own tabs in its card. Stats lists its
 * parts only while there are numbers to show (`counted`). The media kit has more parts than any of them.
 */
export function hasSectionPanel(section: SectionKey, counted: boolean): boolean {
  if (section === "analytics") return counted;
  return section === "mediaKit" || section === "invite" || section === "settings";
}

/**
 * The screens that take the content width from the laptop width on (`Screen`'s `grow`): a list, a
 * grid or groups that have the room for it, so they start at Home's edge and no dead gutters are
 * left at 1920. The loading frame (`AppSplash`) draws the same column for them, so nothing moves
 * when the screen arrives. Settings and its form panes (Page address, Legal notice, Visibility) grow too,
 * and stand in two columns (`ColumnGroups`) once there is the room: the form, and beside it what
 * belongs to it (its help article, the previews), so no field gets wider than a form should be.
 */
const GROWN_PATHS: ReadonlySet<string> = new Set([
  "/app/editor",
  "/app/work",
  "/app/design",
  "/app/settings",
  "/app/settings/plan",
  "/app/settings/account",
  "/app/settings/address",
  "/app/settings/legal",
  "/app/settings/visibility",
  "/app/settings/versions",
  "/app/settings/domain",
  "/app/settings/assistants",
  "/app/media-kit",
  "/app/languages",
]);

export const isGrownPath = (pathname: string): boolean => GROWN_PATHS.has(pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);

/** The Design screen's tabs, in order. The selected one lives in the URL (`?tab=`). */
export const DESIGN_TABS = ["color", "fonts", "buttons"] as const;
export type DesignTab = (typeof DESIGN_TABS)[number];

/** The tab a `?tab=` value names; no value or an unknown one is the first tab, Color. */
export const designTabFrom = (value: string | null): DesignTab => DESIGN_TABS.find((tab) => tab === value) ?? "color";

/**
 * The ids the section panel jumps to. Each target takes focus (`tabIndex={-1}`), and only these are
 * honoured as a `#hash` when a screen loads.
 */
export const NAV_ANCHORS = {
  homeNext: "home-next",
  homeLink: "home-link",
  homeTodo: "home-todo",
  homeWeek: "stats-title",
  pageProfile: "page-profile",
  pageContent: "blocks-title",
  designTemplate: "design-template",
  designCustomize: "design-customize",
  statsViews: "views-chart-title",
  statsLinks: "top-links-title",
  statsSources: "sources-title",
  statsCountries: "countries-title",
  statsDevices: "devices-title",
  inviteLink: "invite-link",
  inviteRewards: "invite-rewards",
  invitePeople: "invite-people",
  inviteRules: "invite-rules",
  // The media kit's editor (ADR 0095). `kit-*`: never the kit renderer's own `mk-*` / `mkp-*` ids.
  kitStatus: "kit-status",
  kitIntro: "kit-intro",
  kitReach: "kit-reach",
  kitAudience: "kit-audience",
  kitCollabs: "kit-collabs",
  kitWork: "kit-work",
  kitOffer: "kit-offer",
  kitContact: "kit-contact",
} as const;

/** The Settings panes in the order the section panel and the palette list them. */
export const SETTINGS_PANES = ["plan", "account", "address", "legal", "visibility", "versions", "domain", "assistants"] as const;
export type SettingsPane = (typeof SETTINGS_PANES)[number];

/** The help article that belongs to a screen (the rail's "?" and the screen's own help link); none: the help page's start. */
const HELP_FOR: Readonly<Record<string, HelpSlug>> = {
  "/app": "teilen",
  "/app/editor": "bloecke",
  "/app/work": "projekte",
  "/app/design": "design",
  "/app/analytics": "statistik",
  "/app/settings/address": "seitenadresse",
  "/app/settings/legal": "impressum",
  "/app/settings/account": "konto-loeschen",
};

/**
 * The switches the dashboard's help links follow (`HelpArticle.requires`), as the browser can read them:
 * build flags, never a server variable. An article whose switch is missing here is never linked from
 * the dashboard; a feature whose article follows a switch adds that switch here.
 */
export const HELP_SWITCHES: HelpSwitches = {
  // Manual publishing (ADR 0098): a build flag, so the browser knows it.
  publishing: manualPublishingEnabled,
};

export function helpFor(pathname: string, switches: HelpSwitches = HELP_SWITCHES): HelpSlug | undefined {
  const slug = HELP_FOR[pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname];
  const article = HELP_ARTICLES.find((entry) => entry.slug === slug);
  return article && articleListed(article, switches) ? article.slug : undefined;
}

/**
 * A help article (`helpHref`, `/de/hilfe#statistik`) as the dashboard's own links take it: without the
 * language, which `Link` from i18n/navigation puts in front. Help opens in the same tab (W-04).
 */
export const helpLink = (locale: string, slug?: HelpSlug): string => helpHref(locale, slug).slice(locale.length + 1);
