import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { GalleryDashboard } from "@/features/directions/gallery/dashboard";
import { defaultTheme, loadSamplePage } from "@/features/directions/load";
import { MosaicDashboard } from "@/features/directions/mosaic/dashboard";
import { PosterDashboard } from "@/features/directions/poster/dashboard";
import { DIRECTIONS, isDirection } from "@/features/directions/registry";
import { StageDashboard } from "@/features/directions/stage/dashboard";
import { DirectionToolbar } from "@/features/directions/toolbar";
import { routing } from "@/i18n/routing";

// Rendered again at most every five minutes, so the sample's show dates roll and ended shows leave the preview
// without a deploy (ADR 0097).
export const revalidate = 300;

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => DIRECTIONS.map((direction) => ({ locale, direction })));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "dashboard" });
  return { title: t("pageTitle") };
}

export default async function DashboardRoute({ params }: { params: Promise<{ locale: string; direction: string }> }) {
  const { locale, direction } = await params;
  if (!isDirection(direction)) notFound();
  setRequestLocale(locale);
  // One instant per render: the sample's dates roll to it, and the dashboard gets it as a string (a client component's
  // props) for its preview and row summaries, so its server HTML and the browser's hydration agree (ADR 0097).
  const now = new Date();
  const page = await loadSamplePage(locale, direction, now);
  const initial = { blocks: page.blocks, sizes: {}, theme: defaultTheme(direction, page) };
  const pageHref = `/${locale}/directions/${direction}?chrome=0`;
  const dashboards = { poster: PosterDashboard, gallery: GalleryDashboard, stage: StageDashboard, mosaic: MosaicDashboard } as const;
  const Dashboard = dashboards[direction];
  return (
    <>
      <Dashboard initial={initial} profile={page.profile} pageHref={pageHref} now={now.toISOString()} />
      <Suspense>
        <DirectionToolbar direction={direction} view="dashboard" />
      </Suspense>
    </>
  );
}
