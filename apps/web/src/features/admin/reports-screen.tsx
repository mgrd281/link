"use client";

import {
  Badge,
  type BadgeProps,
  Button,
  Card,
  cn,
  ConfirmDialog,
  decisionIcon,
  EmptyState,
  Icon,
  icons,
  personOffIcon,
  RadioCard,
  Select,
  Sheet,
  Skeleton,
  Spinner,
  Tabs,
  toast,
} from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { TextAreaInput } from "@/features/app/form";
import { Panel, Screen } from "@/features/app/plain-screen";
import { useNow } from "@/features/directions/poster/live-island";
import { moderationTeam, REPORTS_READ, useModerationTarget, useOpenReports, useReports, useYearCounts } from "@/features/moderation/team";
import { BOOKINGS_TARGET, DECISIONS, dueAt, GROUNDS, isBookingReport, LIMITS, MEDIA_KIT_TARGET, overdue, preselectedBlock, PURGE_DAYS, REPORT_SLA_HOURS, type DecideError, type Decision, type Ground, type Report } from "@/features/moderation/types";
import { Link } from "@/i18n/navigation";
import { bookingsEnabled } from "@/lib/flags";
import { pageAddress, pageUrl } from "@/lib/page-url";
import { supabaseEnabled } from "@/lib/supabase/config";
import { haptic } from "@/lib/haptics";

import { bdi, isolate } from "./bidi";
import { useCancelFuture } from "./bookings/cancel-future";
import { EmailText } from "./email-text";
import { count, dateTime, timeAgo } from "./format";
import { HiddenScreen } from "./hidden-screen";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { LoadFailed } from "./orders/load";
import { Pager, stepped } from "./pager";
import { useAdmin } from "./session";
import { oneOf, pageNumber, useUrlState } from "./url-state";

/*
 * The team's queue for reports from the public form (DSA Art. 16 and 17; features/moderation): what was
 * reported, by when the team means to decide, and the decision with its reasons. Every restriction and
 * every dismissal needs written reasons; the server sends them to the creator (the statement of reasons)
 * and the decision to the reporter. The screen says plainly when those e-mails did not go out.
 */

/** `/admin/reports?tab=decided&page=2`. */
const FIELDS = { tab: oneOf(["open", "decided"], "open"), page: pageNumber };
const PAGE_SIZE = 20;
/** The line above the cards: how many, or that there are more than one read brings. */
const LIST_ID = "reports-list";

const DECISION_ICONS: Record<Decision, typeof icons.reports> = { hide_block: icons.hide, unpublish: icons.page, suspend: personOffIcon, dismiss: icons.success };

/** A report's chips hold whole phrases ("Persönliche Daten oder Privatsphäre"): on a phone with large text they wrap. */
function Chip({ size = "md", className, ...props }: BadgeProps) {
  return <Badge size={size} className={cn("h-auto min-w-0 max-w-full rounded-md py-0.5 text-start whitespace-normal", size === "sm" ? "min-h-5" : "min-h-6", className)} {...props} />;
}

/** And its buttons: the glyph stands above the word before that word leaves the card. */
const ROOMY = "h-auto min-h-control-md max-w-full flex-wrap py-1 whitespace-normal hyphens-auto wrap-anywhere";

/** A calm, honest "nothing here" box, as elsewhere in the console. */
function Empty({ text }: { text: string }) {
  return (
    <EmptyState framed icon={icons.reports} title={text} />
  );
}

