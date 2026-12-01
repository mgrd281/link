import { cx } from "./cx";

/**
 * The privacy notice's class lists (`./privacy.tsx`), joined where the page is rendered and handed to the island
 * (`./privacy-notice.tsx`), so the visitor's browser carries no class list of its own (ADR 0008).
 */

/**
 * The settings layer: the sheet on the creator's surface, each category card on the page's own
 * background. The theme engine guarantees the switch's track (line-strong off, accent on) 3:1 against
 * `bg` (WCAG 1.4.11), not against `surface-2`, where it fell to about 2.6:1.
 */
export const SETTINGS_SHEET_BG = "bg-creator-surface";
export const SETTINGS_CARD_BG = "bg-creator-bg";

/**
 * The bar's buttons: one control row, small type on phones so the three controls fit one line; a
 * label that still does not fit (a narrow phone, a wide face) wraps inside its button instead of
 * pushing the bar wider. Touch grows the tap area to the touch target.
 */
const BAR_BUTTON = [
  "relative inline-flex h-control-md min-w-0 items-center justify-center gap-2 rounded-creator-button px-3 text-center text-caption leading-tight font-semibold text-balance",
  "transition-[scale,background-color,color] duration-micro focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none",
  "before:absolute before:inset-0",
] as const;
/** Touch grows each button's target by 2 px around it (the bordered one by its border too, below). */
const BAR_TOUCH = "pointer-coarse:before:-inset-0.5";
const BAR_WIDE = "@prose:px-4 @prose:text-small";
export const barButton = cx(...BAR_BUTTON, BAR_TOUCH, BAR_WIDE);
/**
 * "Always ask" and "Allow YouTube" (audit item 49): one look for both, outlined in line-strong (3:1 against
 * the bar's surface, `auditPalette`) with no fill, so neither choice is pushed and neither looks like the
 * page's own filled action (Shop). The border is outside the extension's box, so the extension reaches 3 px.
 */
export const choiceButton = cx(
  ...BAR_BUTTON,
  BAR_WIDE,
  "border border-creator-line-strong text-creator-fg hover:bg-creator-surface-2 pointer-coarse:before:-inset-[calc(var(--spacing-0_5)_+_var(--border-width-hairline))]",
);
export const manageButton = cx(barButton, "me-auto shrink-0 text-creator-fg-muted hover:text-creator-fg @max-prose:w-control-md @max-prose:px-0 @column-wide:me-0");
const sheetButton =
  "min-h-control-lg w-full rounded-creator-button px-4 py-2 text-body font-semibold leading-tight text-balance transition-[scale,background-color] duration-micro focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none";
export const saveButton = cx(sheetButton, "bg-creator-accent text-creator-accent-fg");
export const settingsSheet = cx("layer-overlay fixed inset-x-0 bottom-0 max-h-dvh overflow-y-auto overscroll-contain border-t border-creator-line text-creator-fg", SETTINGS_SHEET_BG);
export const settingsCard = cx("flex items-start gap-3 rounded-creator-card p-3", SETTINGS_CARD_BG);
export const noticeBar = cx(
  // It fades in where it stays (audit item 49): no slide; with reduced motion it is simply there.
  "layer-overlay fixed inset-x-0 bottom-0 border-t border-creator-line bg-creator-surface pb-[env(safe-area-inset-bottom)] text-creator-fg motion-safe:animate-fade-in",
  // Above the Linkyo bar while it is shown: its pill, the pill's padding and border, its own padding.
  "transition-[bottom] duration-standard ease-standard motion-reduce:transition-none",
  "[[data-shown]~&]:bottom-[calc(var(--spacing-control-md)+2*var(--spacing-1)+2*var(--border-width-hairline)+max(var(--spacing-3),env(safe-area-inset-bottom)))] [[data-shown]~&]:pb-0",
);

/** What the island draws with: the bar, its buttons, and the settings sheet with its cards and its button. */
export const noticeClasses = {
  bar: noticeBar,
  manage: manageButton,
  choice: choiceButton,
  sheet: settingsSheet,
  card: settingsCard,
  save: saveButton,
} as const;
