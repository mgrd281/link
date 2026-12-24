import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { OwnDocument } from "@/components/own-document";
import { FormWaiting } from "@/features/account/auth/form-waiting";
import { LoginForm } from "@/features/account/auth/login-form";
import { fittingStart } from "@/lib/csp-areas";
import { NOINDEX } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return { title: t("meta.login"), robots: NOINDEX };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <OwnDocument fits={fittingStart("signIn")} fallback={<FormWaiting form="login" />}>
      <LoginForm />
    </OwnDocument>
  );
}
