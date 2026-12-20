"use client";

import { tokens } from "@linkyo/tokens";
import type { LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Fragment, type ReactNode } from "react";

import { Icon } from "./icon";
import { cn } from "./lib/cn";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  destructive?: boolean;
  /** What the item does. An item with an `href` is a link instead and may leave this out. */
  onSelect?: (() => void) | undefined;
  /** A link: a plain navigation that loads nothing before the tap (an add-to-calendar address, a file). */
  href?: string | undefined;
  /** Opens the link in a new tab, without telling the other site where it came from. */
  external?: boolean | undefined;
}

export interface MenuProps {
  trigger: ReactNode;
  items: readonly MenuItem[];
  align?: "start" | "end";
  /**
   * "creator": on a creator's page, in the creator's roles (ADR 0127). The list then opens in place instead of at the
   * end of the document, so it keeps the theme its page sets on the creator root.
   */
  tone?: "default" | "creator" | undefined;
}

/**
 * A dropdown menu. With a mouse the rows stay compact; on touch screens they grow to a 48 px target
 * with body text, as in an iOS context menu, and keyboard hints are left out (a phone has no ⌥ key).
 * A destructive item is set apart by a separator, so it is not tapped by mistake.
 * It opens from its trigger and fades out quickly when closed; while it fades, it takes no clicks.
 * An item is an action (`onSelect`) or a link (`href`).
 */
export function Menu({ trigger, items, align = "end", tone = "default" }: MenuProps) {
  const firstDestructive = items.findIndex((item) => item.destructive);
  const creator = tone === "creator";
  const content = (
    <DropdownMenu.Content
      align={align}
      sideOffset={tokens.spacing["1"]}
      collisionPadding={tokens.spacing["2"]}
      className={cn(
        "layer-popover min-w-menu origin-(--radix-dropdown-menu-content-transform-origin) p-1",
        creator ? "rounded-creator-card border border-creator-line-strong bg-creator-surface text-creator-fg" : "rounded-md border border-line-strong bg-surface-elevated text-fg",
        "motion-safe:animate-pop-in",
        // The duration shares the fade's variants, so it is emitted after the animation shorthand and wins.
        "data-[state=closed]:pointer-events-none data-[state=closed]:motion-safe:animate-fade-out data-[state=closed]:motion-safe:[animation-duration:var(--duration-micro)]",
      )}
    >
      {items.map((item, index) => {
        const row = cn(
          "flex h-control-sm pointer-coarse:h-control-lg cursor-default select-none items-center gap-2 pointer-coarse:gap-3 px-2 pointer-coarse:px-3 text-small pointer-coarse:text-body outline-none",
          creator ? "rounded-creator-button [--color-focus:var(--color-creator-fg)]" : "rounded-sm",
          "focus-visible:focus-field",
          item.destructive
            ? creator
              ? "data-highlighted:bg-creator-surface-2"
              : "text-danger-strong data-highlighted:bg-danger-subtle"
            : creator
              ? "data-highlighted:bg-creator-surface-2"
              : "data-highlighted:bg-selected data-highlighted:text-selected-fg",
        );
        const inner = (
          <>
            {item.icon ? <Icon icon={item.icon} size="sm" /> : null}
            <span className="flex-1">{item.label}</span>
            {/* Shortcuts read left to right in every language ("⌥↑", not "↑⌥" in Arabic). */}
            {item.shortcut ? (
              <span dir="ltr" className={cn("hidden text-caption pointer-fine:inline", creator ? "text-creator-fg-muted" : "text-fg-tertiary")}>
                {item.shortcut}
              </span>
            ) : null}
          </>
        );
        return (
          <Fragment key={item.label}>
            {index === firstDestructive && index > 0 ? <DropdownMenu.Separator className={cn("my-1 border-t", creator ? "border-creator-line" : "border-line")} /> : null}
            {item.href !== undefined ? (
              <DropdownMenu.Item asChild onSelect={item.onSelect} className={row}>
                <a href={item.href} {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {inner}
                </a>
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item onSelect={item.onSelect} className={row}>
                {inner}
              </DropdownMenu.Item>
            )}
          </Fragment>
        );
      })}
    </DropdownMenu.Content>
  );
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      {creator ? content : <DropdownMenu.Portal>{content}</DropdownMenu.Portal>}
    </DropdownMenu.Root>
  );
}
