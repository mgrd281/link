import { getTranslations } from "next-intl/server";

import { CreatorNotFoundScreen } from "./not-found-lazy";

/** An address nobody has, in `locale`: a name without a page, or a mistyped address of the site that could be a name. */
export async function MissingCreatorPage({ locale }: { locale: string }) {
  const [t, actions] = await Promise.all([getTranslations({ locale, namespace: "creator.notFound" }), getTranslations({ locale, namespace: "errors.actions" })]);
  return <CreatorNotFoundScreen title={t("title")} body={t("body")} cta={t("cta")} href={`/${locale}/signup`} home={{ label: actions("home"), href: `/${locale}` }} />;
}
