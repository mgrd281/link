import { Badge, Button, Card, cn, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { VAT_MODE } from "@/features/payments/prices";
import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { standaloneLink } from "./pages/site-page";
import { bdi } from "./pages/text";
import { pricingPlans, pricingValues, type Plan, type SiteState } from "./pricing";
import { Shell } from "./section";
import { SectionHeader } from "./section-header";

type Language = "de" | "en" | "ar";
const ARROW = "transition-transform duration-micro group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5";

/** What the plan holds today, a check each. Planned lines are listed on /funktionen, nowhere else (`plannedLines`). */
function PlanLines({ plan, className }: { plan: Plan; className?: string }) {
  const t = useTranslations("marketing");
  const values = pricingValues(useLocale() as Language);
  return (
    <ul className={cn("grid content-start gap-3", className)}>
      {plan.lines
        .filter((line) => line.when !== "planned")
        .map((line) => (
          <li key={line.key} data-when={line.when} className="flex items-start gap-3 text-body">
            <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-selected text-selected-fg">
              <Icon icon={icons.confirm} size="sm" />
            </span>
            <span className="min-w-0">{t.rich(line.key, { ...values, bdi })}</span>
          </li>
        ))}
    </ul>
  );
}

function PlanAction({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button asChild variant="primary" size="cta" className="group w-full px-4 text-center whitespace-normal tight:control-wrap sm:px-6">
      <Link href={href}>
        {children}
        <Icon icon={icons.forward} size="md" className={ARROW} />
      </Link>
    </Button>
  );
}

/** Free, the one plan that can be had while payments are off: price and button on one side, what it holds on the other. */
export function FreeCard({ state, heading: Heading = "h3", className }: { state: SiteState; heading?: "h2" | "h3"; className?: string }) {
  const t = useTranslations("marketing.pricing.free");
  const free = pricingPlans(state).find((plan) => plan.id === "free");
  if (!free) return null;
  return (
    <Card as="article" tone="elevated" size="lg" aria-labelledby="plan-free" data-plan="free" data-when="now" className={cn("mk-reveal mx-auto grid w-full max-w-column-wide gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] md:gap-10 md:p-8", className)}>
      <div className="grid content-start gap-6">
        <div className="grid gap-2">
          <Heading id="plan-free" className="text-h3">
            {t("name")}
          </Heading>
          <p className="text-body text-pretty text-fg-secondary">{t("lead")}</p>
        </div>
        <p data-price className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-display-sm tabular-nums">{t("price")}</span>
          <span className="text-body font-medium text-fg-secondary">{t("per")}</span>
        </p>
        <PlanAction href="/signup">{t("cta")}</PlanAction>
      </div>
      <PlanLines plan={free} className="max-md:border-t max-md:border-line max-md:pt-6" />
    </Card>
  );
}

/** A plan as one of three cards, once payments are on: every one of them can be bought, so none carries a badge. */
function PlanCard({ plan }: { plan: Plan }) {
  const t = useTranslations("marketing.pricing");
  const values = pricingValues(useLocale() as Language);
  const vat = VAT_MODE === "standard19" ? <span className="text-small text-fg-secondary">{t("proLive.vat")}</span> : null;
  const titleId = `plan-${plan.id}`;
  return (
    <Card as="article" tone={plan.id === "free" ? "elevated" : "muted"} size="lg" aria-labelledby={titleId} data-plan={plan.id} data-when={plan.when} className={cn("mk-reveal grid content-start gap-6 md:p-8", plan.id === "free" && "md:col-span-2 lg:col-span-1")}>
      <header className="grid gap-2">
        <h3 id={titleId} className="text-h3">
          {t(`${plan.id}.name`)}
        </h3>
        <p className="text-body text-pretty text-fg-secondary">{plan.id === "pro" ? t("proLive.lead") : t(`${plan.id}.lead`)}</p>
      </header>
      <p data-price className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-display-sm tabular-nums">{plan.id === "free" ? t("free.price") : plan.id === "pro" ? <bdi>{values.price}</bdi> : t.rich("service.from", { ...values, bdi })}</span>
        <span className="text-body font-medium text-fg-secondary">{plan.id === "free" ? t("free.per") : plan.id === "pro" ? t("proLive.per") : t("service.once")}</span>
        {plan.id === "free" ? null : vat}
      </p>
      <PlanLines plan={plan} className="border-t border-line pt-6" />
      {plan.id === "free" ? <PlanAction href="/signup">{t("free.cta")}</PlanAction> : null}
      {plan.id === "pro" ? (
        <div className="grid gap-3">
          <p className="text-small text-fg-secondary">{t("proLive.terms")}</p>
          <PlanAction href="/checkout/pro">{t("proLive.cta")}</PlanAction>
        </div>
      ) : null}
      {plan.id === "service" ? (
        <Button asChild variant="tinted" size="lg" className="group justify-self-start">
          <Link href="/service">
            {t("service.cta")}
            <Icon icon={icons.forward} size="md" className={ARROW} />
          </Link>
        </Button>
      ) : null}
    </Card>
  );
}

/**
 * The home page's prices, in short; everything else is on /preise. While payments are off there is one thing to have, so
 * there is one card, and one quiet line says what comes later and what it will cost (ADR 0066). Once payments are on, the
 * three plans stand side by side with their buttons.
 */
export function Pricing({ state }: { state: SiteState }) {
  const t = useTranslations("marketing.pricing");
  const locale = useLocale() as Language;
  return (
    <Shell wide id="pricing" labelledBy="pricing-title" className="grid grid-cols-1 gap-10 py-12 md:gap-12 md:py-24">
      <SectionHeader id="pricing-title" title={t("title")} lead={state.payments ? t("leadPaid") : t("lead")} center />
      <div className="grid gap-4">
        {state.payments ? (
          <div role="group" aria-label={t("compare")} className="mx-auto grid w-full max-w-content gap-4 md:grid-cols-2 lg:grid-cols-3">
            {pricingPlans(state).map((plan) => (
              <PlanCard key={plan.id} plan={plan} />
            ))}
          </div>
        ) : (
          <FreeCard state={state} />
        )}
        <div className="mx-auto grid w-full max-w-column-wide justify-items-start gap-1 md:justify-items-center md:text-center">
          {state.payments ? null : (
            <p data-pricing-later className="text-small text-pretty text-fg-secondary">
              {t.rich("later", { ...pricingValues(locale), bdi })}
            </p>
          )}
          <Link href={sitePath(locale, "/preise")} className={standaloneLink}>
            {t("all")}
            <Icon icon={icons.next} size="sm" />
          </Link>
        </div>
      </div>
    </Shell>
  );
}

/** "Kommt später" beside a plan that cannot be had yet. */
export function LaterBadge({ className }: { className?: string }) {
  const t = useTranslations("marketing.pricing.when");
  return (
    <Badge tone="outline" data-when-badge className={className}>
      {t("launch")}
    </Badge>
  );
}
