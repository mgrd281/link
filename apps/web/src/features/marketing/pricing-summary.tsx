import { Badge, Button, Card, cn, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { VAT_MODE } from "@/features/payments/prices";
import { Link } from "@/i18n/navigation";

import { bdi } from "./pages/text";
import { billingQuestions, pricingPlans, pricingValues, type Plan, type PlanLine, type SiteState } from "./pricing";
import { Shell } from "./section";
import { SectionHeader } from "./section-header";

/** The words a plan card shows above its lines (Pro's line is `ProLive`). */
const PLAN_TEXT = {
  free: { name: "pricing.free.name", lead: "pricing.free.lead" },
  pro: { name: "pricing.pro.name", lead: null },
  service: { name: "pricing.service.name", lead: "pricing.service.lead" },
} as const;

/**
 * Pro's line under its name: what Pro holds when it is sold (AI drafts), in both states. Never the old
 * coming-soon promise to sell and grow: selling is planned, and listed as planned below it.
 */
function ProLive() {
  const t = useTranslations("marketing.pricing");
  return <p className="text-body text-pretty text-fg-secondary">{t("proLive.lead")}</p>;
}

/** One line of a plan: a check where it is part of the plan, a calendar where it is planned. */
function PlanLineItem({ line, children }: { line: PlanLine; children: ReactNode }) {
  const planned = line.when === "planned";
  return (
    <li data-when={line.when} className="flex items-start gap-3 text-body">
      <span aria-hidden className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", planned ? "bg-canvas-muted text-fg-secondary" : "bg-selected text-selected-fg")}>
        <Icon icon={planned ? icons.event : icons.confirm} size="sm" />
      </span>
      <span className={cn("min-w-0", planned && "text-fg-secondary")}>{children}</span>
    </li>
  );
}

/**
 * A plan as a card: its name and whether it is there now or comes with the start, its price, what it
 * holds, and what is planned for it under its own heading. Only a plan that can be had today leads
 * somewhere: Free to sign-up; Pro to its checkout and the page service to its page once payments are on.
 */
function PlanCard({ plan, state }: { plan: Plan; state: SiteState }) {
  const t = useTranslations("marketing");
  const locale = useLocale() as "de" | "en" | "ar";
  const values = pricingValues(locale);
  const text = (key: string) => t.rich(key, { ...values, bdi });
  const current = plan.lines.filter((line) => line.when !== "planned");
  const planned = plan.lines.filter((line) => line.when === "planned");
  const vat = VAT_MODE === "standard19" ? t("pricing.proLive.vat") : null;
  const titleId = `plan-${plan.id}`;
  const free = plan.id === "free";
  const lead = PLAN_TEXT[plan.id].lead;
  return (
    <Card
      as="article"
      tone={free ? "elevated" : "muted"}
      size="lg"
      aria-labelledby={titleId}
      data-plan={plan.id}
      data-when={plan.when}
      className={cn("mk-reveal grid content-start gap-6 md:p-8", free && "md:col-span-2 lg:col-span-1")}
    >
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 id={titleId} className="text-h3">
            {t(PLAN_TEXT[plan.id].name)}
          </h3>
          <Badge tone={plan.when === "now" ? "primary" : "outline"} dot={plan.when === "now"} data-when-badge>
            {t(`pricing.when.${plan.when}`)}
          </Badge>
        </div>
        {lead === null ? <ProLive /> : <p className="text-body text-pretty text-fg-secondary">{t(lead)}</p>}
      </header>
      <p data-price className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {free ? (
          <>
            <span className="text-display-sm tabular-nums">{t("pricing.free.price")}</span>
            <span className="text-body font-medium text-fg-secondary">{t("pricing.free.per")}</span>
          </>
        ) : plan.id === "pro" ? (
          <>
            <bdi className="text-display-sm tabular-nums">{values.price}</bdi>
            <span className="text-body font-medium text-fg-secondary">{t("pricing.proLive.per")}</span>
            {vat ? <span className="text-small text-fg-secondary">{vat}</span> : null}
          </>
        ) : (
          <>
            <span className="text-display-sm tabular-nums">{text("pricing.service.from")}</span>
            <span className="text-body font-medium text-fg-secondary">{t("pricing.service.once")}</span>
            {vat ? <span className="text-small text-fg-secondary">{vat}</span> : null}
          </>
        )}
      </p>
      <ul className="grid gap-3 border-t border-line pt-6">
        {current.map((line) => (
          <PlanLineItem key={line.key} line={line}>
            {text(line.key)}
          </PlanLineItem>
        ))}
      </ul>
      {planned.length > 0 ? (
        <div className="grid gap-3">
          <p className="text-caption font-semibold text-fg-secondary">{t("pricing.when.planned")}</p>
          <ul className="grid gap-3">
            {planned.map((line) => (
              <PlanLineItem key={line.key} line={line}>
                {text(line.key)}
              </PlanLineItem>
            ))}
          </ul>
        </div>
      ) : null}
      {free ? (
        <Button asChild variant="primary" size="cta" className="group text-center whitespace-normal">
          <Link href="/signup">
            {t("pricing.free.cta")}
            <Icon icon={icons.forward} size="md" className="transition-transform duration-micro group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
          </Link>
        </Button>
      ) : null}
      {plan.id === "pro" && state.payments ? (
        <div className="grid gap-3">
          <p className="text-small text-fg-secondary">{t("pricing.proLive.terms")}</p>
          <Button asChild variant="primary" size="cta" className="group text-center whitespace-normal">
            <Link href="/checkout/pro">
              {t("pricing.proLive.cta")}
              <Icon icon={icons.forward} size="md" className="transition-transform duration-micro group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
            </Link>
          </Button>
        </div>
      ) : null}
      {plan.id === "service" && state.payments ? (
        <Button asChild variant="tinted" size="lg" className="group justify-self-start">
          <Link href="/service">
            {t("pricing.service.cta")}
            <Icon icon={icons.forward} size="md" className="transition-transform duration-micro group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
          </Link>
        </Button>
      ) : null}
    </Card>
  );
}

/**
 * Free, Pro and the page service in one comparison that keeps "now" apart from "with the start"
 * (W-06): each card says which it is, its price (ADR 0066), what it holds and what is planned for it.
 * Free is the offer today. While payments are off, Pro and the page service carry their prices as
 * "comes with the start" and lead nowhere: there is nothing to buy yet. Under the cards, the questions
 * about paying and cancelling, answered with what the code does.
 */
export function Pricing({ state }: { state: SiteState }) {
  const t = useTranslations("marketing");
  const locale = useLocale() as "de" | "en" | "ar";
  const plans = pricingPlans(state);
  const questions = billingQuestions(state, locale);
  return (
    <Shell wide id="pricing" labelledBy="pricing-title" className="grid grid-cols-1 gap-10 py-12 md:gap-12 md:py-24">
      <SectionHeader id="pricing-title" title={t("pricing.title")} lead={state.payments ? t("pricing.leadPaid") : t("pricing.lead")} center />
      <div role="group" aria-label={t("pricing.compare")} className="mx-auto grid w-full max-w-content gap-4 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => (
          <PlanCard key={plan.id} plan={plan} state={state} />
        ))}
      </div>
      <section aria-labelledby="billing-title" className="mk-reveal mx-auto grid w-full max-w-content gap-6 border-t border-line pt-8 md:pt-10">
        <h3 id="billing-title" className="text-h3">
          {t("pricing.billing.title")}
        </h3>
        <dl className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {questions.map(({ q, a }) => (
            <div key={q.key} className="grid content-start gap-1">
              <dt className="text-body font-semibold text-balance">{t.rich(q.key, { ...q.values, bdi })}</dt>
              <dd className="text-body text-pretty text-fg-secondary">{t.rich(a.key, { ...a.values, bdi })}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Shell>
  );
}
