import { Button, cn, Icon, Logo } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { standaloneLink } from "@/features/marketing/pages/site-page";
import { Link } from "@/i18n/navigation";
import { NOINDEX } from "@/lib/seo";

/**
 * The calm pages of a fan list (ADR 0122): what a sign-up did when the form was sent without JavaScript, and the two
 * links' pages (confirm, unsubscribe). On Linkyo's site in the creator page's language: the logo, one icon, a title,
 * a few sentences and at most one button and one way back. Plain HTML forms; no cookie, no script of their own. Never
 * indexed, and they send no referrer (a link's page carries its token in its address).
 */
export async function fanPageMetadata(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "fans" });
  return { title: t("meta.title"), robots: NOINDEX, referrer: "no-referrer" };
}

/** A bold link with an icon, on its own line (never inside a sentence). */
export function FanLink({ href, icon, children }: { href: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <a href={href} className={cn(standaloneLink, "max-w-full")}>
      <Icon icon={icon} size="md" className="shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </a>
  );
}

/**
 * A form that posts one hidden token (the links' buttons): works without JavaScript. The button is the shared one,
 * rendered as a component: its class helper (`buttonVariants`) lives in a client module and cannot be called here.
 */
export function FanAction({ action, token, locale, label, icon }: { action: string; token: string; locale: string; label: string; icon: LucideIcon }) {
  return (
    <form method="post" action={action}>
      <input type="hidden" name="t" value={token} />
      <input type="hidden" name="locale" value={locale} />
      <Button type="submit" variant="primary" size="lg">
        <Icon icon={icon} size="md" />
        {label}
      </Button>
    </form>
  );
}

export async function FanPage({ locale, icon, title, children }: { locale: string; icon: LucideIcon; title: string; children: ReactNode }) {
  const t = await getTranslations({ locale, namespace: "fans" });
  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-prose items-center px-5">
        <Link href="/" className="rounded-xs focus-visible:focus-ring" aria-label={t("home")}>
          <Logo className="h-6" title="Linkyo" />
        </Link>
      </header>
      <main id="main" className="mx-auto grid w-full max-w-prose grid-cols-1 justify-items-start gap-5 px-5 pt-8 pb-16 md:pt-12">
        <span aria-hidden className="grid size-control-xl place-items-center rounded-full bg-tinted text-tinted-fg">
          <Icon icon={icon} size="lg" />
        </span>
        <h1 className="text-h1 tracking-tight text-balance">{title}</h1>
        {children}
      </main>
    </>
  );
}

/** A paragraph of a fan page (the creator's name inside a <bdi>, so a Latin name keeps its order in Arabic). */
export function FanText({ children }: { children: ReactNode }) {
  return <p className="text-body text-pretty text-fg-secondary">{children}</p>;
}

export const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * A short note above a page's button that keeps the page as it was: after too many tries from one place (the button's
 * route led back here, `linkButton`), how long to wait. Said once by screen readers (`role="status"`).
 */
export function FanNotice({ icon, state, children }: { icon: LucideIcon; state: string; children: ReactNode }) {
  return (
    <p role="status" data-fan-state={state} className="flex w-full items-start gap-2 rounded-md border border-line bg-canvas-muted p-3 text-small text-fg">
      <Icon icon={icon} size="sm" className="mt-0.5 shrink-0" />
      <span className="min-w-0 text-pretty">{children}</span>
    </p>
  );
}
