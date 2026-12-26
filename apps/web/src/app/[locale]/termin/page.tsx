import { Icon, icons, Logo } from "@linkyo/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { manageAction } from "@/features/bookings/manage/actions";
import { ManageIsland } from "@/features/bookings/manage/island";
import { revokeHref } from "@/features/bookings/manage/model";
import { revokeScreen } from "@/features/bookings/manage/revoke";
import { revokeLink } from "@/features/bookings/manage/revoke-link";
import { codeScreen } from "@/features/bookings/manage/screens";
import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { handleIn } from "@/features/bookings/server/withdraw";
import type { FlowLang } from "@/features/bookings/visitor/flow";
import { NOINDEX } from "@/lib/seo";
import type { ManageGlyphs } from "@/features/bookings/manage/view";

// Per request: the flag decides, and nothing here may be cached (the POST's answer holds the visitor's booking).
export const dynamic = "force-dynamic";

const LANGS: readonly FlowLang[] = ["de", "en", "ar"];
const flowLang = (locale: string): FlowLang | null => LANGS.find((item) => item === locale) ?? null;

interface Props {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The creator's page name in `?widerruf=` ("" when it is none); null without the parameter: "Dein Termin". */
async function revokedAt(searchParams: Props["searchParams"]): Promise<string | null> {
  const { widerruf } = await searchParams;
  return widerruf === undefined ? null : handleIn((Array.isArray(widerruf) ? widerruf[0] : widerruf) ?? "");
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!bookingRoutesOn() || flowLang(locale) === null) return { robots: NOINDEX };
  const t = await getTranslations({ locale, namespace: (await revokedAt(searchParams)) === null ? "booking.manage" : "booking.revoke" });
  return { title: t("metaTitle"), robots: NOINDEX };
}

/** Hides the code form before the first paint while the fragment's token is on its way (the island removes it; `tokenIn`). */
const HASH_SCRIPT = `if(location.hash.includes(".")){var m=document.getElementById("manage");if(m)m.setAttribute("data-hash","")}`;

/**
 * The screens' glyphs, drawn here by the kit's `Icon` (its sizes, strokes and mirroring in Arabic), so the island
 * carries neither the kit nor the tokens (view.tsx). The banners' glyphs are the kit Banner's own.
 */
const GLYPHS: ManageGlyphs = {
  calendar: <Icon icon={icons.event} size="sm" />,
  ics: <Icon icon={icons.addToCalendar} size="sm" />,
  mail: <Icon icon={icons.email} size="sm" />,
  phone: <Icon icon={icons.phone} size="sm" />,
  previous: <Icon icon={icons.previous} size="sm" />,
  next: <Icon icon={icons.next} size="sm" />,
  check: <Icon icon={icons.confirm} size="sm" strong className="hidden shrink-0 group-has-checked/slot:block" />,
  info: <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0 text-fg" />,
  warning: <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0 text-warning-strong" />,
  success: <Icon icon={icons.success} size="sm" className="mt-0.5 shrink-0 text-success-strong" />,
  error: <Icon icon={icons.error} size="sm" className="mt-0.5 shrink-0" />,
};

/**
 * `/<locale>/termin#<token>`: the visitor's own booking (ADR 0110 §9, plan B4 item 2). A product page in the
 * checkout's chrome (the logo alone, no navigation, no ThemeSwitch: light and dark follow the system), `noindex`,
 * `no-store`, the enforced CSP and `strict-origin` of next.config.ts. A GET draws only the code form and reads
 * nothing; the token from the fragment, or the reference and code typed into the form, reach the page's server
 * action in a POST body, which answers the booking with its forms (Verschieben, Absagen, Meine Angaben löschen).
 * 404 while bookings are off.
 *
 * `?widerruf=<username>` is the form "Vertrag widerrufen" for that creator's visitors (§ 356a BGB, manage/revoke.ts): drawn
 * by the GET, which reads only the creator's public name and legal notice, and sent by the same action. Every other screen
 * leads to it at its foot; the fragment goes along, so the form comes filled in.
 */
export default async function ManagePage({ params, searchParams }: Props) {
  const { locale } = await params;
  const lang = flowLang(locale);
  if (!bookingRoutesOn() || lang === null) notFound();
  setRequestLocale(lang);
  const handle = await revokedAt(searchParams);
  const revoke = await revokeLink(lang, handle ?? "");
  const t = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const flow = await getTranslations({ locale: lang, namespace: "booking.flow" });
  const auth = await getTranslations({ locale: lang, namespace: "auth" });
  // The names from 640 px; below, the codes ("EN"), which then are the links' names too.
  const name = (item: FlowLang) => (
    <>
      <span className="sm:hidden">{item.toUpperCase()}</span>
      <span className="hidden sm:inline">{flow(`languages.${item}`)}</span>
    </>
  );
  return (
    <>
      <header className="layer-sticky sticky top-0 bg-canvas">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:rounded-sm focus:bg-surface-elevated focus:px-3 focus:py-2 focus:focus-ring"
        >
          {auth("skip")}
        </a>
        <div className="mx-auto flex min-h-16 max-w-content flex-wrap items-center justify-between gap-x-3 px-5 md:px-10">
          {/* A document of its own: this one keeps the booking flow's stricter policy (next.config.ts), under which nobody could sign in or pay. */}
          <a href={`/${lang}`} className="rounded-xs focus-visible:focus-ring" aria-label={auth("home")}>
            <Logo className="h-6" title="Linkyo" />
          </a>
          <nav aria-label={flow("language")}>
            <ul className="flex items-center gap-1">
              {LANGS.map((item) => (
                <li key={item}>
                  {item === lang ? (
                    <span lang={item} aria-current="true" className="inline-flex min-h-touch-target min-w-touch-target items-center justify-center px-2 text-small font-semibold text-fg">
                      {name(item)}
                    </span>
                  ) : (
                    // The fragment goes along with JavaScript (the island); without it this leads to the code form.
                    <a
                      href={handle === null ? `/${item}/termin` : revokeHref(item, handle)}
                      hrefLang={item}
                      lang={item}
                      data-keep-hash=""
                      className="inline-flex min-h-touch-target min-w-touch-target items-center justify-center rounded-sm px-2 text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring motion-reduce:transition-none"
                    >
                      {name(item)}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="main" className="group/page mx-auto grid w-full max-w-prose grid-cols-1 bg-canvas px-5 pt-8 pb-16 text-fg md:pt-12">
        <ManageIsland action={manageAction.bind(null, lang)} initial={await (handle === null ? codeScreen(lang) : revokeScreen(lang, handle))} loading={t("loading")} unanswered={{ failed: t("failed"), unsure: t("unsure") }} glyphs={GLYPHS} />
        <script dangerouslySetInnerHTML={{ __html: HASH_SCRIPT }} />
        {/* Not under the form itself: there it would lead away from what is typed. */}
        <p className="mt-10 border-t border-line pt-3 group-has-[[data-manage-screen=revoke]]/page:hidden">
          <a
            href={revoke.href}
            data-keep-hash=""
            data-manage-revoke=""
            className="inline-flex min-h-touch-target items-center rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring motion-reduce:transition-none"
          >
            {revoke.label}
          </a>
        </p>
      </main>
    </>
  );
}
