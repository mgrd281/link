"use client";

import { cn, Icon } from "@linkyo/ui";
import { HeartHandshake, Scale } from "lucide-react";
import { useTranslations } from "next-intl";

import { accountStore } from "@/features/account/store";
import { Link } from "@/i18n/navigation";

import { legalStatus } from "../legal";
import { useSite } from "../site-context";

import { useFanListAvailable } from "./availability";
import { FANS_HREF, LEGAL_HREF } from "./href";

const linkClass = cn(
  "relative inline-flex items-center gap-2 justify-self-start rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring",
  "before:absolute before:inset-x-0 before:-inset-y-3 pointer-fine:before:hidden",
);

/**
 * Where a sign-up block's addresses go, under its form (ADR 0122): in the demo, that the form is a preview; with the
 * fan list on, the double opt-in and the way to the Fans screen, or, while the legal notice is incomplete, that the
 * page shows no form until it is; before the fan list is on, that the page leaves the block out for now.
 */
export function SignUpNote() {
  const t = useTranslations("app.fields.signUp");
  const { site } = useSite();
  const available = useFanListAvailable();
  const demo = accountStore.demo;
  const legal = legalStatus(site.legal) === "complete";
  const state = demo ? "demo" : available === null ? null : !available ? "off" : legal ? "on" : "legal";
  if (state === null) return null;
  return (
    <div className="grid gap-3 rounded-md bg-canvas-muted p-3" data-sign-up-note={state}>
      <p className="text-small text-fg-secondary">{t(state)}</p>
      {state === "on" || state === "demo" ? (
        <Link href={FANS_HREF} className={linkClass}>
          <Icon icon={HeartHandshake} size="sm" className="shrink-0" />
          {t("openList")}
        </Link>
      ) : state === "legal" ? (
        <Link href={LEGAL_HREF} className={linkClass}>
          <Icon icon={Scale} size="sm" className="shrink-0" />
          {t("completeLegal")}
        </Link>
      ) : null}
    </div>
  );
}
