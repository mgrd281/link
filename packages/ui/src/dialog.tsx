"use client";

import { AlertDialog } from "radix-ui";
import { useRef, type ReactNode } from "react";

import { Button } from "./button";
import { consoleSurface } from "./lib/console-surface";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
  loading?: boolean;
  /** Keeps the confirm button disabled, e.g. until a name is typed to confirm a deletion. */
  confirmDisabled?: boolean;
  /** Content after the description, e.g. a field to type a name into (not inside the description's text). */
  children?: ReactNode;
  /** Where focus goes when the dialog opens: Cancel (the safe choice), or the first field in `children`. */
  initialFocus?: "cancel" | "first-field";
  /**
   * The creator dashboard's black and grey (ADR 0062), on the dialog and its backdrop: for a dashboard route
   * outside the dashboard's frame ("View my page", ADR 0098). Inside the frame it changes nothing; the team area
   * never passes it.
   */
  console?: boolean | undefined;
}

/** The control that opened the dialog. A menu's item is gone when the dialog closes: then it is the menu's own button. */
function openerOf(active: Element | null): HTMLElement | null {
  const menu = active?.closest("[role=menu]");
  const opener = menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : active;
  return opener instanceof HTMLElement ? opener : null;
}

/** Confirmation dialog. The only place where destructive buttons are filled (brand §7). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  destructive = true,
  loading = false,
  confirmDisabled = false,
  children,
  initialFocus = "cancel",
  console: consoleOn = false,
}: ConfirmDialogProps) {
  const content = useRef<HTMLDivElement>(null);
  // Where focus was when the dialog opened. It opens from state, not from an AlertDialog.Trigger, so
  // Radix has no trigger to give focus back to and would leave it on <body>.
  const returnTo = useRef<HTMLElement | null>(null);
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay {...consoleSurface(consoleOn)} className="layer-modal fixed inset-0 bg-scrim motion-safe:animate-fade-in" />
        <AlertDialog.Content
          {...consoleSurface(consoleOn)}
          ref={content}
          // Radix focuses Cancel unless this handler prevents it; a dialog that asks for typing starts in its field. One
          // taller than the window (a small phone, large text) starts at its top with the question in view, and focus on
          // the dialog itself: Cancel would be below the fold, and the arrow keys scroll from here.
          onOpenAutoFocus={(event) => {
            returnTo.current = openerOf(document.activeElement);
            const box = content.current;
            if (!box) return;
            const tall = box.scrollHeight > box.clientHeight;
            const field = initialFocus === "first-field" ? box.querySelector<HTMLElement>("input:not([type=hidden]):not(:disabled), textarea:not(:disabled), select:not(:disabled)") : null;
            if (!field && !tall) return;
            event.preventDefault();
            if (field) field.focus({ preventScroll: !tall });
            else box.focus({ preventScroll: true });
          }}
          // Back to the control that opened it, or to the field of a sheet that asked before discarding.
          // Not when that control is gone or sits in a dialog that is closing (the sheet was discarded):
          // then focus is left to the page and the closing sheet, which send it back where they opened from.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const element = returnTo.current;
            returnTo.current = null;
            if (!element || !element.isConnected || element === document.body || element.closest("[role=dialog][data-state=closed]")) return;
            element.focus({ preventScroll: true });
          }}
          // Never taller than the window: the rest scrolls inside, so both buttons can always be reached.
          className="layer-modal fixed inset-x-4 top-1/2 mx-auto max-h-[calc(100dvh-var(--spacing-8)-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-auto max-w-prose -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl outline-none border border-line-strong bg-surface-elevated p-6 text-fg motion-safe:animate-pop-in sm:inset-x-0 sm:w-full"
        >
          <AlertDialog.Title className="text-h3 wrap-anywhere">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-body text-fg-secondary">{description}</AlertDialog.Description>
          {children ? <div className="mt-4 grid gap-4">{children}</div> : null}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost">{cancelLabel}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant={destructive ? "destructive-solid" : "primary"} loading={loading} disabled={confirmDisabled} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
