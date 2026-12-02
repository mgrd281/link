"use client";

import { hasImage, normalizeUrl } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import { Button, cn, Icon, IconButton, Switch, TextField, type TextFieldProps } from "@linkyo/ui";
import { ArrowDown, ArrowUp, ChevronDown, CircleAlert, ImagePlus, Link2, Plus, Trash2 } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from "react";

import { remoteImageProps, resolveMedia } from "@/features/directions/shared/media";

import { ImageError, pickFiles, prepareAndStore, storedImage, type ImageKind } from "./images";
import { useMediaOwner } from "./media-owner";
import { afterRemove, focusAfterRemove, mapOpen, openItems, shiftOpen, syncFold, toggleOpen, type FoldState } from "./repeater-fold";

import { haptic } from "@/lib/haptics";

/** A form section with a small heading (forms read top to bottom, one column — brand §5). */
export function FormSection({ title, description, children, className }: { title?: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn("grid min-w-0 grid-cols-1 gap-4", className)}>
      {title ? (
        <legend className="mb-4 grid gap-1">
          <span className="text-body font-semibold">{title}</span>
          {description ? <span className="text-small text-fg-secondary">{description}</span> : null}
        </legend>
      ) : null}
      {children}
    </fieldset>
  );
}

type TextProps = Omit<TextFieldProps, "value" | "onChange"> & { value: string; onValue: (value: string) => void };

/**
 * Dashboard fields are outlined (a 3:1 frame, WCAG 1.4.11), 48 px on touch screens and 40 px with a
 * mouse on wide screens, with 16 px text so iOS does not zoom in. Their message is a polite live
 * region from the start, so an error that appears later is read out. Callers can still ask for another look.
 */
export function TextInput({ value, onValue, variant = "outline", size = "auto", live = true, ...props }: TextProps) {
  return <TextField {...props} variant={variant} size={size} live={live} value={value} onChange={(event) => onValue(event.target.value)} />;
}

/** URLs: typed with or without https://, cleaned up when the field is left. */
export function UrlInput({ value, onValue, variant = "outline", size = "auto", live = true, onBlur, ...props }: TextProps) {
  return (
    <TextField
      icon={Link2}
      {...props}
      variant={variant}
      size={size}
      live={live}
      ltr
      type="url"
      inputMode="url"
      autoCapitalize="none"
      spellCheck={false}
      placeholder={props.placeholder ?? "https://"}
      value={value}
      onChange={(event) => onValue(event.target.value)}
      onBlur={(event) => {
        const trimmed = value.trim();
        if (trimmed && !/^(?:https?|mailto|tel):/i.test(trimmed)) {
          const url = normalizeUrl(trimmed);
          if (url) onValue(url.toString());
        }
        onBlur?.(event);
      }}
    />
  );
}

/** Rows a text area shows: what is written plus an empty line, between `rows` and eight (then it scrolls). */
const MAX_ROWS = 8;

