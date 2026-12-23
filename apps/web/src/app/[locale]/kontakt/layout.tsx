import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { contactFormOpen } from "@/features/contact/open";
import { ClientMessages } from "@/i18n/client-messages-provider";

/** The contact form reads the `contact` words in the browser (`CLIENT_NAMESPACES.contact`); without it the page carries none. */
export default async function ContactLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return contactFormOpen() ? <ClientMessages group="contact">{children}</ClientMessages> : children;
}
