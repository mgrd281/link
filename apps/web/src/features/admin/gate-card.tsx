"use client";

import { Icon, LogoSymbol } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A card in front of the team area: the team code (demo), no access, the second step. With `id` its heading takes
 * focus from code (`id`) and its text can describe a field (`<id>-lead`).
 */
export function GateCard({ icon, title, lead, id, children }: { icon: LucideIcon; title: string; lead: ReactNode; id?: string | undefined; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-10 text-fg">
      <div className="grid w-full max-w-preview grid-cols-1 gap-6 rounded-xl border border-line bg-surface p-6 md:p-8">
        <div className="flex items-center gap-3">
          <LogoSymbol className="size-control-lg" />
          <span className="grid size-control-lg place-items-center rounded-lg bg-selected text-selected-fg">
            <Icon icon={icon} size="md" />
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2">
          <h1 className="text-h2 tracking-tight outline-none" {...(id ? { id, tabIndex: -1 } : {})}>
            {title}
          </h1>
          <div className="text-body text-fg-secondary" {...(id ? { id: `${id}-lead` } : {})}>
            {lead}
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}
