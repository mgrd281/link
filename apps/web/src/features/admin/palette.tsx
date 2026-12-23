"use client";

import { CommandPalette, icons, type PaletteCommand } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { useReturnFocus } from "@/features/app/return-focus";
import { usePathname, useRouter } from "@/i18n/navigation";

/** One entry of the navigation, as this member sees it now. */
export interface Section {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
}

/** Sections also found by other words than their name (`admin.shell.words`). */
const WORDS = ["customers", "security", "creators", "team", "activity"] as const;

/**
 * The console's ⌘K: its sections, exactly those of the navigation (so rights, payments, bookings and an old database
 * are respected), the templates and the way to the creator dashboard. No customers: the kit lists every command for an
 * empty field, and people's names would be on screen unasked; their own search is one step away.
 *
 * Always mounted by the frame, so its effects outlive a close, and loaded with it: a chunk of its own spares a team
 * screen 2 KB, but splits the dialog's shared chunk and costs every screen of the creators' dashboard 0.4 KB.
 */
export function TeamPalette({ open, onOpenChange, sections }: { open: boolean; onOpenChange: (open: boolean) => void; sections: readonly Section[] }) {
  const t = useTranslations("app.palette");
  const tShell = useTranslations("admin.shell");
  const tNav = useTranslations("admin.nav");
  const router = useRouter();
  const pathname = usePathname();
  useReturnFocus(open);

  // The kit empties its field when the palette is dismissed, not when a command ran: each opening is a new one.
  const [shown, setShown] = useState({ open, times: 0 });
  if (shown.open !== open) setShown({ open, times: shown.times + (open ? 1 : 0) });

  // A command moved on: the pressed row is gone, so the focus goes to the new section. Only for a move from here.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [pathname]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const group = t("groups.screens");
    const place = ({ key, label, href, icon }: Section): PaletteCommand => {
      const words = WORDS.find((word) => word === key);
      return {
        id: key,
        label,
        group,
        icon,
        keywords: words ? [tShell(`words.${words}`)] : [],
        onSelect: () => {
          moved.current = pathname !== href;
          router.push(href);
        },
      };
    };
    return [
      ...sections.map(place),
      place({ key: "templates", label: tNav("templates"), href: "/admin/templates", icon: icons.templates }),
      place({ key: "app", label: tShell("toApp"), href: "/app", icon: icons.switchArea }),
    ];
  }, [t, tShell, tNav, sections, pathname, router]);

  return (
    <CommandPalette
      key={shown.times}
      open={open}
      onOpenChange={onOpenChange}
      commands={commands}
      label={t("label")}
      placeholder={tShell("findPlaceholder")}
      emptyLabel={t("empty")}
      resultsLabel={(count) => t("results", { count })}
    />
  );
}
