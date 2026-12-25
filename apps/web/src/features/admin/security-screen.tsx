"use client";

import {
  Badge,
  Button,
  Card,
  cn,
  ConfirmDialog,
  DataList,
  Icon,
  icons,
  keyIcon,
  KpiTile,
  riskIcon,
  TextField,
  toast,
  unprotectIcon,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Screen } from "@/features/app/plain-screen";
import { Link } from "@/i18n/navigation";

import { useConsoleActions } from "./actions";
import { bdi, isolate, isolateLtr, ltr } from "./bidi";
import { useBlockEnds } from "./block-ends";
import { CustomersGate, KpiSkeleton } from "./customers/gate";
import type { LogPane, SignInRow } from "./customers/pages";
import { useBlockedIps, useSignInsPage } from "./customers/queries";
import { BlockButton, DemoNote, DeviceGlyph, DeviceLabel, RiskBadges } from "./customers/ui";
import { FilterSegments } from "./filter-segments";
import { tileGrid } from "./fits";
import { count, country, dateTime, PAGE_SIZE, timeAgo } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { isIpAddress } from "./ip";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { focusIfLost, Pager, useGivenPages } from "./pager";
import { useAdmin } from "./session";
import { oneOf, pageNumber, useUrlState } from "./url-state";

const PANES = ["all", "failed", "risky", "blocked"] as const;
/** `/admin/security?filter=risky&page=2`. */
const FIELDS = { filter: oneOf(PANES, "all"), page: pageNumber };
/** The heading of the list below the figures. */
const LOG_ID = "log-title";
const TILES = tileGrid(4);

/**
 * The log's columns on laptops (from xl): customer, result, when, address, place, device, notes, the
 * action. The header and every row share them (a subgrid), so each column is as wide as its widest
 * value: the result, the time, the address, the notes and the action take what they need and are
 * never cut; the customer, the place and the device get the rest and take a second line where that is not enough (a row is
 * as high as two lines anyway): the first two at least `spacing-16` each, the device at least its longest word beside its
 * glyph, so at 1440 "Android · Samsung Internet" stays at two lines. Below xl a sign-in is the phone's two lines: eight
 * columns do not fit a tablet or a small laptop.
 */
const COLUMNS = "xl:grid-cols-[minmax(var(--spacing-16),auto)_auto_auto_auto_minmax(var(--spacing-16),auto)_minmax(min-content,auto)_auto_auto]";

/** "Leipzig" in German and English; in Arabic the Latin city name sits in its own isolate (A-23). */
export function Place({ code, city, unknown }: { code: string; city?: string | undefined; unknown: string }) {
  const locale = useLocale();
  return (
    <>
      {country(code, locale, unknown)}
      {city ? (
        <>
          {"\u00a0· "}
          <bdi>{city}</bdi>
        </>
      ) : null}
    </>
  );
}

/**
 * The place on a sign-in row: the country, then the city in its own isolate, right after the dot on the row's side, also
 * a Latin city in an Arabic row. Both whole: what has no room beside the other goes below it. The dot belongs to the
 * country: it ends that line and never begins the city's.
 */
function PlaceLine({ code, city, unknown }: { code: string; city?: string | undefined; unknown: string }) {
  const locale = useLocale();
  return (
    <span className="flex min-w-0 grow flex-wrap items-center gap-x-1">
      <span className="min-w-0">
        {country(code, locale, unknown)}
        {city ? "\u00a0·" : null}
      </span>
      {city ? (
        <bdi data-city className="min-w-0 text-left wrap-anywhere [[dir=rtl]_&]:text-right">
          {city}
        </bdi>
      ) : null}
    </span>
  );
}

/**
 * One sign-in as a compact card on a phone (who and the result, then when, where, with what) and as
 * a row of aligned columns on laptops (A-11: nothing is cut off at the side). Blocking the address is
 * the row's one action, at its end.
 */