/** The decision on one report, in a dialog: what happens, which block, the future bookings, the ground and the reasons. */
function DecisionDialog({ report, onClose }: { report: Report; onClose: () => void }) {
  const t = useTranslations("admin.reports");
  const { can, me } = useAdmin();
  const account = report.account;
  const options = DECISIONS.filter((decision) => {
    if (decision === "dismiss") return true;
    if (!account) return false;
    if (decision === "suspend") return can("customers.manage") && account.status !== "suspended";
    if (decision === "unpublish") return !account.offline;
    return true;
  });
  const [decision, setDecision] = useState<Decision | "">(options.length === 1 ? (options[0] ?? "") : "");
  const [picked, setPicked] = useState("");
  const [ground, setGround] = useState<Ground>("illegal");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const name = useId();
  const blockName = useId();
  const target = useModerationTarget(decision === "hide_block" && account ? account.id : null);
  const blocks = target.target?.blocks ?? [];
  // A report from the booking page has the bookings chosen already; another choice stays.
  const block = picked || preselectedBlock(report.url, blocks);
  // What becomes of the future bookings: only where the decision stops them.
  const stop = decision === "" || decision === "dismiss" ? null : decision;
  const future = useCancelFuture(stop === null || (stop === "hide_block" && block !== BOOKINGS_TARGET) ? null : account, stop, busy);
  const valid = (decision as string) !== "" && reason.trim().length >= LIMITS.reason.min && (decision !== "hide_block" || block !== "");
  const page = pageAddress(report.page);
  // On its way there is nothing left to call off, and what follows it (the bookings) is already decided.
  const close = () => {
    if (!busy) onClose();
  };

  const submit = async () => {
    if (!valid || decision === "" || future.counting) return;
    setBusy(true);
    const answer = await moderationTeam.decide({
      decision,
      report,
      customer: account?.id ?? null,
      reason: reason.trim(),
      ground: decision === "dismiss" ? null : ground,
      block: decision === "hide_block" ? block : null,
      actor: me.email,
    });
    setBusy(false);
    if (!answer.ok) {
      // The second step is missing: the gate took over.
      if (answer.error === "mfaRequired") return;
      const known: DecideError[] = ["alreadyDecided", "alreadyDone", "blockNotFound", "mismatch", "notYourself", "forbidden", "unavailable"];
      toast({ title: known.includes(answer.error) ? t(`toast.${answer.error}`) : t("toast.failed"), tone: "danger" });
      // "That is already the case" is said of the stop, not of the bookings.
      if (answer.error === "alreadyDone") future.stand();
      return;
    }
    toast({ title: t("toast.done"), tone: "success" });
    // The e-mails go out only where a transport delivers (F1); the demo sends nothing and says so in its note.
    if (supabaseEnabled && !answer.creatorMailed && !answer.reporterMailed) toast({ title: t("toast.notMailed"), tone: "neutral" });
    onClose();
    await future.after();
  };

  return (
    <Sheet onDragClose={haptic}
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t.markup("dialog.title", { page, bdi: isolate })}
      description={t("dialog.statement")}
      closeLabel={t("dialog.close")}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>
            {t("dialog.cancel")}
          </Button>
          <Button variant="primary" icon={decisionIcon} loading={busy} disabled={!valid || future.counting} onClick={() => void submit()}>
            {t("dialog.confirm")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5">
        <fieldset className="grid grid-cols-1 gap-2">
          <legend className="pb-2 text-small font-semibold text-fg">{t("dialog.action")}</legend>
          {options.map((option) => (
            <RadioCard
              key={option}
              name={name}
              value={option}
              checked={decision === option}
              onChange={() => setDecision(option)}
              label={t(`decisions.${option}`)}
              hint={t(`decisionHints.${option}`)}
            />
          ))}
        </fieldset>
        {decision === "hide_block" ? (
          <fieldset className="grid grid-cols-1 gap-2">
            <legend className="pb-2 text-small font-semibold text-fg">{t("dialog.block")}</legend>
            {target.status === "loading" ? (
              <p className="flex items-center gap-2 text-small text-fg-secondary">
                <Spinner />
                {t("dialog.loading")}
              </p>
            ) : target.status === "error" ? (
              // Unread is not "nothing to hide": without a block the decision cannot be sent.
              <LoadFailed onRetry={target.reload} />
            ) : blocks.length === 0 ? (
              <p className="text-small text-fg-secondary">{t("dialog.blockNone")}</p>
            ) : (
              blocks.map((item) => {
                // The media kit and the bookings are no blocks: the console names them in its own words (ADR 0095, ADR 0110).
                const label = item.id === MEDIA_KIT_TARGET ? t("dialog.mediaKit") : item.id === BOOKINGS_TARGET ? t("dialog.bookings") : item.label;
                // A block only in the creator's working copy (manual publishing, ADR 0098): visitors do not see it yet,
                // and the database lists it after what they see.
                const named = item.hidden
                  ? t("dialog.blockHidden", { label })
                  : item.unpublished
                    ? t("dialog.blockUnpublished", { label })
                    : item.visible
                      ? label
                      : t("dialog.blockOff", { label });
                return (
                  <RadioCard
                    key={item.id}
                    name={blockName}
                    value={item.id}
                    checked={block === item.id}
                    onChange={() => setPicked(item.id)}
                    disabled={item.hidden}
                    label={named}
                  />
                );
              })
            )}
          </fieldset>
        ) : null}
        {/* Under the choice that sets it, above the reasons: nobody confirms without having passed it. */}
        {future.field}
        {decision !== "" && decision !== "dismiss" ? (
          <Select label={t("dialog.ground")} size="auto" value={ground} onValueChange={setGround} options={GROUNDS.map((value) => ({ value, label: t(`grounds.${value}`) }))} />
        ) : null}
        {decision !== "" ? (
          <TextAreaInput
            label={decision === "dismiss" ? t("dialog.reasonDismiss") : t("dialog.reason")}
            hint={decision === "dismiss" ? t("dialog.reasonDismissHint") : t("dialog.reasonHint")}
            value={reason}
            onValue={setReason}
            max={LIMITS.reason.max}
            rows={4}
            required
          />
        ) : null}
      </div>
    </Sheet>
  );
}

