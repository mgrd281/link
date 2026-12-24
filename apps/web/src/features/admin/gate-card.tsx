"use client";

import { Button, Card, Icon, icons, LogoSymbol } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, type ReactNode } from "react";

/**
 * A card in front of the team area: the team code (demo), no access, the second step. With `id` its heading takes
 * focus from code (`id`) and its text can describe a field (`<id>-lead`).
 */
export function GateCard({ icon, title, lead, id, children }: { icon: LucideIcon; title: string; lead: ReactNode; id?: string | undefined; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-10 text-fg">
      <Card size="lg" className="grid w-full max-w-preview grid-cols-1 gap-6 md:p-8">
        <div className="flex items-center gap-3">
          <LogoSymbol className="size-control-lg" />
          <span className="grid size-control-lg place-items-center rounded-lg bg-selected text-selected-fg">
            <Icon icon={icon} size="md" />
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2">
          <h1 className="text-h2 outline-none" {...(id ? { id, tabIndex: -1 } : {})}>
            {title}
          </h1>
          <div className="text-body wrap-anywhere text-fg-secondary" {...(id ? { id: `${id}-lead` } : {})}>
            {lead}
          </div>
        </div>
        {children}
      </Card>
    </main>
  );
}

/**
 * Who is here could not be read (the account, the team): that is no "signed out" and no "no access". The heading takes
 * the focus as on every card in front of the console, so it needs no alert; a second failure leaves card and focus as
 * they are.
 */
export function UnreadCard({ busy, onRetry, children }: { busy: boolean; onRetry: () => void; children?: ReactNode }) {
  const t = useTranslations("app.crash");
  const id = useId();
  useEffect(() => {
    document.getElementById(id)?.focus();
  }, [id]);
  return (
    <GateCard id={id} icon={icons.error} title={t("title")} lead={t("body")}>
      <div data-load-failed className="flex flex-wrap gap-2">
        <Button variant="primary" size="lg" icon={icons.refresh} loading={busy} onClick={onRetry}>
          {t("retry")}
        </Button>
        {children}
      </div>
    </GateCard>
  );
}
