"use client";

import { useLocale } from "next-intl";
import type { ComponentProps } from "react";

/**
 * A link inside the site that loads its page as a new document, where `Link` (i18n/navigation) keeps the one that is there.
 * A document keeps the policy it was loaded with (lib/csp.ts), so this is the way between pages whose policies do not fit:
 * out of the booking flow, and from the dashboard into the team area and to the checkout. There it also leaves while the
 * dashboard still stands: the browser asks about words that are not saved yet. `href` is written without its language.
 */
export function DocumentLink({ href, children, ...rest }: Omit<ComponentProps<"a">, "href"> & { href: string }) {
  return (
    <a href={`/${useLocale()}${href === "/" ? "" : href}`} {...rest}>
      {children}
    </a>
  );
}
