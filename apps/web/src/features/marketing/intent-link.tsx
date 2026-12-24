"use client";

import { useState, type ComponentProps } from "react";

import { Link } from "@/i18n/navigation";

/**
 * A link whose page is fetched ahead once somebody is about to open it: the pointer is over it, a finger is on it, or it
 * has the focus. Never because it is on the screen (ADR 0137). It looks and works like `Link`, whose `prefetch={false}`
 * would not fetch under the pointer either; its default fetches at once, because by then the link is in view.
 */
export function IntentLink({ onMouseEnter, onFocus, onTouchStart, ...props }: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [meant, setMeant] = useState(false);
  return (
    <Link
      {...props}
      prefetch={meant ? null : false}
      onMouseEnter={(event) => {
        setMeant(true);
        onMouseEnter?.(event);
      }}
      onFocus={(event) => {
        setMeant(true);
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        setMeant(true);
        onTouchStart?.(event);
      }}
    />
  );
}
