import { Skeleton } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { legalLinksVisible } from "@/features/legal/company";

import { AuthHeading } from "./auth-heading";

/**
 * What stands in the place of the sign-in or sign-up form while the page loads itself anew (components/own-document.tsx):
 * its title, and the field and the button as blocks, so on a slow line nobody looks at an empty page. It is exactly as
 * high as the form, in every language: the lines below the button are there, unseen. Drawn on the server, with no code of
 * its own in the browser.
 */
export function FormWaiting({ form }: { form: "login" | "signup" }) {
  const t = useTranslations("auth");
  const signup = form === "signup";
  // As bold as the links they are in the form, so the sentence takes as many lines.
  const legal = (words: ReactNode) => (legalLinksVisible ? <span className="font-semibold">{words}</span> : words);
  return (
    <>
      <AuthHeading title={t(signup ? "signup.title" : "login.title")} lead={t(signup ? "signup.lead" : "login.lead")} />
      <div className="grid grid-cols-1 gap-4">
        <Skeleton className="h-control-xl rounded-lg" />
        <Skeleton className="h-control-xl rounded-full" />
        {signup ? <p className="invisible text-caption text-pretty">{t.rich("signup.terms", { terms: legal, privacy: legal })}</p> : null}
        <span role="status" className="sr-only">
          {t("loading")}
        </span>
      </div>
      <p className="invisible text-center text-small">
        {t(signup ? "signup.haveAccount" : "login.noAccount")} <span className="-mx-2 inline-flex min-h-touch-target items-center px-2 font-semibold">{t(signup ? "signup.login" : "login.signup")}</span>
      </p>
    </>
  );
}
