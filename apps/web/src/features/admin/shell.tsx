"use client";

import { tokens } from "@linkyo/tokens";
import { Avatar, Badge, cn, ConfirmDialog, Icon, icons, Kbd, Logo } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { NextIntlClientProvider, useLocale, useMessages, useTimeZone, useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { THEME_CHOICES, useThemeChoice, type ThemeChoice } from "@/components/theme-switch";
import { accountStore } from "@/features/account/store";
import { isPaletteKey, openDialog, shortcutText, useApplePlatform } from "@/features/app/keys";
import { Link, usePathname } from "@/i18n/navigation";
import { bookingsEnabled, paymentsEnabled } from "@/lib/flags";

import { useBookingsHere } from "./bookings/here";
import { othersPageMessages } from "./editor-words";
import { EmailText } from "./email-text";
import { moneyShown } from "./money-shown";
import { TeamPalette } from "./palette";
import { giveUp, storedInTime } from "./prepared/pages";
import { countOf, QueuesProvider, useQueues, waitingContract } from "./queues";
import { useAdmin } from "./session";
import { ROLES, type Permission, type Role } from "./types";

interface NavItem {
  key: "overview" | "customers" | "orders" | "reports" | "bookings" | "subscriptions" | "security" | "analytics" | "creators" | "referrals" | "team" | "activity";
  href: string;
  icon: LucideIcon;
  /** Shown only to roles with this permission. */
  permission?: Permission;
  /** Shown only where the deployment's database has it: the reports' queue (`off` hides it), the team's booking functions. */
  requires?: "reports" | "bookings";
}

/**
 * Two groups: the business (customers and money) and the team's own work (prepared pages). Every
 * glyph is the registry's meaning (A-20): customers a contact card, prepared pages a person with a star
 * (not a second framed person beside the card), the team a group of people, referrals the invite
 * program's gift, as in the dashboard. The templates are a part of the prepared pages: reached from
 * there and from the search, and there "Vorbereitete Seiten" is the current entry.
 */
const GROUPS: { key: "business" | "teamWork"; items: NavItem[] }[] = [
  {
    key: "business",
    items: [
      { key: "overview", href: "/admin", icon: icons.overview },
      { key: "customers", href: "/admin/customers", icon: icons.customers, permission: "customers.view" },
      // Page-service orders exist only where contracts can be made (NEXT_PUBLIC_PAYMENTS).
      ...(paymentsEnabled ? [{ key: "orders" as const, href: "/admin/orders", icon: icons.orders, permission: "orders.view" as const }] : []),
      // Reports from the public form (DSA notice and action): hidden where the database has none.
      { key: "reports", href: "/admin/reports", icon: icons.reports, permission: "reports.manage", requires: "reports" },
      // Bookings to look up and their health (ADR 0110 §15). No badge: nothing there waits for a decision.
      ...(bookingsEnabled ? [{ key: "bookings" as const, href: "/admin/bookings", icon: icons.booking, permission: "bookings.view" as const, requires: "bookings" as const }] : []),
      // Subscriptions are money: not where Linkyo takes none.
      ...(moneyShown ? [{ key: "subscriptions" as const, href: "/admin/subscriptions", icon: icons.billing, permission: "billing.view" as const }] : []),
      { key: "security", href: "/admin/security", icon: icons.security, permission: "security.view" },
      { key: "analytics", href: "/admin/analytics", icon: icons.analytics, permission: "analytics.view" },
    ],
  },
  {
    key: "teamWork",
    items: [
      { key: "creators", href: "/admin/creators", icon: icons.creators },
      // The invite program: verification requests and held invites (ADR 0064).
      { key: "referrals", href: "/admin/referrals", icon: icons.invite, permission: "orders.view" },
      { key: "team", href: "/admin/team", icon: icons.team },
      { key: "activity", href: "/admin/activity", icon: icons.activity },
    ],
  },
];
/** The phone's tab bar keeps the three most used; the rest sit under "More". */
const PHONE_TABS: NavItem["key"][] = ["overview", "customers", "creators"];

/** A tab's word: one line at its usual size; twice as large it breaks inside its column instead of running into the next. */
const TAB_LABEL = "max-w-full text-center wrap-anywhere hyphens-auto";

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
const isActive = (pathname: string, href: string) =>
  href === "/admin" ? pathname === href : within(pathname, href) || (href === "/admin/creators" && within(pathname, "/admin/templates"));

export function RoleBadge({ role, size = "sm" }: { role: Role; size?: "sm" | "md" }) {
  const t = useTranslations("admin.roles");
  return (
    // One line at its usual size; twice as large its word breaks rather than leave the card.
    <Badge size={size} className={cn("h-auto max-w-full whitespace-normal wrap-anywhere", size === "md" ? "min-h-6" : "min-h-5")} tone={role === "owner" ? "primary" : role === "admin" ? "success" : role === "editor" ? "warning" : "neutral"}>
      {t(`${role}.name`)}
    </Badge>
  );
}

/** How many things wait behind a navigation item: open orders, decisions on withdrawals, requests to check. */
interface Waiting {
  /** The number on the badge. */
  count: number;
  /** A withdrawal or cancellation waits (a statutory deadline): the badge is set apart, and says so in words. */
  urgent: boolean;
  /** The words for the number ("3 offene Aufträge"), read as the item's description. */
  label: string;
}

/** The count badges of the navigation (A-17), from the queues the shell reads once. */
function useWaiting(): Partial<Record<NavItem["key"], Waiting>> {
  const t = useTranslations("admin.nav.waiting");
  const queues = useQueues();
  const orders = countOf(queues.orders, (list) => list.length) ?? 0;
  const contracts = countOf(queues.contracts, (list) => list.filter(waitingContract).length) ?? 0;
  const referrals = countOf(queues.referrals, (data) => data.verifications + data.held) ?? 0;
  const waiting: Partial<Record<NavItem["key"], Waiting>> = {};
  if (orders + contracts > 0) {
    waiting.orders = {
      count: orders + contracts,
      urgent: contracts > 0,
      label: contracts > 0 ? t("ordersAndContracts", { orders, contracts }) : t("orders", { count: orders }),
    };
  }
  if (referrals > 0) waiting.referrals = { count: referrals, urgent: false, label: t("referrals", { count: referrals }) };
  const reports = countOf(queues.reports, (data) => data.open) ?? 0;
  const late = countOf(queues.reports, (data) => data.overdue) ?? 0;
  // Past the team's target is set apart, and said in words.
  if (reports > 0) waiting.reports = { count: reports, urgent: late > 0, label: late > 0 ? t("reportsOverdue", { count: reports, overdue: late }) : t("reports", { count: reports }) };
  return waiting;
}

/**
 * The count after a navigation item. The number is for the eye; its words are the link's description
 * (`aria-describedby`), so the item's name stays its visible label (WCAG 2.5.3).
 */
function WaitingBadge({ waiting, id, className }: { waiting: Waiting | undefined; id: string; className?: string }) {
  if (!waiting) return null;
  return (
    <>
      <span
        aria-hidden
        data-waiting={waiting.count}
        className={cn(
          "grid h-5 min-w-5 place-items-center rounded-full px-1 text-caption font-semibold tabular-nums",
          waiting.urgent ? "bg-danger-subtle text-danger-strong" : "bg-selected text-selected-fg",
          className,
        )}
      >
        {waiting.count}
      </span>
      <span id={id} hidden>
        {waiting.label}
      </span>
    </>
  );
}

const MENU = "layer-popover grid min-w-menu gap-0.5 rounded-md border border-line-strong bg-surface-elevated p-1 text-fg motion-safe:animate-pop-in";
/** On a low screen every entry can be reached: the menu scrolls inside the room it has. A long name makes it no wider than the screen. */
const MENU_ROOM = "max-h-(--radix-dropdown-menu-content-available-height) max-w-(--radix-dropdown-menu-content-available-width) overflow-y-auto overscroll-contain";
const MENU_LABEL = "flex items-center gap-2 px-3 py-1 text-caption font-semibold text-fg-secondary";
const MENU_ITEM = "flex h-control-md pointer-coarse:h-touch-target cursor-default items-center gap-3 rounded-sm px-3 text-small outline-none data-highlighted:bg-hover";

/** One of several in the account menu: the chosen one carries a check and a semibold label, never colour alone. */
function MenuChoice({ value, stay, children }: { value: string; /** Leave the menu open, so the change is seen. */ stay?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu.RadioItem value={value} onSelect={stay ? (event) => event.preventDefault() : undefined} className={cn(MENU_ITEM, "data-[state=checked]:font-semibold")}>
      <span className="grid size-icon-sm shrink-0 place-items-center">
        <DropdownMenu.ItemIndicator>
          <Icon icon={icons.confirm} size="sm" strong />
        </DropdownMenu.ItemIndicator>
      </span>
      {children}
    </DropdownMenu.RadioItem>
  );
}

/** Light, dark or Automatic, as items of the menu: arrow keys reach nothing else in one (so no `ThemeSwitch` here). */
function ThemeItems() {
  const t = useTranslations("common.theme");
  const [choice, choose] = useThemeChoice();
  return (
    <>
      <DropdownMenu.Label className={MENU_LABEL}>{t("label")}</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={choice} onValueChange={(value) => choose(value as ThemeChoice)}>
        {THEME_CHOICES.map(({ value, icon }) => (
          <MenuChoice key={value} value={value} stay>
            <span className="min-w-0 flex-1">{t(value)}</span>
            <Icon icon={icon} size="sm" className="text-fg-secondary" />
          </MenuChoice>
        ))}
      </DropdownMenu.RadioGroup>
    </>
  );
}

/**
 * "View as" for owners, inside the account menu (A-11: not on top of the overview): every screen with
 * another role's permissions, to check what a teammate sees.
 */
function ViewAsItems() {
  const t = useTranslations("admin.shell");
  const tRoles = useTranslations("admin.roles");
  const { me, viewAs, setViewAs } = useAdmin();
  if (me.role !== "owner") return null;
  return (
    <>
      <DropdownMenu.Separator className="my-1 border-t border-line" />
      <DropdownMenu.Label className={MENU_LABEL}>
        <Icon icon={icons.preview} size="sm" />
        {t("viewAs")}
      </DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={viewAs ?? "owner"} onValueChange={(value) => setViewAs(value === "owner" ? null : (value as Role))}>
        {ROLES.map((role) => (
          <MenuChoice key={role} value={role}>
            {tRoles(`${role}.name`)}
          </MenuChoice>
        ))}
      </DropdownMenu.RadioGroup>
    </>
  );
}

/** Everything about the person at the desk: who it is and as what, the way to the dashboard, the appearance, the way out. */
function AccountMenu({ trigger }: { trigger: ReactNode }) {
  const t = useTranslations("admin.shell");
  const { me, role } = useAdmin();
  const [asking, setAsking] = useState(false);
  /** What was typed on a prepared page goes with the session: it is stored first, and what cannot be is asked about. */
  const signOut = async () => {
    if (await storedInTime()) accountStore.logOut();
    else setAsking(true);
  };
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={tokens.spacing["2"]}
            collisionPadding={tokens.spacing["2"]}
            className={cn(MENU, MENU_ROOM)}
          >
            <DropdownMenu.Label className="grid grid-cols-1 gap-0.5 px-3 py-2">
              <span className="text-small font-semibold wrap-anywhere">
                <bdi>{me.name}</bdi>
              </span>
              <span dir="ltr" className="text-caption wrap-anywhere text-start text-fg-secondary rtl:text-end">
                <EmailText>{me.email}</EmailText>
              </span>
              <span className="pt-1">
                <RoleBadge role={role} />
              </span>
            </DropdownMenu.Label>
            <DropdownMenu.Separator className="my-1 border-t border-line" />
            <DropdownMenu.Item asChild className={MENU_ITEM}>
              <Link href="/app">
                <Icon icon={icons.switchArea} size="sm" />
                {t("toApp")}
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 border-t border-line" />
            <ThemeItems />
            <ViewAsItems />
            <DropdownMenu.Separator className="my-1 border-t border-line" />
            <DropdownMenu.Item className={MENU_ITEM} onSelect={() => void signOut()}>
              <Icon icon={icons.signOut} size="sm" />
              {t("logout")}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("unsavedTitle")}
        description={t("unsavedBody")}
        confirmLabel={t("unsavedConfirm")}
        cancelLabel={t("unsavedCancel")}
        onConfirm={() => {
          giveUp();
          accountStore.logOut();
        }}
      />
    </>
  );
}