/** Lifting a restriction after the creator objected (or a mistake): a reason, then the page is back. */
function LiftDialog({ report, onClose }: { report: Report; onClose: () => void }) {
  const t = useTranslations("admin.reports");
  const { me } = useAdmin();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const decision = report.decision;
  if (!decision || decision.action === "dismiss" || !report.account) return null;
  const account = report.account;
  const action = decision.action;
  const what = action === "hide_block" ? t("outcome.hide_block", { block: decision.blockLabel ?? "" }) : t(`outcome.${action}`);
  const submit = async () => {
    setBusy(true);
    const lifted = await moderationTeam.lift({ customer: account.id, decision: decision.id, action, reason: reason.trim(), actor: me.email, username: account.username });
    setBusy(false);
    if (lifted === STEP_UP_CANCELLED) return;
    toast(lifted ? { title: t("toast.lifted"), tone: "success" } : { title: t("toast.failed"), tone: "danger" });
    if (lifted) onClose();
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t.markup("inForce.liftTitle", { what, bdi: isolate })}
      description={t("inForce.liftBody")}
      confirmLabel={t("inForce.liftConfirm")}
      cancelLabel={t("dialog.cancel")}
      destructive={false}
      confirmDisabled={reason.trim().length < LIMITS.reason.min}
      loading={busy}
      initialFocus="first-field"
      onConfirm={() => void submit()}
    >
      <TextAreaInput label={t("inForce.liftReason")} value={reason} onValue={setReason} max={LIMITS.reason.max} rows={3} required />
    </ConfirmDialog>
  );
}

