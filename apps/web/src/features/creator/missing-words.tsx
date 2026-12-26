import { getTranslations } from "next-intl/server";

import { NotFoundFrame } from "./not-found-frame";

/**
 * What the server's HTML says at an address nobody has, until the page itself is drawn (`not-found.tsx`): the same
 * sentences in the same place, with the room of the logo and the buttons kept free, so nothing moves when they come.
 * Server only, with no client component in it: the logo and the button are browser code, and named in the page's own
 * file they would come with every creator page (ADR 0008's page budget). Without scripts there is a plain way home.
 */
export async function MissingCreatorWords({ locale }: { locale: string }) {
  const [t, actions] = await Promise.all([getTranslations({ locale, namespace: "creator.notFound" }), getTranslations({ locale, namespace: "errors.actions" })]);
  return (
    <NotFoundFrame
      logo={<span className="h-8" />}
      title={t("title")}
      body={t("body")}
      actions={
        <>
          <span className="h-control-xl">
            <noscript>
              <a href={`/${locale}`} className="font-semibold text-link hover:text-fg">
                {actions("home")}
              </a>
            </noscript>
          </span>
          <span className="h-control-xl" />
        </>
      }
    />
  );
}
