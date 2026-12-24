"use client";

import { Badge, Button, cn, Segmented, Skeleton, type BadgeProps } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Panel } from "@/features/app/plain-screen";
import { browserSupabase } from "@/lib/supabase/browser";
import { missingInDatabase } from "@/lib/supabase/missing";
import { touchSegmented } from "@/lib/touch";

import { bdi } from "./bidi";
import { DEVICES, ENOUGH, METRICS, pagesFor, rate, readLoadingTimes, type Device, type LoadingTimes as Times, type Metric, type PageTimes, type Rating } from "./loading-times-answer";
import { inTime } from "./live";
import { mfaRefusal } from "./mfa/answers";
import { backToGate } from "./mfa/step-up";
import { LoadFailed, useLoad } from "./orders/load";

const DAYS = 7;
/** Kinds of pages shown before "show all". */
const SHOWN = 8;
const TONES: Readonly<Record<Rating, NonNullable<BadgeProps["tone"]>>> = { good: "success", fair: "warning", poor: "danger" };
/** The kinds named in words; every other one is shown as its address. */
const NAMES: Readonly<Record<string, string>> = {
  "/": "home",
  "/u/*": "creator",
  "/u/*/*": "creatorProject",
  "/u/*/media-kit": "creatorKit",
  "/p/*": "prepared",
  "/p/*/*": "preparedProject",
  "/p/*/media-kit": "preparedKit",
};

/** The last seven days' loading times, or a throw: the panel then says so and offers to try again. */
export async function readTimes(): Promise<Times> {
  const { data, error } = await inTime(browserSupabase().rpc("admin_web_vitals", { days: DAYS }));
  if (mfaRefusal(error) === "mfaRequired") {
    void backToGate();
    throw new Error("loading times: second step");
  }
  if (missingInDatabase(error)) return { status: "missing" };
  const answer = error === null ? readLoadingTimes(data) : null;
  if (answer === null) throw new Error("loading times: no answer");
  return answer;
}

/** A p75 as people read it: seconds, milliseconds, or how far the page moved. */
export function figure(metric: Metric, p75: number, locale: string): string {
  const options: Intl.NumberFormatOptions =
    metric === "lcp" ? { style: "unit", unit: "second", maximumFractionDigits: 1 } : metric === "inp" ? { style: "unit", unit: "millisecond" } : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return new Intl.NumberFormat(locale, { ...options, numberingSystem: "latn" }).format(metric === "lcp" ? p75 / 1000 : metric === "cls" ? p75 / 100 : p75);
}

function PageRow({ page }: { page: PageTimes }) {
  const t = useTranslations("admin.analytics.vitals");
  const locale = useLocale();
  const name = NAMES[page.route];
  return (
    <li className="grid grid-cols-1 gap-2 border-t border-line py-4 first:border-t-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start lg:gap-6">
      <p className="text-small wrap-anywhere">
        <span className="block font-semibold">{name === undefined ? <bdi dir="ltr">{page.route}</bdi> : t(`page.${name}`)}</span>
        <span className="block text-caption text-fg-secondary">{t.rich("samples", { count: page.samples, bdi })}</span>
      </p>
      <dl className="grid grid-cols-3 gap-3">
        {METRICS.map((metric) => {
          const found = page[metric];
          const enough = found !== undefined && found.samples >= ENOUGH ? found : null;
          return (
            <div key={metric} data-metric={metric} className="grid min-w-0 content-start gap-1">
              <dt className="text-caption text-fg-secondary">{t(`metric.${metric}`)}</dt>
              <dd className="grid justify-items-start gap-1 text-small font-medium tabular-nums">
                <bdi>{enough === null ? "–" : figure(metric, enough.p75, locale)}</bdi>
                {enough === null ? (
                  <span className="text-caption text-fg-secondary">{t("few")}</span>
                ) : (
                  <Badge size="sm" tone={TONES[rate(metric, enough.p75)]} className="h-auto max-w-full whitespace-normal">
                    {t(`rating.${rate(metric, enough.p75)}`)}
                  </Badge>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

function Pages({ rows }: { rows: Extract<Times, { status: "ready" }>["rows"] }) {
  const t = useTranslations("admin.analytics.vitals");
  const [device, setDevice] = useState<Device>("all");
  const [all, setAll] = useState(false);
  const pages = pagesFor(rows, device);
  return (
    <>
      <Segmented size="sm" label={t("device.label")} value={device} onValueChange={(value) => setDevice(value)} options={DEVICES.map((value) => ({ value, label: t(`device.${value}`) }))} className={cn(touchSegmented, "max-sm:*:px-2")} />
      {pages.length === 0 ? (
        <p className="text-small text-fg-secondary">{t.rich("empty", { days: DAYS, bdi })}</p>
      ) : (
        <ul aria-labelledby="loading-times-title" className="grid grid-cols-1">
          {(all ? pages : pages.slice(0, SHOWN)).map((page) => (
            <PageRow key={page.route} page={page} />
          ))}
        </ul>
      )}
      {pages.length > SHOWN ? (
        <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((open) => !open)} className="h-auto min-h-control-sm justify-self-start py-1 whitespace-normal">
          {all ? t("less") : t.rich("more", { count: pages.length, bdi })}
        </Button>
      ) : null}
    </>
  );
}

/**
 * "Wie schnell Seiten laden" (H3.2), for everybody who may see Analysen, while the switch is on (the page passes it).
 * The figures come from visitors' browsers: three of four visits were at least this fast, and they prove nothing.
 */
export function LoadingTimes() {
  const t = useTranslations("admin.analytics.vitals");
  const tKpi = useTranslations("admin.analytics.kpi");
  const { state, reload } = useLoad(readTimes, "loading-times");
  return (
    <Panel title={t("title")} id="loading-times-title">
      <p className="text-small text-fg-secondary">{t.rich("lead", { bdi })}</p>
      {state.status === "loading" ? (
        <div className="grid gap-2" aria-busy>
          <Skeleton className="h-control-xl rounded-lg" />
          <Skeleton className="h-control-xl rounded-lg" />
        </div>
      ) : state.status === "failed" ? (
        <LoadFailed title={t("failed")} onRetry={reload} />
      ) : state.data.status === "missing" ? (
        <p className="text-small text-fg-secondary">{tKpi("notMeasured")}</p>
      ) : state.data.rows.length === 0 ? (
        <p className="text-small text-fg-secondary">{t.rich("empty", { days: DAYS, bdi })}</p>
      ) : (
        <Pages rows={state.data.rows} />
      )}
      <p className="text-caption text-fg-tertiary">{t.rich("note", { bdi })}</p>
    </Panel>
  );
}