function ReportCard({ report, now, onDecide, onLift }: { report: Report; now: number | null; onDecide: () => void; onLift: () => void }) {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const { can } = useAdmin();
  const headingId = useId();
  const late = report.state === "open" && now !== null && overdue(report, now);
  const due = new Date(dueAt(report)).toISOString();
  const decision = report.decision;
  const restricted = decision !== null && decision.action !== "dismiss" && decision.liftedAt === null && report.account !== null;
  return (
    <Card as="article" size="sm" aria-labelledby={headingId} data-report={report.id} className="grid min-w-0 grid-cols-1 gap-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 grid-cols-1 gap-1">
          <h2 id={headingId} className="text-title min-w-0 break-all">
            <bdi dir="ltr">{pageAddress(report.page)}</bdi>
          </h2>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-secondary">
            <Chip size="sm" tone="outline">
              {t(`categories.${report.category}`)}
            </Chip>
            {bookingsEnabled && isBookingReport(report.url) ? (
              <Chip size="sm" tone="outline">
                {t("bookings")}
              </Chip>
            ) : null}
            <span>{t.rich("received", { when: now === null ? dateTime(report.receivedAt, locale) : timeAgo(report.receivedAt, now, locale), bdi })}</span>
          </p>
        </div>
        {late ? (
          <Chip tone="danger" dot>
            {t("overdueBadge")}
          </Chip>
        ) : null}
      </div>

      {report.state === "open" ? (
        <p className={cn("flex items-center gap-2 text-small", late ? "font-semibold text-danger-strong" : "text-fg-secondary")}>
          <Icon icon={icons.time} size="sm" className="shrink-0" />
          <span>
            {late ? t.rich("overdue", { when: dateTime(due, locale), bdi }) : t.rich("due", { when: dateTime(due, locale), bdi })}
            {" · "}
            {t.rich("sla", { hours: REPORT_SLA_HOURS[report.category], bdi })}
          </span>
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {report.account === null ? <Chip tone="neutral">{t("noAccount")}</Chip> : null}
        {report.account?.status === "suspended" ? <Chip tone="danger">{t("suspended")}</Chip> : null}
        {report.account?.offline ? <Chip tone="warning">{t("offline")}</Chip> : null}
      </div>

      {report.purged ? (
        <p className="text-small text-fg-secondary">{t.rich("purged", { days: PURGE_DAYS, bdi })}</p>
      ) : (
        <dl className="grid grid-cols-1 gap-3">
          <div className="grid grid-cols-1 gap-1">
            <dt className="text-caption text-fg-tertiary">{t("explanation")}</dt>
            {/* The reporter's own words, in their language and direction. */}
            <dd lang={report.locale} dir="auto" className="whitespace-pre-line wrap-anywhere rounded-md bg-canvas-muted p-3 text-body">
              {report.explanation}
            </dd>
          </div>
          {report.url ? (
            <div className="grid grid-cols-1 gap-1">
              <dt className="text-caption text-fg-tertiary">{t("link")}</dt>
              <dd dir="ltr" className="break-all text-start text-small rtl:text-end">
                {report.url}
              </dd>
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-1">
            <dt className="text-caption text-fg-tertiary">{t("reporter")}</dt>
            <dd className="text-small">
              {report.reporterName || report.reporterEmail ? (
                <>
                  {report.reporterName ? <bdi>{report.reporterName}</bdi> : null}
                  {report.reporterName && report.reporterEmail ? " · " : null}
                  {report.reporterEmail ? (
                    <bdi dir="ltr" className="wrap-anywhere">
                      <EmailText>{report.reporterEmail}</EmailText>
                    </bdi>
                  ) : null}
                </>
              ) : (
                <span className="text-fg-secondary">{t("anonymous")}</span>
              )}
            </dd>
          </div>
        </dl>
      )}

      {decision ? (
        <div className="grid grid-cols-1 gap-2 rounded-md border border-line p-3">
          <p className="flex flex-wrap items-center gap-2 text-small font-semibold">
            <Icon icon={DECISION_ICONS[decision.action]} size="sm" className="shrink-0" />
            {decision.action === "hide_block" ? t.rich("outcome.hide_block", { block: decision.blockLabel ?? "", bdi }) : t(`outcome.${decision.action}`)}
            {decision.ground ? (
              <Chip size="sm" tone="outline">
                {t(`grounds.${decision.ground}`)}
              </Chip>
            ) : null}
          </p>
          <p className="whitespace-pre-line wrap-anywhere text-small">{decision.reason}</p>
          <p className="text-caption wrap-anywhere text-fg-secondary">
            <EmailText>{t.rich("decidedBy", { who: decision.by || "–", when: dateTime(decision.at, locale), bdi })}</EmailText>
            {decision.liftedAt ? (
              <>
                {" · "}
                {t.rich("liftedAt", { when: dateTime(decision.liftedAt, locale), bdi })}
              </>
            ) : null}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {report.state === "open" ? (
          <Button variant="primary" icon={decisionIcon} onClick={onDecide} className={ROOMY}>
            {t("decide")}
          </Button>
        ) : null}
        {restricted ? (
          <Button variant="secondary" onClick={onLift} className={ROOMY}>
            {t("inForce.lift")}
          </Button>
        ) : null}
        {/* Real pages only: the demo's sample pages are made up and live nowhere. */}
        {supabaseEnabled && report.account && !report.account.offline && report.account.status === "active" ? (
          <a
            href={pageUrl(report.account.username)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-touch-target items-center gap-1 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring"
          >
            {t("openPage")}
            <Icon icon={icons.external} size="sm" />
          </a>
        ) : null}
        {/* Real accounts only: the demo's sample pages are not among the sample customers. */}
        {supabaseEnabled && report.account && can("customers.view") ? (
          <Link
            href={`/admin/customers/${report.account.id}`}
            className="inline-flex min-h-touch-target items-center gap-1 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring"
          >
            {t("openCustomer")}
            <Icon icon={icons.forward} size="sm" />
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

/** This year's figures, for the transparency report. A database that does not know them shows none; a failed read says so. */
function YearPanel() {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const { counts, status, reload } = useYearCounts();
  if (status === "unavailable") return null;
  // The year the database counted; while there is no answer, the one it is.
  const title = t.markup("year.title", { year: String(counts?.year ?? new Date().getFullYear()), bdi: isolate });
  if (status === "error" || !counts) {
    return (
      <Panel title={title} id="reports-year">
        {status === "error" ? (
          <LoadFailed onRetry={reload} />
        ) : (
          <div aria-busy className="grid grid-cols-1 gap-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        )}
      </Panel>
    );
  }
  const decided = Object.values(counts.byAction).reduce((sum, value) => sum + value, 0);
  const restricted = (counts.byAction.hide_block ?? 0) + (counts.byAction.unpublish ?? 0) + (counts.byAction.suspend ?? 0);
  const figures: [string, string][] = [
    [t("year.received"), count(counts.received, locale)],
    [t("year.decided"), count(decided, locale)],
    [t("year.restricted"), count(restricted, locale)],
    [t("year.lifted"), count(counts.lifted, locale)],
    [t("year.median"), counts.medianHours === null ? t("year.none") : t.markup("year.hours", { hours: new Intl.NumberFormat(locale).format(counts.medianHours), bdi: isolate })],
  ];
  return (
    <Panel title={title} id="reports-year">
      <p className="text-small text-fg-secondary">{t("year.note")}</p>
      {/* As many beside each other as have room for their longest word, one on a phone with large text. */}
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,var(--spacing-24)),1fr))] gap-x-4 gap-y-3">
        {figures.map(([term, value]) => (
          <div key={term} className="grid min-w-0 content-start gap-0.5">
            <dt className="text-caption wrap-anywhere text-fg-tertiary">{term}</dt>
            <dd className="text-title tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function ReportsScreen() {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const { can } = useAdmin();
  const now = useNow();
  const allowed = can("reports.manage");
  const [{ tab, page }, set] = useUrlState(FIELDS);
  const open = useOpenReports(allowed);
  const decided = useReports("decided", allowed && tab === "decided");
  const [deciding, setDeciding] = useState<Report | null>(null);
  const [lifting, setLifting] = useState<Report | null>(null);

  if (!allowed) return <HiddenScreen title={t("title")} lead={t("hidden")} />;
  if (open.status === "unavailable") {
    return (
      <Screen title={t("title")}>
        <Empty text={t("notAvailable")} />
      </Screen>
    );
  }
  const shown = tab === "open" ? open : decided;
  const pages = Math.max(1, Math.ceil(shown.reports.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return (
    <Screen title={t("title")} lead={t.rich("lead", { bdi })} wide>
      <Tabs
        label={t("title")}
        value={tab}
        onValueChange={(next) => set({ tab: next, page: 0 })}
        formatCount={(value) => count(value, locale)}
        tabs={[
          { value: "open", label: t("tabs.open"), ...(open.open === null ? {} : { count: open.open }) },
          { value: "decided", label: t("tabs.decided") },
        ]}
        className="gap-6"
      >
        {() =>
          shown.status === "loading" ? (
            <div className="grid justify-items-center p-8">
              <Spinner />
            </div>
          ) : shown.status === "error" ? (
            <LoadFailed title={t("loadFailed")} onRetry={shown.reload} />
          ) : shown.reports.length === 0 ? (
            <Empty text={t(`empty.${tab}`)} />
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {/* The way to the page's first card takes the focus here: a line that stays while the cards change. */}
              <p id={LIST_ID} tabIndex={-1} className={cn("scroll-mt-20 text-small text-fg-secondary outline-none lg:scroll-mt-4", shown.reports.length < REPORTS_READ && "sr-only")}>
                {shown.reports.length < REPORTS_READ ? t(`tabs.${tab}`) : t.rich(`capped.${tab}`, { count: count(REPORTS_READ, locale), bdi })}
              </p>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {shown.reports.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((report) => (
                  <ReportCard key={report.id} report={report} now={now} onDecide={() => setDeciding(report)} onLift={() => setLifting(report)} />
                ))}
              </div>
              {pages > 1 ? <Pager label={t("pagination")} page={current} pages={pages} top={LIST_ID} onStep={(step) => set((place) => ({ page: stepped(place.page, step, pages) }))} /> : null}
            </div>
          )
        }
      </Tabs>
      <YearPanel />
      {supabaseEnabled ? null : (
        <p className="flex items-start gap-2 rounded-md bg-canvas-muted px-3 py-2 text-small text-fg-secondary">
          <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
          <span>{t("demo")}</span>
        </p>
      )}
      {deciding ? <DecisionDialog report={deciding} onClose={() => setDeciding(null)} /> : null}
      {lifting ? <LiftDialog report={lifting} onClose={() => setLifting(null)} /> : null}
    </Screen>
  );
}
