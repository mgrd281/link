import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { OwnDocument } from "@/components/own-document";
import { AuthShell } from "@/features/account/auth/auth-shell";
import { ClientMessages } from "@/i18n/client-messages-provider";
import { fittingStart } from "@/lib/csp-areas";

/** Sign-up and sign-in; their forms read the `auth` words in the browser (`CLIENT_NAMESPACES.auth`). */
export default async function AuthLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <ClientMessages group="auth">
      <AuthShell>
        <OwnDocument fits={fittingStart("signIn")}>{children}</OwnDocument>
      </AuthShell>
    </ClientMessages>
  );
}