export function TextArea({
  label,
  value,
  onValue,
  max,
  hint,
  error,
  live = true,
  rows = 3,
  count = false,
  mono = false,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "className"> & {
  label: string;
  value: string;
  onValue: (value: string) => void;
  max: number;
  hint?: string | undefined;
  error?: string | undefined;
  /** Keep the message mounted (a polite live region) even with no hint or error, as `TextField` does. */
  live?: boolean | undefined;
  /** Show the count from the first character, where the limit is part of the task ("in one sentence"). */
  count?: boolean | undefined;
  /** Code: the monospace face, left to right in every language, no wrapping of long lines. */
  mono?: boolean | undefined;
}) {
  const t = useTranslations("app.form");
  const id = useId();
  const messageId = `${id}-message`;
  const hasMessage = live || hint !== undefined || error !== undefined;
  const lines = value.split("\n").length;
  const full = value.length >= max;
  return (
    <div className="grid grid-cols-1 gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-small text-fg">
          {label}
        </label>
        {/* The count only shows near the limit; the limit itself is read out below. */}
        {value.length >= max * 0.8 || (count && value.length > 0) ? (
          <span className={cn("text-caption tabular-nums", full ? "text-danger-strong" : "text-fg-tertiary")} aria-hidden>
            {value.length}/{max}
          </span>
        ) : null}
      </div>
      <textarea
        id={id}
        rows={Math.min(MAX_ROWS, Math.max(rows, lines + 1))}
        value={value}
        maxLength={max}
        onChange={(event) => onValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={hasMessage ? messageId : undefined}
        // Text runs in its own direction (a German bio on an Arabic page reads left to right); an empty
        // field follows the page, so the placeholder and the caret start on the page's side.
        dir={mono ? "ltr" : value ? "auto" : undefined}
        wrap={mono ? "off" : undefined}
        spellCheck={mono ? false : undefined}
        className={cn(
          // Outlined like the text fields above it (see TextInput); it grows with its text instead of a resize handle.
          "resize-none rounded-md border px-4 py-3 text-start text-body text-fg outline-none transition-[border-color,background-color] duration-micro ease-standard lg:pointer-fine:px-3 lg:pointer-fine:py-2",
          mono && "font-mono text-small",
          "focus-visible:focus-field placeholder:text-fg-tertiary",
          error
            ? "border-danger-strong bg-danger-subtle focus-visible:border-danger-strong [--color-focus:var(--color-danger-strong)]"
            : "border-line-input bg-surface-elevated hover:border-fg-tertiary focus-visible:border-focus",
        )}
        {...props}
      />
      {hasMessage ? (
        <div id={messageId} aria-live="polite" className="text-small empty:-mt-2">
          {error ? (
            <span className="flex items-start gap-2 text-danger-strong">
              <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
              {error}
            </span>
          ) : hint ? (
            <span className="block font-regular text-fg-secondary">{hint}</span>
          ) : null}
          {full ? <span className="sr-only">{t("limit")}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  onValue,
  options,
  className,
  error,
}: {
  label: string;
  value: T;
  onValue: (value: T) => void;
  options: readonly { value: T; label: string }[];
  className?: string | undefined;
  /** Said under the field, as a text field's (a choice still to make). */
  error?: string | undefined;
}) {
  const id = useId();
  const messageId = `${id}-message`;
  return (
    <div className={cn("grid grid-cols-1 gap-2", className)}>
      <label htmlFor={id} className="text-small text-fg">
        {label}
      </label>
      {/* The real select (the system's own list on iOS and macOS), framed like a text field, with our chevron. */}
      <div className="relative grid">
        <select
          id={id}
          value={value}
          onChange={(event) => onValue(event.target.value as T)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          className={cn(
            "h-control-lg min-w-0 appearance-none rounded-md border ps-4 pe-10 text-body text-fg outline-none transition-[border-color,background-color] duration-micro ease-standard focus-visible:focus-field lg:pointer-fine:h-control-md lg:pointer-fine:ps-3",
            error
              ? "border-danger-strong bg-danger-subtle focus-visible:border-danger-strong [--color-focus:var(--color-danger-strong)]"
              : "border-line-input bg-surface-elevated hover:border-fg-tertiary focus-visible:border-focus",
          )}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon icon={ChevronDown} size="sm" className="pointer-events-none absolute inset-y-0 end-3 my-auto text-fg-tertiary" />
      </div>
      {error ? (
        <p id={messageId} className="flex items-start gap-2 text-small text-danger-strong">
          <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  onChecked,
  disabled = false,
}: {
  label: string;
  description?: string | undefined;
  checked: boolean;
  onChecked: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border border-line bg-surface p-3">
      <label htmlFor={id} className="grid grid-cols-1 gap-0.5">
        <span className="text-small font-medium">{label}</span>
        {description ? <span className="text-caption text-fg-secondary">{description}</span> : null}
      </label>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(value) => {
          haptic();
          onChecked(value);
        }}
        disabled={disabled}
      />
    </div>
  );
}

/** A picture as a page keeps it: address, description, focal point, tone and measured size. */
export interface ImageValue {
  src: string;
  alt: string;
  tone?: "light" | "dark" | undefined;
  focal?: [number, number] | undefined;
  w?: number | undefined;
  h?: number | undefined;
}

/**
 * Pick → resize in the browser → preview. Shows a calm tile when there is no picture yet. A new
 * picture keeps its measured size (`w`/`h`), so pages can reserve its space; its focal point starts
 * over (it belonged to the picture before).
 */
export function ImageInput({
  label,
  image,
  onImage,
  kind = "photo",
  shape = "square",
  withAlt = true,
  error,
  hint,
  altId,
  altLabel,
  altHint,
}: {
  label: string;
  image: ImageValue | undefined;
  onImage: (image: ImageValue | undefined) => void;
  kind?: ImageKind;
  shape?: "square" | "round" | "wide";
  withAlt?: boolean;
  error?: string | undefined;
  hint?: string | undefined;
  /** The description field's id, for a form that leads the owner to it ("describe your picture"). */
  altId?: string | undefined;
  /** The description field's own words, where the form says more than "Image description". */
  altLabel?: string | undefined;
  altHint?: string | undefined;
}) {
  const t = useTranslations("app.form");
  const [busy, setBusy] = useState(false);
  // A picture that could not be used (wrong type, too big): said under the field, where it was chosen.
  const [problem, setProblem] = useState<ImageError["reason"] | "decode" | null>(null);
  const present = hasImage(image);
  const owner = useMediaOwner();
  const choose = async () => {
    const [file] = await pickFiles();
    if (!file) return;
    setBusy(true);
    try {
      const prepared = await prepareAndStore(file, kind, owner);
      setProblem(null);
      onImage(storedImage(prepared, image?.alt ?? ""));
    } catch (reason) {
      setProblem(reason instanceof ImageError ? reason.reason : "decode");
    } finally {
      setBusy(false);
    }
  };
  const resolved = present ? resolveMedia(image.src) : null;
  const messageId = useId();
  const message = problem ? t(`imageErrors.${problem}`) : error;
  return (
    <div className="grid grid-cols-1 gap-3">
      <p className="text-small text-fg">{label}</p>
      <div className="flex items-center gap-4">
        {/* The picture itself is a big target for a tap or a click, as in iOS Contacts' "Add Photo". The
            button beside it is the one control for the keyboard and screen readers, and says what it does. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={() => void choose()}
          disabled={busy}
          className={cn(
            "relative grid shrink-0 place-items-center overflow-hidden border border-line bg-canvas-muted text-fg-tertiary",
            "transition-[background-color,scale] duration-micro ease-standard hover:bg-hover active:scale-pressed motion-reduce:active:scale-none disabled:pointer-events-none",
            shape === "round" ? "size-avatar-xl rounded-full" : shape === "wide" ? "aspect-video w-32 rounded-md" : "size-avatar-xl rounded-md",
            message && "border-danger-strong",
          )}
        >
          {resolved ? <Image src={resolved} alt="" fill sizes="10vw" className={kind === "logo" ? "object-contain p-2" : "object-cover"} {...remoteImageProps(resolved)} /> : <Icon icon={ImagePlus} size="lg" />}
        </button>
        <div className="flex flex-wrap gap-2">
          {/* The visible word ("Upload") starts the name ("Upload Profile photo"), so voice control finds it. */}
          <Button
            variant="tinted"
            size="sm"
            icon={ImagePlus}
            loading={busy}
            onClick={() => void choose()}
            aria-label={present ? t("replaceNamed", { label }) : t("uploadNamed", { label })}
            aria-describedby={message ? messageId : undefined}
          >
            {present ? t("replace") : t("upload")}
          </Button>
          {present ? (
            <Button
              size="sm"
              variant="destructive"
              icon={Trash2}
              onClick={() => {
                setProblem(null);
                onImage(undefined);
              }}
            >
              {t("removeImage")}
            </Button>
          ) : null}
        </div>
      </div>
      {hint ? <p className="text-small font-regular text-fg-secondary">{hint}</p> : null}
      {message ? (
        <p key={problem ? "problem" : "error"} id={messageId} role={problem ? "alert" : undefined} className="flex items-start gap-2 text-small text-danger-strong">
          <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
          {message}
        </p>
      ) : null}
      {withAlt && present ? (
        <TextInput id={altId} label={altLabel ?? t("alt")} hint={altHint ?? t("altHint")} value={image.alt} onValue={(alt) => onImage({ ...image, alt })} maxLength={300} />
      ) : null}
    </div>
  );
}

/**
 * A folded list's rows (ADR 0096, opt-in through `Repeater`'s `fold`): from `from` items each item is a row
 * with its name and only a few show their fields, so 100 shows are not 40,000 px of sheet and 700 inputs.
 */
export interface RepeaterFold<T> {
  /** From this many items, items show as rows and only some are open (6, `FOLD_FROM` in repeater-fold.ts). */
  from: number;
  /**
   * A second line in a folded row ("Sat, 3 Jul 2027 · 20:00 · Leipzig"), or null. Mostly a string; a part the
   * creator typed in another script (a ticket's address on an Arabic page) may come isolated in a `<bdi>`.
   */
  detail?: (item: T, index: number) => ReactNode;
  /** A small picture at the row's start (the gallery). */
  thumb?: (item: T) => ReactNode;
  /** What is wrong with an item, in a few words ("Date and city missing"), or null. */
  problem?: (index: number) => string | null;
  /**
   * The form's failed saves (`editor.failedSaves`, passed to BlockForm as `attempt`): when it grows, the first item
   * with a problem opens and stays open.
   */
  attempt?: number;
  /**
   * Opens one item and puts focus in its first field, once for each new `seq` (the gallery's "Add descriptions"
   * opens the first photo without one, at its description).
   */
  show?: { index: number; seq: number } | undefined;
}

/** Where focus goes once the list has its new items: the added item's first field, a row after a removal, the moved row's arrow, an opened row. */
type FocusRequest =
  | { kind: "add"; index: number }
  | { kind: "remove"; index: number | null }
  | { kind: "move"; index: number; arrow: "up" | "down" }
  | { kind: "open"; index: number };

const noProblem = () => null;

/** An item's first field: where focus goes when an item opens for the creator to fill in. */
const FIRST_FIELD = "input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled)";

/** The controls in a row's header, in their order: the toggle (folded lists only), up, down, remove. */
function rowControls(row: Element | null | undefined) {
  const buttons = Array.from(row?.firstElementChild?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? []);
  const [remove, down, up] = buttons.slice(-3).reverse();
  return { toggle: buttons.length > 3 ? buttons[0] : undefined, up, down, remove };
}

const usable = (button: HTMLButtonElement | undefined): button is HTMLButtonElement => button !== undefined && !button.disabled;

/** Brings a row or field into view without jumping when motion is reduced. */
function reveal(element: Element) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
}

/**
 * Repeating items (shows, platform links, partners): add, reorder, remove — each with a clear name.
 *
 * `fold` (the gallery and the events editor): from `fold.from` items each item is one toggle row (name, a second
 * line, a problem line while folded) with up, down and remove; only the item the creator opened, the one just
 * added and the first one with a problem at the last failed save show their fields (the others are not mounted).
 * Focus follows the work: after Add the new item's first field, after a removal the next row's toggle (the
 * previous one for the last row), after a move the moved row's arrow, and `fold.show` opens one item at its first
 * field. Below `fold.from` the markup is as without `fold`. `limitNote` is said in place of the Add button once the
 * list is full.
 */
export function Repeater<T>({
  items,
  onItems,
  render,
  make,
  itemLabel,
  addLabel,
  max,
  min = 0,
  fold,
  limitNote,
}: {
  items: T[];
  onItems: (items: T[]) => void;
  render: (item: T, update: (item: T) => void, index: number) => ReactNode;
  make: () => T;
  itemLabel: (item: T, index: number) => string;
  addLabel: string;
  max: number;
  min?: number;
  fold?: RepeaterFold<T> | undefined;
  /** Said instead of the Add button once `items.length >= max` (and max > 0). */
  limitNote?: string | undefined;
}) {
  const t = useTranslations("app.form");
  const list = useRef<HTMLOListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<FocusRequest | null>(null);
  const attempt = fold?.attempt ?? 0;
  const [state, setState] = useState<FoldState<T>>(() => ({ items, opened: null, added: null, revealed: null, attempt }));
  // The list may change from outside (Sort by date) and a failed save may reveal an item: both are taken in while
  // rendering, so the revealed item's fields are on the page when the editor focuses the first field to fix.
  const synced = fold ? syncFold(state, items, attempt, fold.problem ?? noProblem) : state;
  if (synced !== state) setState(synced);
  // The form asks for one item to open at its first field ("Add descriptions"): taken in while rendering too, and
  // focused once its fields are on the page.
  const show = fold?.show;
  const [shown, setShown] = useState<{ index: number; seq: number } | null>(null);
  if (show && show.seq !== shown?.seq) {
    setShown(show);
    setState((current) => ({ ...current, opened: show.index }));
  }
  const focusedShow = useRef<number | null>(null);
  const folded = fold !== undefined && items.length >= fold.from;
  const open = fold ? openItems({ count: items.length, from: fold.from, opened: synced.opened, added: synced.added, revealed: synced.revealed }) : null;

  // Focus moves once the new list is on the page (lists with a fold only; the others keep today's behaviour).
  useEffect(() => {
    const request = focusNext.current;
    if (!request) return;
    focusNext.current = null;
    const rows = list.current?.children;
    if (request.kind === "add") {
      const field = rows?.[request.index]?.querySelector<HTMLElement>(FIRST_FIELD);
      if (!field) return;
      field.focus({ preventScroll: true });
      reveal(field);
    } else if (request.kind === "remove") {
      const controls = rowControls(request.index === null ? null : rows?.[request.index]);
      const target = [controls.toggle, controls.remove, controls.up, controls.down].find(usable) ?? addButton.current;
      target?.focus();
    } else if (request.kind === "move") {
      const controls = rowControls(rows?.[request.index]);
      const pressed = request.arrow === "up" ? controls.up : controls.down;
      const other = request.arrow === "up" ? controls.down : controls.up;
      (usable(pressed) ? pressed : other)?.focus();
    } else {
      // Opening a row folds the one opened before, which can move this row up and out of view.
      const header = rows?.[request.index]?.firstElementChild;
      if (header) reveal(header);
    }
  });
  useEffect(() => {
    if (!shown || shown.seq === focusedShow.current) return;
    focusedShow.current = shown.seq;
    const field = list.current?.children[shown.index]?.querySelector<HTMLElement>(FIRST_FIELD);
    if (!field) return;
    field.focus({ preventScroll: true });
    reveal(field);
  }, [shown]);

  /** A change the list makes itself: its open items move with it, and focus goes where `request` says. */
  const change = (next: T[], moveOpen: ((open: number | null) => number | null) | null, request: FocusRequest | null, added: number | null = null) => {
    if (fold) {
      setState((current) => {
        const moved = moveOpen ? mapOpen(current, moveOpen) : current;
        return { ...moved, items: next, added: added ?? moved.added };
      });
      focusNext.current = request;
    }
    onItems(next);
  };
  const move = (index: number, delta: number) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    const to = index + delta;
    next.splice(to, 0, item);
    change(next, (current) => shiftOpen(current, index, to), { kind: "move", index: to, arrow: delta < 0 ? "up" : "down" });
  };
  const remove = (index: number) =>
    change(
      items.filter((_, i) => i !== index),
      (current) => afterRemove(current, index),
      { kind: "remove", index: focusAfterRemove(items.length, index) },
    );
  const add = () => change([...items, make()], null, { kind: "add", index: items.length }, items.length);
  const toggle = (index: number, isOpen: boolean) => {
    setState((current) => toggleOpen(current, index, isOpen));
    if (!isOpen) focusNext.current = { kind: "open", index };
  };

  return (
    <div className="grid grid-cols-1 gap-3">
      <ol ref={list} className="grid grid-cols-1 gap-3">
        {items.map((item, index) => {
          const name = itemLabel(item, index);
          const update = (next: T) => onItems(items.map((candidate, i) => (i === index ? next : candidate)));
          if (!folded) {
            return (
              <li key={index} className="grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-4">
                <div className="flex items-center gap-1">
                  <p className="min-w-0 flex-1 truncate text-small font-semibold">{name}</p>
                  <IconButton icon={ArrowUp} size="sm" label={t("moveUp", { name })} disabled={index === 0} onClick={() => move(index, -1)} />
                  <IconButton icon={ArrowDown} size="sm" label={t("moveDown", { name })} disabled={index === items.length - 1} onClick={() => move(index, 1)} />
                  <IconButton
                    icon={Trash2}
                    size="sm"
                    label={t("removeItem", { name })}
                    disabled={items.length <= min}
                    onClick={() => remove(index)}
                    className="text-danger-strong"
                  />
                </div>
                {render(item, update, index)}
              </li>
            );
          }
          const isOpen = open?.has(index) ?? false;
          return (
            <FoldedRow
              key={index}
              name={name}
              detail={fold.detail?.(item, index)}
              thumb={fold.thumb?.(item)}
              problem={isOpen ? null : (fold.problem?.(index) ?? null)}
              open={isOpen}
              onToggle={() => toggle(index, isOpen)}
              first={index === 0}
              last={index === items.length - 1}
              removable={items.length > min}
              onMove={(delta) => move(index, delta)}
              onRemove={() => remove(index)}
            >
              {isOpen ? render(item, update, index) : null}
            </FoldedRow>
          );
        })}
      </ol>
      {items.length < max ? (
        <Button ref={addButton} icon={Plus} onClick={add} className="justify-self-start">
          {addLabel}
        </Button>
      ) : limitNote && max > 0 ? (
        <p className="text-small font-regular text-fg-secondary">{limitNote}</p>
      ) : null}
    </div>
  );
}

/**
 * One item of a folded list: its name and second line are one toggle button (44 px tall on touch) that opens or
 * folds the item, then up, down and remove. The fields are mounted only while the item is open, and the toggle
 * names them (`aria-controls`) only then.
 */
function FoldedRow({
  name,
  detail,
  thumb,
  problem,
  open,
  onToggle,
  first,
  last,
  removable,
  onMove,
  onRemove,
  children,
}: {
  name: string;
  detail: ReactNode;
  thumb: ReactNode;
  problem: string | null;
  open: boolean;
  onToggle: () => void;
  first: boolean;
  last: boolean;
  removable: boolean;
  onMove: (delta: number) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("app.form");
  const id = useId();
  return (
    <li className={cn("grid grid-cols-1 rounded-lg border border-line bg-surface px-4 py-2", open && "gap-4 pb-4")}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={onToggle}
          className={cn(
            "relative -my-1 -ms-2 flex min-h-control-md min-w-0 flex-1 items-center gap-3 rounded-md py-1 ps-2 pe-1 text-start",
            "before:absolute before:inset-x-0 before:-inset-y-0.5 pointer-fine:before:hidden",
            "transition-colors duration-micro ease-standard hover:bg-hover active:bg-pressed focus-visible:focus-ring",
          )}
        >
          {thumb}
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-small font-semibold">{name}</span>
            {detail ? <span className="truncate text-small font-regular text-fg-secondary">{detail}</span> : null}
            {problem ? (
              <span className="flex min-w-0 items-center gap-1 text-small font-regular text-danger-strong">
                <Icon icon={CircleAlert} size="sm" className="shrink-0" />
                <span className="truncate">{problem}</span>
              </span>
            ) : null}
          </span>
          <Icon
            icon={ChevronDown}
            size="sm"
            className={cn("shrink-0 text-fg-tertiary transition-transform duration-standard ease-emphasized motion-reduce:transition-none", open && "rotate-180")}
          />
        </button>
        <IconButton icon={ArrowUp} label={t("moveUp", { name })} disabled={first} onClick={() => onMove(-1)} />
        <IconButton icon={ArrowDown} label={t("moveDown", { name })} disabled={last} onClick={() => onMove(1)} />
        <IconButton icon={Trash2} label={t("removeItem", { name })} disabled={!removable} onClick={onRemove} className="text-danger-strong" />
      </div>
      {open ? (
        <div id={id} className="grid grid-cols-1 gap-4">
          {children}
        </div>
      ) : null}
    </li>
  );
}

/**
 * A picture at the start of a folded row (a gallery's photo): 40 px, cropped to a square. The row's name and
 * second line say what it shows, so the picture itself is decoration.
 */
export function ItemThumb({ image }: { image: { src: string; alt: string } }) {
  const resolved = hasImage(image) ? resolveMedia(image.src) : null;
  return (
    <span className="relative grid size-control-md shrink-0 place-items-center overflow-hidden rounded-sm border border-line bg-canvas-muted text-fg-tertiary">
      {resolved ? <Image src={resolved} alt="" fill sizes={`${String(tokens.size.controlMd)}px`} className="object-cover" {...remoteImageProps(resolved)} /> : <Icon icon={ImagePlus} size="sm" />}
    </span>
  );
}