/** While an owner previews another role, a calm strip says so and offers the way back. */
function ViewAsBanner() {
  const t = useTranslations("admin.shell");
  const tRoles = useTranslations("admin.roles");
  const { viewAs, setViewAs } = useAdmin();
  if (!viewAs) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-line bg-warning-subtle px-4 py-2 text-small text-warning-strong">
      <span className="inline-flex items-center gap-2">
        <Icon icon={icons.preview} size="sm" />
        {t("viewingAs", { role: tRoles(`${viewAs}.name`) })}
      </span>
      <button type="button" onClick={() => setViewAs(null)} className="min-h-touch-target rounded-xs font-semibold transition-opacity duration-micro hover:opacity-secondary focus-visible:focus-ring">
        {t("viewAsEnd")}
      </button>
    </div>
  );
}

/**
 * The team area frame, deliberately close to the creator dashboard (same places, same gestures) but
 * marked "Team" so nobody confuses the two. Phones get the same bottom tab bar.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <OthersPageWords>
      <QueuesProvider>
        <Frame>{children}</Frame>
      </QueuesProvider>
    </OthersPageWords>
  );
}

/**
 * Every editor in the team area shows someone else's page (a prepared page, a proposal): its empty
 * state reads about this page, not to its owner (`editor-words.ts`). All other words, the locale and
 * the time zone stay the page's own.
 */