function LogRow({ row, now, canBlock, onBlock }: { row: SignInRow; now: number; canBlock: boolean; onBlock: (ip: string) => void }) {
  const t = useTranslations("admin.security");
  const tc = useTranslations("admin.customers");
  const locale = useLocale();
  const { login, customer, flags } = row;
  // Phones: two lines (who, the result and when; then the device, the address, the place and any
  // warning, which takes a third line rather than running under the block button). The name's link
  // covers the row there, a target as tall as the row; the block button sits above it. From xl the
  // same elements become the cells of one row of the log's grid (`xl:contents` here, the row a
  // subgrid), and only the name is the link. The row's edges are its first and last cells' margins
  // (a subgrid's own padding would widen only its own first and last columns).
  return (
    <li data-login={login.id} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-4 py-1 xl:col-span-full xl:grid-cols-subgrid xl:gap-x-3 xl:px-0 xl:py-3">
      <div className="grid min-w-0 gap-0.5 xl:contents">
        {/* The name keeps room for ten letters and wraps; what then has none beside it (the time, on a small phone the
            result too) goes below. */}
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 xl:contents">
          <Link
            href={`/admin/customers/${customer.id}`}
            className="block min-w-0 grow basis-20 rounded-xs text-small font-semibold text-fg transition-colors duration-micro hover:text-link focus-visible:focus-ring max-xl:after:absolute max-xl:after:inset-0 xl:ms-4"
          >
            <bdi className="block text-left break-words [[dir=rtl]_&]:text-right">
              {customer.name}
            </bdi>
          </Link>
          <span className="shrink-0">
            <Badge size="sm" tone={login.result === "success" ? "success" : "danger"}>
              {t(`result.${login.result}`)}
            </Badge>
          </span>
          <time dateTime={login.at} title={dateTime(login.at, locale)} className="ms-auto shrink-0 whitespace-nowrap text-caption text-fg-secondary xl:ms-0 xl:text-small xl:text-fg">
            {timeAgo(login.at, now, locale)}
          </time>
        </p>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-fg-secondary xl:contents xl:text-small">
          {/* The glyph first: after the place it would often stand alone on a line of its own. */}
          <span className="shrink-0 xl:hidden">
            <DeviceGlyph device={login.device} />
          </span>
          {/* A full IPv6 address is wider than a small phone: it breaks there and stays on one line in its column. */}
          <span dir="ltr" data-ip className="text-start font-mono text-caption max-xl:min-w-0 max-xl:wrap-anywhere xl:whitespace-nowrap rtl:text-end">
            {login.ip || "–"}
          </span>
          <PlaceLine code={login.country ?? ""} city={login.city} unknown={tc("unknownCountry")} />
          <span className="min-w-0 max-xl:hidden">
            <DeviceLabel device={login.device} />
          </span>
          {/* In its column a note is never narrower than its words (`min-w-0` there would let it run under the button). */}
          <span className="max-xl:min-w-0">
            <RiskBadges flags={flags} />
          </span>
        </p>
      </div>
      {canBlock ? <BlockButton ip={login.ip} onBlock={onBlock} className="xl:me-4" /> : <span className="xl:me-4" />}
    </li>
  );
}

/** Every sign-in to every account: where, with what, and whether it looks wrong. Block an address in one tap. */
export function SecurityScreen() {
  const t = useTranslations("admin.security");
  const { can } = useAdmin();
  return can("security.view") ? <SignIns /> : <HiddenScreen title={t("title")} />;
}

