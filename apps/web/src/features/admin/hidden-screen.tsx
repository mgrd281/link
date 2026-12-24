"use client";

import { Button, Card, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Screen } from "@/features/app/plain-screen";
import { Link } from "@/i18n/navigation";

/**
 * A section this role may not see, or that does not exist here (`lead` says why), also when its address was typed in:
 * its own title, the reason and the way to the overview, never its figures as zeros.
 */
export function HiddenScreen({ title, lead }: { title: string; lead?: ReactNode }) {
  const t = useTranslations("admin.shell");
  const tCustomers = useTranslations("admin.customers");
  return (
    <Screen title={title} lead={lead ?? t("hiddenLead")}>
      <Card tone="empty" size="lg" className="grid justify-items-center gap-4 p-8 text-center">
        <Icon icon={icons.hide} size="lg" className="text-fg-tertiary" />
        <Button asChild icon={icons.back}>
          <Link href="/admin">{tCustomers("toOverview")}</Link>
        </Button>
      </Card>
    </Screen>
  );
}
