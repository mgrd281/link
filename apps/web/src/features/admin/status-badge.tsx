"use client";

import { Badge } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import type { CreatorRow } from "./data";

/** Where a prepared page stands: the same words and colours in the list, the editor and its Settings. */
export function StatusBadge({ status }: { status: CreatorRow["status"] }) {
  const t = useTranslations("admin.status");
  return (
    <Badge size="sm" tone={status === "published" ? "success" : status === "ready" ? "primary" : "neutral"} dot>
      {t(status)}
    </Badge>
  );
}
