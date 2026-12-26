import { Card, Icon, icons } from "@linkyo/ui";
import { getTranslations } from "next-intl/server";

import { articleKeys, articleListed, HELP_ARTICLES, type HelpRelated, type HelpSlug, listedGroups } from "@/features/help/articles";
import { HelpCenter, type HelpCenterArticle } from "@/features/help/help-center";
import { BROWSER_ONLY, HELP_QUESTIONS } from "@/features/help/questions";
import { resourceUrl } from "@/features/mcp/config";
import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";
import { siteUrl } from "@/lib/site-url";

import { billingQuestions, faqQuestions, type MessageRef } from "../pricing";
import { siteState } from "../site-state";
import { SITE_NUMBERS } from "./numbers";
import { SitePage, standaloneLink } from "./site-page";
import { bdi, plainTags } from "./text";

/**
 * The name of the page an article points on to (a message key), and whether Linkyo's iPhone app shows
 * the link (app mode). Funktionen, Portfolio and Vorlagen are the website's: their links lead on to
 * sign-up and the homepage with its prices, and the router's links never ask the app's navigation
 * policy. Sicherheit leads only to Datenschutz and Kontakt.
 */
const RELATED: Record<HelpRelated, { label: string; inApp: boolean }> = {
  "/funktionen": { label: "marketing.nav.features", inApp: false },
  "/preise": { label: "marketing.pricing.all", inApp: false },
  "/portfolio": { label: "marketing.nav.portfolio", inApp: false },
  "/templates": { label: "marketing.nav.templates", inApp: false },
  "/sicherheit": { label: "sitePages.security.eyebrow", inApp: true },
  "/sicherheit#statistik": { label: "sitePages.security.eyebrow", inApp: true },
};

/**
 * /hilfe: every help article (features/help/articles.ts) in the visitor's language, grouped and
 * searchable. The articles are rendered here, on the server, and handed to the island with plain copies
 * of their words for the search; the island adds only its own words (`help.search.*`). Articles about
 * the statistics follow the counting switch (`siteState()`), a paragraph about tour dates from
 * Ticketmaster shows only while they run (ADR 0104), and an article about a part that is off in this
 * build (`requires`) is neither listed nor found. Under the list, where to turn when no
 * article answers: the contact page.
 */
export async function HelpPage({ locale }: { locale: string }) {
  const t = await getTranslations({ locale });
  const state = await siteState();
  // The numbers the articles name come from the code that sets them (./numbers.ts), and so does the address an AI
  // assistant connects to (ADR 0144).
  const values = { ...SITE_NUMBERS, address: resourceUrl(siteUrl().origin) };
  const rich = (key: string) => t.rich(key, { ...values, bdi });
  const plain = (key: string) => t.markup(key, { ...values, ...plainTags });
  // The home page's questions and those about paying, with the numbers of pricing.ts: the same messages, never a copy.
  const language = locale as "de" | "en" | "ar";
  const home = faqQuestions(state, language);
  const billing = billingQuestions(state, language);
  const asked = (slug: HelpSlug) => (HELP_QUESTIONS[slug] ?? []).flatMap((ask) => (ask === "billing" ? billing : home.filter((question) => question.key === ask)));
  const richRef = ({ key, values }: MessageRef) => t.rich(`marketing.${key}`, { ...values, bdi });
  const plainRef = ({ key, values }: MessageRef) => t.markup(`marketing.${key}`, { ...values, ...plainTags });
  const articles: HelpCenterArticle[] = HELP_ARTICLES.filter((article) => articleListed(article, state)).map((article) => {
    const base = `help.articles.${article.slug}`;
    const questions = asked(article.slug);
    const { summary, body } = articleKeys(article, (t.raw(`${base}.body`) as string[]).length, state);
    return {
      slug: article.slug,
      group: article.group,
      title: plain(`${base}.title`),
      summary: plain(summary),
      // The questions after the paragraphs, so the search finds an article by them too.
      body: [...body.map(plain), ...questions.flatMap(({ q, a }) => [plainRef(q), plainRef(a)])],
      words: t.has(`${base}.words`) ? t(`${base}.words`) : undefined,
      view: { title: rich(`${base}.title`), summary: rich(summary), body: body.map(rich), questions: questions.map(({ q, a }) => ({ id: q.key, q: richRef(q), a: richRef(a) })) },
      inApp: !BROWSER_ONLY.includes(article.slug),
      related: "related" in article ? { href: sitePath(locale, article.related), label: t(RELATED[article.related].label), inApp: RELATED[article.related].inApp } : undefined,
    };
  });
  const groups = listedGroups(articles).map((key) => ({ key, label: t(`sitePages.help.groups.${key}`) }));
  return (
    <SitePage current="help" icon={icons.help} eyebrow={t("sitePages.help.eyebrow")} title={t("sitePages.help.title")} lead={rich("sitePages.help.lead")}>
      <HelpCenter articles={articles} groups={groups} contactHref={sitePath(locale, "/kontakt")} />
      <section aria-labelledby="help-more-title" className="mx-auto mt-12 grid w-full max-w-content px-5 md:mt-16 md:px-10">
        <Card tone="muted" size="lg" className="grid justify-items-start gap-3 md:p-10">
          <h2 id="help-more-title" className="text-h3 text-balance">
            {t("sitePages.help.more.title")}
          </h2>
          <p className="max-w-prose text-body text-pretty text-fg-secondary">{t("sitePages.help.more.lead")}</p>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <Link href={sitePath(locale, "/kontakt")} className={standaloneLink}>
              <Icon icon={icons.email} size="md" />
              {t("sitePages.help.more.contact")}
            </Link>
          </div>
        </Card>
      </section>
    </SitePage>
  );
}
