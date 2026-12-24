"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import type { NewPageSheetProps } from "./new-page-sheet";

/*
 * The form for a new page and what writes one come in their own file, loaded when "Neue Seite" is first pressed: most
 * visits to the list open a page that is there (ADR 0008).
 */
const Body = dynamic(() => import("./new-page-sheet").then((module) => module.NewPageSheet), { ssr: false });

/** The sheet (`./new-page-sheet.tsx`). Once opened it stays, so closing it is animated too. */
export function NewPageSheet(props: NewPageSheetProps) {
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  return opened ? <Body {...props} /> : null;
}