function SignIns() {
  const t = useTranslations("admin.security");
  const locale = useLocale();
  const { can } = useAdmin();
  const actions = useConsoleActions();
  const blockEnds = useBlockEnds();
  const tCustomer = useTranslations("admin.customer");
  const [{ filter: pane, page }, set] = useUrlState(FIELDS);
  // The blocked addresses stand under the same tiles and need no page of the log: the one asked for last gives their
  // numbers, and on a screen that opens on them the first page of all.
  const [kept, setKept] = useState<{ pane: LogPane; page: number }>({ pane: "all", page: 0 });
  if (pane !== "blocked" && (kept.pane !== pane || kept.page !== page)) setKept({ pane, page });
  // `last`: the tiles and the numbers on the panes come with every page of the log and are the same in each.
  const { value, last, now, ...log } = useSignInsPage(pane === "blocked" ? kept : { pane, page });
  const { list: blockedIps, ...ips } = useBlockedIps();
  const turn = useGivenPages(page, { ...log, value: pane === "blocked" ? null : value }, set);
  /** Only the rows of this pane or page could not be read: the numbers and the other panes stay, the note is by them. */
  const lost = log.failed && last !== null && value?.page !== page && pane !== "blocked";
  /** Nothing stood in the pane before; that says nothing about the one on its way. */
  const searching = log.busy && value?.total === 0;
  const [ip, setIp] = useState("");
  const [reason, setReason] = useState("");
  const [ipError, setIpError] = useState<string | undefined>();
  const [pending, setPending] = useState<string | null>(null);
  const blocked = useMemo(() => new Set(blockedIps.map((entry) => entry.ip)), [blockedIps]);
  const list = useRef<HTMLElement>(null);
  /** Set by the KPI tile until the pane it asked for is on screen: the address changes a moment later (url-state.ts). */
  const pendingFocus = useRef(false);
  /**
   * The blocked addresses from the KPI tile on the first screen: on a phone the pane's segment can sit
   * past the edge of the sideways strip. Opens the pane, brings it into view and puts focus on its
   * segment, so a keyboard continues there.
   */
  const toChosen = useCallback(() => {
    pendingFocus.current = false;
    const section = list.current;
    if (!section) return;
    section.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    section.querySelector<HTMLElement>("[role=radio][aria-checked=true]")?.focus({ preventScroll: true });
  }, []);
  const showBlocked = () => {
    if (pane === "blocked") {
      toChosen();
      return;
    }
    pendingFocus.current = true;
    set({ filter: "blocked", page: 0 });
  };
  useEffect(() => {
    if (pendingFocus.current && pane === "blocked") toChosen();
  }, [pane, toChosen]);

  const block = (address: string, why: string) => {
    void actions.blockIp(address, why).then((done) => {
      if (done === STEP_UP_CANCELLED) return;
      // Its row has no "Sperren" any more, and the dialog would give the focus back to that.
      focusIfLost(LOG_ID);
      toast(done ? { title: t.markup("blockedToast", { ip: address, bdi: isolateLtr }), tone: "success" } : { title: tCustomer("toast.failed"), tone: "danger" });
    });
  };

  const loading = <DataList label={t.markup("logTitle", { bdi: isolate })} items={[]} loading loadingRows={5} />;
  return (
    <Screen title={t("title")} lead={t("lead")} wide>
      <CustomersGate
        ready={last !== null && ips.ready}
        failed={(log.failed && !lost) || ips.failed}
        skeleton={
          <>
            <KpiSkeleton labels={[t("kpi.signIns"), t("kpi.failed"), t("kpi.newDevices"), t("kpi.blocked")]} className={TILES} />
            {loading}
          </>
        }
      >
        {() => {
          if (!last) return null;
          const { counts, figures } = last;
          const { rows, total } = value ?? { rows: [], total: 0 };
          const first = turn.page * PAGE_SIZE;
          return (
            <>
              <dl data-kpis className={TILES}>
                <KpiTile label={t("kpi.signIns")} value={count(figures.signIns, locale)} footer={t("kpi.last24", { hours: 24 })} />
                <KpiTile
                  label={t("kpi.failed")}
                  value={count(figures.failed, locale)}
                  // A burst of failures is said in words, not only by the tile's colour.
                  footer={figures.burst ? <span className="font-semibold text-danger-strong">{t("kpi.burst")}</span> : t("kpi.last24", { hours: 24 })}
                />
                <KpiTile label={t("kpi.newDevices")} value={count(figures.newDevices, locale)} footer={t("kpi.last7", { days: 7 })} />
                <KpiTile
                  label={t("kpi.blocked")}
                  value={count(blockedIps.length, locale)}
                  // The way to the blocked addresses, in the footer's one line (the page stays within its height
                  // budget); at least 24 px tall, the WCAG target size, and 44 px to a finger.
                  footer={
                    <button
                      type="button"
                      data-show-blocked
                      onClick={showBlocked}
                      className="relative -mx-1 inline-flex min-h-6 items-center gap-0.5 rounded-xs px-1 text-start font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring before:absolute before:inset-x-0 before:-inset-y-3 pointer-fine:before:hidden"
                    >
                      {t("kpi.manageBlocked")}
                      <Icon icon={icons.next} size="sm" />
                    </button>
                  }
                />
              </dl>

              <section ref={list} aria-labelledby={LOG_ID} className="grid scroll-mt-16 grid-cols-1 gap-3">
                <h2 id={LOG_ID} tabIndex={-1} className="sr-only scroll-mt-4">
                  {t.markup("logTitle", { bdi: isolate })}
                </h2>
                {/* Four panes, one line; the blocked addresses are a pane of their own (A-11). */}
                <FilterSegments
                  label={t("filter")}
                  value={pane}
                  onValueChange={(next) => set({ filter: next, page: 0 })}
                  formatCount={(value) => count(value, locale)}
                  options={PANES.map((value) => ({ value, label: t(`filters.${value}`), count: value === "blocked" ? blockedIps.length : counts[value] }))}
                />

                {pane === "blocked" ? (
                  <div className="grid grid-cols-1 gap-4">
                    {can("security.manage") ? (
                      <Card asChild size="sm" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                        <form
                          aria-label={t("blockTitle")}
                          onSubmit={(event) => {
                            event.preventDefault();
                            const address = ip.trim();
                            if (!isIpAddress(address)) {
                              setIpError(t.markup("ipInvalid", { bdi: isolate }));
                              return;
                            }
                            setIpError(undefined);
                            block(address, reason.trim() || t("manual"));
                            setIp("");
                            setReason("");
                          }}
                        >
                          <TextField label={t.markup("ipLabel", { bdi: isolate })} value={ip} onChange={(event) => setIp(event.target.value)} error={ipError} ltr placeholder="203.0.113.7" />
                          <TextField label={t("reasonLabel")} value={reason} onChange={(event) => setReason(event.target.value)} />
                          <Button type="submit" variant="primary" icon={icons.block}>
                            {t("block")}
                          </Button>
                          {/* No question comes before this one, so it stands here what the two questions say. */}
                          {blockEnds ? <p className="text-small text-fg-secondary sm:col-span-full">{blockEnds.trim()}</p> : null}
                        </form>
                      </Card>
                    ) : null}
                    {blockedIps.length === 0 ? (
                      <Card as="p" tone="empty" size="none" className="p-6 text-center text-small text-fg-secondary">{t("noBlocked")}</Card>
                    ) : (
                      <Card as="ul" size="none" aria-label={t("blockedTitle")} className="grid divide-y divide-line">
                        {blockedIps.map((entry) => (
                          <li key={entry.ip} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            <Icon icon={riskIcon} size="sm" className="shrink-0 text-danger-strong" />
                            <span className="grid min-w-0 grow basis-32">
                              <span dir="ltr" className="font-mono text-small wrap-anywhere text-start rtl:text-end">
                                {entry.ip}
                              </span>
                              <span className="text-caption wrap-anywhere text-fg-tertiary">
                                {entry.reason}
                                {"\u00a0· "}
                                {timeAgo(entry.at, now, locale)}
                              </span>
                            </span>
                            {can("security.manage") ? (
                              <Button
                                size="sm"
                                icon={unprotectIcon}
                                onClick={() => {
                                  void actions.unblockIp(entry.ip).then((done) => {
                                    if (done === STEP_UP_CANCELLED) return;
                                    focusIfLost(LOG_ID);
                                    toast(done ? { title: t.markup("unblockedToast", { ip: entry.ip, bdi: isolateLtr }), tone: "success" } : { title: tCustomer("toast.failed"), tone: "danger" });
                                  });
                                }}
                              >
                                {t("unblock")}
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </Card>
                    )}
                  </div>
                ) : (
                  <CustomersGate ready={log.ready} failed={lost} turned skeleton={loading}>
                    {() =>
                      searching ? (
                        loading
                      ) : (
                        <div className="grid grid-cols-1 gap-3">
                          {/* From xl one grid: the header and every row are subgrids of it, so the columns fit the values of the page. */}
                          <Card size="none" aria-busy={log.busy || undefined} className={cn("overflow-hidden xl:grid xl:gap-x-3", COLUMNS)}>
                            {/* The column names on wide screens; on a phone every value says what it is by its place and glyph. */}
                            <div aria-hidden className="hidden border-b border-line bg-canvas-muted py-2 text-caption text-fg-secondary xl:col-span-full xl:grid xl:grid-cols-subgrid xl:gap-x-3">
                              <span className="ps-4">{t("columns.customer")}</span>
                              <span>{t("columns.result")}</span>
                              <span>{t("columns.when")}</span>
                              <span>{t.markup("columns.ip", { bdi: isolate })}</span>
                              <span>{t("columns.place")}</span>
                              <span>{t("columns.device")}</span>
                              <span>{t("columns.flags")}</span>
                              <span className="pe-4" />
                            </div>
                            {rows.length === 0 ? (
                              <p className="px-4 py-8 text-center text-small text-fg-secondary xl:col-span-full">{t("empty")}</p>
                            ) : (
                              <ul data-sign-ins aria-label={t.markup("logTitle", { bdi: isolate })} className="divide-y divide-line xl:col-span-full xl:grid xl:grid-cols-subgrid xl:gap-x-3">
                                {rows.map((row) => (
                                  <LogRow key={row.login.id} row={row} now={now} canBlock={can("security.manage") && Boolean(row.login.ip) && !blocked.has(row.login.ip)} onBlock={setPending} />
                                ))}
                              </ul>
                            )}
                          </Card>
                          <Pager label={t("pagination")} top={LOG_ID} {...turn}>
                            {t.rich("pageRange", { from: total ? first + 1 : 0, to: first + rows.length, total, bdi: ltr })}
                          </Pager>
                        </div>
                      )
                    }
                  </CustomersGate>
                )}
              </section>

              <PrivacyNote />
              <DemoNote />
              {pending ? (
                <ConfirmDialog
                  open
                  onOpenChange={(open) => {
                    if (!open) setPending(null);
                  }}
                  title={t.markup("confirmTitle", { ip: pending, bdi: isolateLtr })}
                  description={`${t("confirmBody")}${blockEnds}`}
                  confirmLabel={t("block")}
                  cancelLabel={t("keep")}
                  onConfirm={() => {
                    block(pending, t("fromLog"));
                    setPending(null);
                  }}
                />
              ) : null}
            </>
          );
        }}
      </CustomersGate>
    </Screen>
  );
}

/**
 * What the sign-in log keeps and why: open on laptops; on phones folded behind its heading, which is
 * the button that shows it, so the log stays near the top (Security fits in about three screens,
 * A-11). A real button with aria-expanded, not a native disclosure.
 */
function PrivacyNote() {
  const t = useTranslations("admin.security");
  const [open, setOpen] = useState(false);
  return (
    <Card as="section" size="none" aria-labelledby="privacy-title" className="grid min-w-0 grid-cols-1 gap-3 px-4 py-2 lg:gap-4 lg:p-6">
      <h2 id="privacy-title" className="text-title">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="security-privacy"
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-touch-target w-full items-center justify-between gap-3 rounded-sm text-start focus-visible:focus-ring lg:hidden"
        >
          {t("privacyTitle")}
          <Icon icon={icons.expand} size="md" className={cn("shrink-0 text-fg-tertiary transition-transform duration-standard ease-standard motion-reduce:transition-none", open && "rotate-180")} />
        </button>
        <span className="hidden lg:inline">{t("privacyTitle")}</span>
      </h2>
      <ul id="security-privacy" className={cn("gap-3 pb-2 text-small lg:grid lg:pb-0", open ? "grid" : "hidden")}>
        {(["what", "why", "how", "visitors", "rights"] as const).map((key) => (
          <li key={key} className="flex items-start gap-3">
            <Icon icon={key === "visitors" ? icons.security : key === "rights" ? keyIcon : riskIcon} size="sm" className="mt-0.5 shrink-0 text-fg-tertiary" />
            <span>{t.rich(`privacy.${key}`, { bdi })}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