function OthersPageWords({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const timeZone = useTimeZone();
  const messages = useMessages();
  const words = useMemo(() => othersPageMessages(messages), [messages]);
  return (
    <NextIntlClientProvider locale={locale} messages={words} {...(timeZone ? { timeZone } : {})}>
      {children}
    </NextIntlClientProvider>
  );
}

/** An open menu or select list holds the keyboard, as a dialog does. */
const openList = () => document.querySelector("[role=menu][data-state=open], [role=listbox][data-state=open]") !== null;

/**
 * ⌘K / Ctrl+K opens the search over the console's sections, from a field too, and closes it again. Over an open dialog,
 * menu or list it does nothing.
 */
function usePaletteKey(palette: boolean, setPalette: (open: boolean) => void) {
  const open = useRef(palette);
  useEffect(() => {
    open.current = palette;
  }, [palette]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !isPaletteKey(event)) return;
      if (!open.current && (openDialog() || openList())) return;
      event.preventDefault();
      setPalette(!open.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPalette]);
}

function Frame({ children }: { children: ReactNode }) {
  const t = useTranslations("admin.shell");
  const tNav = useTranslations("admin.nav");
  const tPalette = useTranslations("app.palette");
  const pathname = usePathname();
  const { me, role, can } = useAdmin();
  const waiting = useWaiting();
  const queues = useQueues();
  const ids = useId();
  const here = { reports: queues.reports.status !== "off", bookings: useBookingsHere() };
  const shown = (item: NavItem) => (!item.permission || can(item.permission)) && (!item.requires || here[item.requires]);
  const groups = GROUPS.map((group) => ({ ...group, items: group.items.filter(shown) })).filter((group) => group.items.length > 0);
  const all = groups.flatMap((group) => group.items);
  const tabs = all.filter((item) => PHONE_TABS.includes(item.key));
  const more = all.filter((item) => !PHONE_TABS.includes(item.key));
  const moreActive = more.some((item) => isActive(pathname, item.href));
  const moreWaiting = more.reduce((sum, item) => sum + (waiting[item.key]?.count ?? 0), 0);
  const moreUrgent = more.some((item) => waiting[item.key]?.urgent);
  const describe = (key: NavItem["key"], place: string) => (waiting[key] ? `${ids}-${place}-${key}` : undefined);
  const apple = useApplePlatform();
  const [palette, setPalette] = useState(false);
  usePaletteKey(palette, setPalette);

  return (
    <div className="flex min-h-dvh bg-canvas text-fg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:layer-toast focus:rounded-sm focus:bg-surface-elevated focus:px-3 focus:py-2 focus:focus-ring"
      >
        {t("skip")}
      </a>

      <aside className="sticky top-0 hidden h-dvh w-sidebar shrink-0 flex-col gap-6 overflow-y-auto border-e border-line bg-canvas-muted p-4 lg:flex">
        <Link href="/admin" className="flex items-center gap-2 justify-self-start rounded-xs px-1 pt-1 focus-visible:focus-ring">
          <Logo className="h-6" title="Linkyo" />
          <Badge size="sm" tone="primary">
            {t("team")}
          </Badge>
        </Link>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setPalette(true)}
          className="flex h-control-md shrink-0 items-center gap-3 rounded-sm border border-line-strong bg-surface px-3 text-small text-fg-secondary transition-colors duration-micro hover:bg-hover hover:text-fg focus-visible:focus-ring"
        >
          <Icon icon={icons.search} size="sm" />
          <span className="min-w-0 flex-1 truncate text-start">{tPalette("open")}</span>
          <Kbd>{shortcutText("palette", apple)}</Kbd>
        </button>
        <nav aria-label={tNav("label")} className="grid grid-cols-1 gap-4">
          {groups.map((group) => (
            <div key={group.key} className="grid grid-cols-1 gap-0.5">
              <p className="px-3 pb-1 text-caption font-semibold tracking-wide text-fg-tertiary uppercase">{tNav(`groups.${group.key}`)}</p>
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    aria-describedby={describe(item.key, "side")}
                    // Chosen: the fill, a strong stroke and a semibold label (S-05), as in the dashboard.
                    className="flex h-control-md items-center gap-3 rounded-sm px-3 text-small font-medium text-fg-secondary transition-colors duration-micro hover:bg-hover hover:text-fg focus-visible:focus-ring aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                  >
                    <Icon icon={item.icon} size="sm" strong={active} />
                    <span className="min-w-0 flex-1 truncate">{tNav(item.key)}</span>
                    <WaitingBadge waiting={waiting[item.key]} id={`${ids}-side-${item.key}`} />
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="mt-auto grid grid-cols-1">
          <AccountMenu
            trigger={
              <button type="button" className="flex min-w-0 items-center gap-3 rounded-md border border-line bg-surface p-2 text-start hover:bg-surface-elevated focus-visible:focus-ring">
                <Avatar name={me.name} size="sm" />
                <span className="grid min-w-0 flex-1 justify-items-start gap-1">
                  <span className="sr-only">{t("account")}: </span>
                  {/* The box takes the name's own direction: a Latin name loses its end in Arabic too, not its beginning. */}
                  <bdi className="max-w-full truncate text-small font-medium">{me.name}</bdi>
                  <RoleBadge role={role} />
                </span>
              </button>
            }
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="layer-sticky sticky top-0 flex h-16 items-center gap-1 border-b border-line bg-canvas ps-4 pe-2 lg:hidden">
          {/* With letters at twice their size there is less room: the chip goes first (its line below is not in view), then
              the logo gets smaller, before either lies under the buttons. */}
          <Link href="/admin" className="flex h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2 overflow-hidden rounded-sm focus-visible:focus-ring">
            <Logo className="h-6 max-w-full" title="Linkyo" />
            <Badge size="sm" tone="primary">
              {t("team")}
            </Badge>
          </Link>
          {/* Phones have no ⌘K: the search opens from here. */}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setPalette(true)}
            className="grid size-touch-target place-items-center rounded-md transition-colors duration-micro hover:bg-hover active:bg-pressed focus-visible:focus-ring"
          >
            <Icon icon={icons.search} size="md" />
            <span className="sr-only">{tPalette("open")}</span>
          </button>
          <AccountMenu
            trigger={
              // The name comes from hidden text, not aria-label: the avatar's initials are visible
              // content an aria-label would not contain (WCAG 2.5.3).
              <button type="button" className="grid size-touch-target place-items-center rounded-md hover:bg-hover focus-visible:focus-ring">
                <Avatar name={me.name} size="sm" />
                <span className="sr-only">{t("accountMenu")}</span>
              </button>
            }
          />
        </header>
        <ViewAsBanner />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-20 outline-none lg:pb-0">
          {children}
        </main>
      </div>

      {/* data-team-tabbar: a focused control scrolls clear of this bar and of the header (styles/dashboard.css). */}
      <nav data-team-tabbar aria-label={tNav("label")} className="layer-sticky fixed inset-x-0 bottom-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {/* As many equal columns as there are tabs: an editor has three. */}
        <ul className="mx-auto grid min-h-16 max-w-prose auto-cols-fr grid-flow-col">
          {tabs.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.key} className="grid min-w-0 grid-cols-1">
                {/* As in the dashboard's tab bar (S-05): no pill; the chosen tab is tinted, its icon strong and its label semibold. */}
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className="grid min-w-0 grid-cols-1 content-center justify-items-center gap-1 text-caption font-medium text-fg-secondary transition-colors duration-micro focus-visible:focus-ring aria-[current=page]:font-semibold aria-[current=page]:text-link"
                >
                  <span className="grid h-control-sm w-12 max-w-full place-items-center">
                    <Icon icon={item.icon} size="lg" strong={active} />
                  </span>
                  {item.key === "creators" ? (
                    // A tab is 80 px wide on a small phone: its word is short, its name the section's own and holds that word.
                    <>
                      <span aria-hidden className={TAB_LABEL}>
                        {tNav("creatorsShort")}
                      </span>
                      <span className="sr-only">{tNav("creators")}</span>
                    </>
                  ) : (
                    <span className={TAB_LABEL}>{tNav(item.key)}</span>
                  )}
                </Link>
              </li>
            );
          })}
          <li className="grid min-w-0 grid-cols-1">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-current={moreActive ? "page" : undefined}
                  aria-describedby={moreWaiting > 0 ? `${ids}-more` : undefined}
                  className="grid min-w-0 grid-cols-1 content-center justify-items-center gap-1 text-caption font-medium text-fg-secondary transition-colors duration-micro focus-visible:focus-ring aria-[current=page]:font-semibold aria-[current=page]:text-link"
                >
                  <span className="relative grid h-control-sm w-12 max-w-full place-items-center">
                    <Icon icon={icons.more} size="lg" strong={moreActive} />
                    {moreWaiting > 0 ? (
                      <WaitingBadge
                        waiting={{ count: moreWaiting, urgent: moreUrgent, label: tNav("waiting.more", { count: moreWaiting }) }}
                        id={`${ids}-more`}
                        className="absolute -top-1 end-0"
                      />
                    ) : null}
                  </span>
                  <span className={TAB_LABEL}>{tNav("more")}</span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  side="top"
                  align="end"
                  sideOffset={tokens.spacing["2"]}
                  collisionPadding={tokens.spacing["2"]}
                  className={cn(MENU, MENU_ROOM)}
                >
                  {more.map((item) => {
                    const active = isActive(pathname, item.href);
                    return (
                      <DropdownMenu.Item
                        key={item.key}
                        asChild
                        className="flex h-control-lg cursor-default items-center gap-3 rounded-sm px-3 text-body outline-none data-highlighted:bg-hover aria-[current=page]:bg-selected aria-[current=page]:font-semibold"
                      >
                        <Link href={item.href} aria-current={active ? "page" : undefined} aria-describedby={describe(item.key, "more")}>
                          <Icon icon={item.icon} size="md" strong={active} />
                          <span className="min-w-0 flex-1">{tNav(item.key)}</span>
                          <WaitingBadge waiting={waiting[item.key]} id={`${ids}-more-${item.key}`} />
                        </Link>
                      </DropdownMenu.Item>
                    );
                  })}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </li>
        </ul>
      </nav>
      <TeamPalette open={palette} onOpenChange={setPalette} sections={all.map(({ key, href, icon }) => ({ key, href, icon, label: tNav(key) }))} />
    </div>
  );
}
