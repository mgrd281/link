"use client";

import { Button, cn, Logo } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, type ComponentProps, type ReactNode } from "react";

import { DocumentLink } from "@/components/document-link";
import { useAppMode, useKeepAppSignal } from "@/features/app-mode/use-app-mode";
import { Link, usePathname } from "@/i18n/navigation";
import { errorReportsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";
import { useHeadScript } from "@/lib/use-head-script";

import { again } from "./again";
import { AREA_HOME, areaOf, isBookingPath, isOrderPath, type ErrorArea } from "./area";

/**
 * Linkyo's own page for an address that does not exist or a screen that failed: the logo, one plain
 * sentence and the way back, in the visitor's language. It takes the colours of the part the address
 * belongs to: the dashboard's black and grey under /app (data-console, ADR 0062), teal elsewhere.
 * Kept small and server-friendly: Next.js sends a segment's not-found and error files with every
 * route below it.
 */
function ErrorFrame({ area, children }: { area: ErrorArea; children: ReactNode }) {
  // A dashboard address that can never exist stops the server's stream in the layout; React then renders
  // the whole document in the browser and drops the app's `<html data-app>`, which this puts back.
  useKeepAppSignal();
  // Nor did the layout's script run in such a document: the chosen look and the browser's bars (after the line above,
  // which tells that script that it is in the app).
  useHeadScript();
  const inConsole = area === "app";
  return (
    <main
      id="main"
      data-console={inConsole ? "frame" : undefined}
      className={cn("grid min-h-dvh place-items-center px-4 pt-16 pb-16 text-fg", inConsole ? "bg-canvas-muted" : "bg-canvas")}
    >
      <div className="grid w-full max-w-prose justify-items-center gap-8 text-center">
        <Logo className="h-8" tone={inConsole ? "mono" : "brand"} />
        {children}
      </div>
    </main>
  );
}

function Message({ title, body, children }: { title: string; body: ReactNode; children?: ReactNode }) {
  return (
    <div className="grid gap-3">
      <h1 className="text-h2 font-semibold text-balance">{title}</h1>
      <p className="text-body text-pretty text-fg-secondary">{body}</p>
      {children}
    </div>
  );
}

/** Two actions: equal and full width, stacked on phones; side by side from small tablets on. */
const actionsRow = "flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center";
const actionWidth = "w-full sm:w-auto";

/** One button shape per page: the website's pill (ADR 0059), the product's own buttons in its areas. */
const sizeFor = (frame: ErrorArea) => (frame === "site" ? "cta" : "xl");

/**
 * In Linkyo's iPhone app (app mode, ADR 0087) the website is not one of the app's pages: it
 * shows the prices. A way to it (the home page, the templates) is marked `data-app-hide`, hidden by CSS
 * from the first paint, also on a page the server rendered.
 */
const WEBSITE = { "data-app-hide": "" } as const;

/** A way on from this page: from the booking flow's addresses into a new document (`isBookingPath`), else inside this one. */
function Way(props: ComponentProps<typeof DocumentLink>) {
  return isBookingPath(usePathname()) ? <DocumentLink {...props} /> : <Link {...props} />;
}

/** The main way back of an area (the home page, the dashboard or the team area), shaped for the page it sits on. */
function HomeLink({ area, frame, variant }: { area: ErrorArea; frame: ErrorArea; variant: "primary" | "tinted" }) {
  const t = useTranslations("errors.actions");
  const label = area === "app" ? t("dashboard") : area === "admin" ? t("team") : t("home");
  return (
    <Button asChild variant={variant} size={sizeFor(frame)} className={actionWidth}>
      <Way href={AREA_HOME[area]} {...(area === "site" ? WEBSITE : {})}>
        {label}
      </Way>
    </Button>
  );
}

/**
 * In the app, on a page outside the dashboard (help or a legal page, whose ways to the website are
 * hidden): the way back to the dashboard instead. Added once the browser knows it is the app (the
 * server renders this page for browsers and the app alike), so a browser never shows it.
 */
function AppWayBack({ area, variant }: { area: ErrorArea; variant: "primary" | "tinted" }) {
  const app = useAppMode();
  return app && area === "site" ? <HomeLink area="app" frame={area} variant={variant} /> : null;
}

/**
 * The words for an address outside the dashboard and the team area. Inside the app the website's "start
 * again from the home page" would point to a page the app does not show: the dashboard instead
 * (`appMode.errors.notFoundBody`). The website's sentence is marked `data-app-hide`, so the app's CSS
 * hides it on a page the server rendered before the browser knows it is the app.
 */
function SiteNotFoundBody() {
  const t = useTranslations("errors");
  const tApp = useTranslations("appMode.errors");
  return useAppMode() ? tApp("notFoundBody") : <span {...WEBSITE}>{t("notFound.body")}</span>;
}

/** The page for an address nobody has: in the site's language, with the ways back that fit its part of Linkyo. */
export function NotFoundScreen() {
  const t = useTranslations("errors");
  const pathname = usePathname();
  const area = areaOf(pathname);
  const body =
    area === "app"
      ? isOrderPath(pathname) && !supabaseEnabled
        ? t("notFound.ordersDemo")
        : t("notFound.appBody")
      : area === "admin"
        ? t("notFound.teamBody")
        : <SiteNotFoundBody />;
  return (
    <ErrorFrame area={area}>
      <Message title={t("notFound.title")} body={body} />
      <div className={actionsRow}>
        <HomeLink area={area} frame={area} variant="primary" />
        {area === "site" ? (
          <Button asChild variant="tinted" size="cta" className={actionWidth}>
            <Way href="/templates" {...WEBSITE}>
              {t("actions.templates")}
            </Way>
          </Button>
        ) : (
          <HomeLink area="site" frame={area} variant="tinted" />
        )}
        <AppWayBack area={area} variant="primary" />
      </div>
    </ErrorFrame>
  );
}

/** The error's reference for support, when the server gave one (never the message: it may hold details). */
function digestOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) return null;
  return typeof error.digest === "string" && error.digest ? error.digest : null;
}

/** A page that failed to render: what happened, try again, or the way back. */
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("errors");
  const area = areaOf(usePathname());
  const digest = digestOf(error);
  // Shown where the layout with its listener is gone or never was, so this page reports by itself, and only for the
  // dashboard and the team area: checked before the import, so no other page loads anything more.
  useEffect(() => {
    if (!errorReportsEnabled || area === "site") return;
    import("./client-error/report").then((module) => { module.report("page", error); }).catch(() => undefined);
  }, [area, error]);
  return (
    <ErrorFrame area={area}>
      <Message title={t("error.title")} body={t("error.body")}>
        {digest ? (
          <p className="text-caption text-fg-secondary">
            {t("error.reference")} <bdi dir="ltr">{digest}</bdi>
          </p>
        ) : null}
      </Message>
      <div className={actionsRow}>
        <Button variant="primary" size={sizeFor(area)} className={actionWidth} onClick={() => again(error, retry)}>
          {t("actions.retry")}
        </Button>
        <HomeLink area={area} frame={area} variant="tinted" />
        <AppWayBack area={area} variant="tinted" />
      </div>
    </ErrorFrame>
  );
}
