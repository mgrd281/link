"use client";

import { cn, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { createContext, useContext, type ReactNode } from "react";

import { Link } from "@/i18n/navigation";

/*
 * What a screen is made of without the dashboard's shell, its preview and its publishing: the team area takes `Screen`
 * and `Panel` from here, so none of that comes with a list of customers (ADR 0137). The dashboard takes them from
 * ./screen.tsx, whose `Screen` knows the shell.
 */

/**
 * Set by the shell: goes back to `target` through the browser's history when that is where the user
 * just came from (so history and Safari's swipe stay in step) and says whether it did.
 */
export const ShellBackContext = createContext<((target: string) => boolean) | null>(null);

/**
 * "‹ Start", "‹ Einstellungen": back to the parent screen. A real link (it opens in a new tab, and
 * works before scripts load); in the app it steps back through history when the parent is the
 * previous page. The name says what it does: "Zurück: Start".
 */
export function BackLink({ href, label, variant = "bar", className }: { href: string; label: string; variant?: "bar" | "toolbar"; className?: string }) {
  const t = useTranslations("app");
  const goBack = useContext(ShellBackContext);
  return (
    <Link
      href={href}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (goBack?.(href)) event.preventDefault();
      }}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 rounded-sm pe-2 text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring",
        variant === "bar" ? "h-touch-target max-w-full text-body font-semibold" : "h-control-sm shrink-0 text-small font-semibold",
        className,
      )}
    >
      <Icon icon={icons.previous} size={variant === "bar" ? "md" : "sm"} className="shrink-0" />
      <span className="sr-only">{t("back")}: </span>
      <span className="truncate">{label}</span>
    </Link>
  );
}

export interface ScreenProps {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /**
   * The live page beside the screen, from the desk breakpoint. "tablet": already from `md` (Page, Arbeiten and
   * Design), except on a window as low as a phone held sideways. Outside the shell both are the same (from `xl`).
   */
  preview?: boolean | "tablet";
  /** A wider column (Statistik, Home's two columns, Invite). */
  wide?: boolean;
  /**
   * From the laptop width (`lg`) the column takes the content width as `wide` does, while phones and
   * tablets keep the reading width. For a screen that has the room (a grid, a list, groups that stand in
   * two columns): it shares its edges with Home, and no dead gutters are left at 1920. Without it the
   * column stops at `layout.column-wide`, as a form should.
   */
  grow?: boolean;
  /** A pushed screen (a Settings pane): the desktop toolbar leads with "‹ label". */
  back?: { href: string; label: string } | undefined;
  /**
   * Something else beside the screen in place of the live page (`PreviewColumn`): the media kit's editor shows
   * its kit (ADR 0095). Inside the shell only.
   */
  previewAside?: ReactNode;
}

/**
 * Outside the shell (the team area): the title in the column, as it always was. A wide screen (lists,
 * logs, tiles) grows to `layout.content-wide` from 2xl, so its tables use the room a large screen has
 * instead of stopping at `content` with 300 px unused on each side at 1920. `aside` stands beside the
 * column: `./screen.tsx` puts the live page there.
 */
export function Screen({ title, lead, actions, children, wide = false, back, aside }: Omit<ScreenProps, "preview" | "previewAside"> & { aside?: ReactNode }) {
  return (
    <div className="flex min-w-0">
      <div className="min-w-0 flex-1">
        <div className={cn("mx-auto grid grid-cols-1 gap-6 px-4 pb-10 md:px-8", back ? "pt-3 lg:pt-6" : "pt-6 lg:pt-10", wide ? "max-w-content 2xl:max-w-content-wide" : "max-w-prose")}>
          <header className="grid grid-cols-1 gap-1">
            {/* A pushed screen (one customer): "‹ Alle Kunden" above its title, where a phone's thumb and a
                laptop's eye look for the way back; 32 px to see, 48 px to a finger. */}
            {back ? (
              <BackLink
                href={back.href}
                label={back.label}
                variant="toolbar"
                className="relative max-w-full justify-self-start before:absolute before:inset-x-0 before:-inset-y-2 pointer-fine:before:hidden"
              />
            ) : null}
            <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
              {/* A greeting names someone, and a username may be 30 letters without a break: the words break
                  anywhere rather than widen the page or run under the actions beside them (WCAG 1.4.10). On a phone the
                  lead has the whole width below title and actions (`contents` puts it into their row), and actions
                  without room beside the title take a line of their own. */}
              <div className="contents md:grid md:min-w-0 md:flex-1 md:gap-1">
                {/* Focusable by script, as in the shell: where the focus goes when what had it is gone. */}
                <h1 tabIndex={-1} className="min-w-0 grow text-h2 wrap-anywhere outline-none">
                  {title}
                </h1>
                {lead ? <div className="order-last basis-full text-small text-fg-secondary">{lead}</div> : null}
              </div>
              {actions ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
            </div>
          </header>
          {children}
        </div>
      </div>
      {aside}
    </div>
  );
}

/**
 * Independent groups that stand in two columns once the screen's column has the room for two
 * (`layout.column-wide`, a container query), as Home's cards do, and in one column below that. CSS
 * columns keep the phone's order: reading and focus run down the first column, then the second. Every
 * direct child is one group and is never split between the columns.
 */
export function ColumnGroups({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div className="-mb-6 *:mb-6 *:break-inside-avoid @column-wide:columns-2 @column-wide:gap-6">{children}</div>
    </div>
  );
}

/**
 * A card on the ground; the dashboard's basic surface. In the app shell it is a group: the group
 * fill, outlined only on wide screens (phones set it apart by the fill alone, as iOS does).
 */
export function Panel({ children, className, title, action, id }: { children: ReactNode; className?: string; title?: string; action?: ReactNode; id?: string }) {
  return (
    <section
      aria-labelledby={title && id ? id : undefined}
      // eslint-disable-next-line linkyo/no-hand-built-card -- the dashboard's own grouped surface, moved from screen.tsx (kit-exceptions.js): one component, no second card in the first load
      className={cn(
        "grid min-w-0 grid-cols-1 content-start gap-4 rounded-lg border border-line bg-surface p-4 lg:p-6",
        "group-data-[grouped]/app:bg-group max-lg:group-data-[grouped]/app:border-transparent",
        className,
      )}
    >
      {title ? (
        // The title wraps beside its action; where even its longest word has no room there, the action goes below it. A word
        // wider than the card itself (letters at twice their size) breaks.
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* With an id it is a jump target of the section panel: focusable by script, no ring of its own. */}
          <h2 id={id} tabIndex={id ? -1 : undefined} className={cn("min-w-0 grow basis-[min-content] text-title break-words", id && "outline-none")}>
            {title}
          </h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}
