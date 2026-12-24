"use client";

import { creatorTokens, tokens, type CreatorButtonShape, type CreatorButtonStyle, type CreatorTemplateId } from "@linkyo/tokens";
import { BUTTON_SHAPES, BUTTON_STYLES, PAIRING_IDS, resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import {
  Button,
  cn,
  customColorIcon,
  Icon,
  icons,
  Segmented,
  startOverIcon,
  Tabs,
  themeDarkIcon,
  themeLightIcon,
  toast,
  vividIcon,
} from "@linkyo/ui";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { startTransition, useId, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { radioTap } from "@/components/radio-tap";
import { autoFits } from "@/features/creator/auto-mode";
import { themeStyle } from "@/features/creator/theme";
import { linkStyleClasses } from "@/features/creator/link-button";
import { displayStyle } from "@/features/directions/poster/styles";
import { TemplatePicker } from "@/features/directions/poster/template-picker";

import { rememberLookChosen } from "./home/look-chosen";
import { setDesignTabUrl } from "./jump";
import { PhonePreview, PreviewButton, type PreviewFocus } from "./preview";
import { DESIGN_TABS, designTabFrom, NAV_ANCHORS, type DesignTab } from "./routes";
import { Panel, Screen, useShellChrome } from "./screen";
import { useSite } from "./site-context";
import { UndoRedo } from "./undo-redo";
import { SwitchRow } from "./switch-row";
import { SIDE_PREVIEW_QUERY, useMediaQuery } from "./use-media-query";
import { WorkLayoutControl } from "./work-screen";

/**
 * Twelve accents that look different from each other, by hue, each with a name people recognise. (The
 * template and preset accents included three blacks and three reds that nobody could tell apart.)
 */
const NAMED = ["ink", "wine", "poppy", "clay", "saffron", "mint", "pine", "teal", "sky", "navy", "grape", "rose"] as const;
type SwatchName = (typeof NAMED)[number];
const SWATCHES = NAMED.map((name) => ({ name, hex: creatorTokens.swatches[name].toUpperCase() }));

type Mode = "light" | "dark" | "vivid";

/** The `lg` breakpoint token, in rem like the generated CSS, so script and `lg:` switch together. */
const WIDE_QUERY = `(width >= ${tokens.breakpoint.lg / 16}rem)`;

/** `onTap`: picked, also when it was on already (a radio that is on fires no change). */
interface Pickable {
  name: string;
  checked: boolean;
  label: string;
  onChange: () => void;
  onTap: () => void;
}

/** One color chip: a native radio (arrow keys, screen readers) drawn as a disc, with a mark when chosen. */
function Swatch({ name, hex, checked, label, onChange, onTap }: Pickable & { hex: string }) {
  return (
    <label className="relative grid size-control-lg cursor-pointer place-items-center rounded-full transition-[scale] duration-micro has-[:focus-visible]:focus-ring active:scale-pressed motion-reduce:active:scale-none">
      <input type="radio" name={name} checked={checked} onChange={onChange} {...radioTap(onTap)} className="sr-only" aria-label={label} />
      <span
        aria-hidden
        style={{ "--swatch": hex } as CSSProperties}
        className={cn("grid size-control-md place-items-center rounded-full border border-line bg-(--swatch)", checked && "border-emphasis border-focus")}
      >
        {checked ? (
          <span className="grid size-5 place-items-center rounded-full bg-surface-elevated text-fg">
            <Icon icon={icons.confirm} size="sm" />
          </span>
        ) : null}
      </span>
    </label>
  );
}

/** A radio card: native input (arrow keys, screen readers), custom look. */
function Choice({ name, checked, onChange, onTap, children, label }: Pickable & { children: ReactNode }) {
  return (
    <label
      className={cn(
        "relative grid cursor-pointer content-start gap-2 rounded-lg border p-2 transition-[background-color,border-color,scale] duration-micro has-[:focus-visible]:focus-ring active:scale-pressed motion-reduce:active:scale-none",
        // Hover only darkens the edge of a card that is not chosen; the chosen one keeps its fill and frame.
        checked ? "border-focus bg-selected" : "border-line bg-surface hover:border-line-input",
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} {...radioTap(onTap)} className="sr-only" />
      {children}
      <span className="flex items-center justify-between gap-2 px-1 text-small font-medium">
        {label}
        {checked ? <Icon icon={icons.confirm} size="sm" className="text-link" /> : null}
      </span>
    </label>
  );
}

/**
 * Design: the template first (the main decision: real previews, a grid on laptops), then
 * "Customize" in three tabs: color (with the background), fonts and buttons. The tabs live in the
 * card at every width (the section panel does not repeat them). Every combination is checked by the
 * theme engine, so text always stays readable (WCAG AA).
 */
export function DesignScreen() {
  const t = useTranslations("app.design");
  const { doc, dispatch, account } = useSite();
  const id = useId();
  const inShell = useShellChrome();
  // Home's step "Design wählen" is done from the first choice on; the team's creator view chooses for nobody.
  const chosen = () => {
    if (inShell) rememberLookChosen(account.id);
  };
  // Phones keep a small copy of the page in sight under the bar. From tablets on the shell shows the page in
  // its own column (`beside`), so the template grid is never covered; on a low window between lg and desk,
  // which has neither, the toolbar's preview button opens it. Only what shows is mounted.
  const wide = useMediaQuery(WIDE_QUERY);
  const beside = useMediaQuery(SIDE_PREVIEW_QUERY);
  // "Customize" has three tabs (DESIGN_TABS; the background lives with the color). In the dashboard the
  // tab is in the URL (`?tab=`), so the section panel can open one and a reload keeps it. The team
  // area's creator view keeps it in local state and never writes the URL.
  const params = useSearchParams();
  const [localGroup, setLocalGroup] = useState<DesignTab>("color");
  const group = inShell ? designTabFrom(params.get("tab")) : localGroup;
  const setGroup = inShell ? setDesignTabUrl : setLocalGroup;
  const theme = doc.theme;
  // The small page pinned under the bar of a phone shows only a slice of the page, so it moves to the
  // part being changed: the first button (its style, shape and colour) or the name (the fonts and a
  // new look). Nothing is asked at first: the page starts at its top, as everywhere.
  const [follow, setFollow] = useState<PreviewFocus>();
  const firstButton = doc.blocks.find((block) => block.type === "link" && block.visible)?.id ?? null;
  const bring = (tab: DesignTab | "look") => setFollow({ block: tab === "buttons" || tab === "color" ? firstButton : null });
  const rtlScript = doc.profile.locale === "ar";
  const resolved = useMemo(() => resolveCreatorTheme(theme, { rtlScript }), [theme, rtlScript]);
  // The accent the page has when no color is chosen: the template's (or the preset's), as the engine resolves it.
  const templateAccent = useMemo(
    () => resolveCreatorTheme({ ...theme, accent: undefined, neutral: undefined, tint: undefined }, { rtlScript }).palette.accent,
    [theme, rtlScript],
  );
  // A cleared choice is dropped, not kept as an empty key: "customized" (and the reset button) reads the keys.
  const setTheme = (patch: Partial<CreatorThemeConfig>) => {
    chosen();
    dispatch({ type: "theme", theme: Object.fromEntries(Object.entries({ ...theme, ...patch }).filter(([, value]) => value !== undefined)) });
    bring(group);
  };
  const templateColor = () => setTheme({ accent: undefined, neutral: undefined, tint: undefined });
  // The canvas desktop (ADR 0093) is a page setting without a control here: it is no customisation, and
  // picking a look or resetting keeps it.
  const customized = Object.keys(theme).some((key) => key !== "template" && key !== "desktop");
  const kept = theme.desktop ? { desktop: theme.desktop } : {};
  const mode: Mode = resolved.palette.mode;
  // A light page may be dark for visitors in dark mode (D4 item 8), not on a design whose head is drawn for one mode.
  const auto = mode === "light" && autoFits(resolved.layout);
  const accent = theme.accent?.toUpperCase();
  const named: SwatchName | undefined = SWATCHES.find((swatch) => swatch.hex === accent)?.name;
  const colorName = !accent ? t("templateColor") : named ? t(`swatches.${named}`) : t("custom");

  const pickTemplate = (template: CreatorTemplateId) => {
    // Every preview re-renders the whole page: the tap paints first and the new look follows (INP).
    startTransition(() => {
      dispatch({ type: "theme", theme: { template, ...kept } });
    });
    // A new look shows from its top: the name, the portrait, the way it opens.
    bring("look");
    // Its Undo takes back the last change: right only while this one is the last (latestOnly).
    toast({
      title: t("applied", { name: creatorTokens.templates[template].label }),
      tone: "success",
      undoable: { before: doc, latestOnly: true },
      action: { label: t("undo"), onAction: () => dispatch({ type: "undo" }) },
    });
  };

  const color = () => (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <fieldset className="grid min-w-0 grid-cols-1 gap-3">
        <legend className="sr-only">{t("color")}</legend>
        <div className="flex flex-wrap gap-2">
          {/* First the template's own color: chosen whenever no color of your own is set. */}
          <Swatch name={`${id}-accent`} hex={templateAccent} checked={!accent} label={t("templateColor")} onChange={templateColor} onTap={chosen} />
          {SWATCHES.map((swatch) => (
            <Swatch
              key={swatch.name}
              name={`${id}-accent`}
              hex={swatch.hex}
              checked={accent === swatch.hex}
              label={t(`swatches.${swatch.name}`)}
              onChange={() => setTheme({ accent: swatch.hex })}
              onTap={chosen}
            />
          ))}
          {/* A color of your own that is none of the twelve marks this control as the chosen one. In a
              card, so rounded like every in-card button: the pill is for flow footers only (D-14). */}
          <label
            className={cn(
              "relative inline-flex h-control-lg cursor-pointer items-center gap-2 rounded-md border px-3 text-small font-medium transition-[background-color,scale] duration-micro has-[:focus-visible]:focus-ring active:scale-pressed motion-reduce:active:scale-none",
              accent && !named ? "border-focus bg-selected text-selected-fg" : "border-line-strong hover:bg-hover",
            )}
          >
            <Icon icon={customColorIcon} size="sm" />
            {t("custom")}
            <input
              type="color"
              value={(theme.accent ?? resolved.palette.accent).slice(0, 7)}
              onChange={(event) => setTheme({ accent: event.target.value.toUpperCase() })}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label={t("customLabel")}
            />
          </label>
        </div>
        {/* The line keeps its height whether or not the reset is offered, so nothing below jumps. */}
        <div className="flex min-h-control-sm flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-small text-fg-secondary">{t("colorSelected", { name: colorName })}</p>
          {theme.accent ? (
            <Button
              size="sm"
              variant="ghost"
              icon={startOverIcon}
              onClick={(event) => {
                // Pressed with a key, this button goes with the focus: it moves to the colour that is chosen now.
                if (event.detail === 0) event.currentTarget.closest("fieldset")?.querySelector("input")?.focus();
                templateColor();
              }}
            >
              {t("reset")}
            </Button>
          ) : null}
        </div>
        <p className="text-small text-fg-secondary">{t("colorHint")}</p>
      </fieldset>
      <div className="grid min-w-0 grid-cols-1 gap-3">
        <h3 className="text-small font-semibold">{t("background")}</h3>
        {/* With the switch for dark mode: two columns where the room has them. */}
        <div className={cn("grid min-w-0 grid-cols-1 gap-3", auto && "@prose:grid-cols-2 @prose:items-start @prose:gap-6")}>
          <div className="grid min-w-0 grid-cols-1 gap-3">
            {/* Full width on phones, like an iOS segmented control; its natural width from sm up. */}
            <Segmented<Mode>
              label={t("background")}
              value={mode}
              onValueChange={(value) => setTheme({ mode: value })}
              className="w-full *:flex-1 pointer-coarse:h-control-lg sm:w-auto sm:justify-self-start sm:*:flex-none"
              options={[
                { value: "light", label: t("modes.light"), icon: themeLightIcon },
                { value: "dark", label: t("modes.dark"), icon: themeDarkIcon },
                // Not the palette: that is the Design tab's own icon.
                { value: "vivid", label: t("modes.vivid"), icon: vividIcon },
              ]}
            />
            <p className="text-small text-fg-secondary">{t(`modeHints.${mode}`)}</p>
          </div>
          {/* "Hell" stays pressed while it is on. Choosing another background or another look ends it. */}
          {auto ? (
            <SwitchRow label={t("auto.label")} description={t("auto.hint")} checked={theme.mode === "auto"} onChecked={(on) => setTheme({ mode: on ? "auto" : "light" })} />
          ) : null}
        </div>
      </div>
    </div>
  );

  const fonts = () => (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      {rtlScript ? <p className="rounded-md bg-selected p-3 text-small text-selected-fg">{t("arabicFonts")}</p> : null}
      <fieldset className={cn("grid min-w-0 grid-cols-2 gap-2", inShell ? "@creator:grid-cols-4" : "sm:grid-cols-4")} disabled={rtlScript}>
        <legend className="sr-only">{t("fonts")}</legend>
        {PAIRING_IDS.filter((pairing) => pairing !== "arabic").map((pairing) => (
          <Choice key={pairing} name={`${id}-pairing`} checked={resolved.pairing === creatorTokens.pairings[pairing]} onChange={() => setTheme({ pairing })} onTap={chosen} label={creatorTokens.pairings[pairing].label}>
            <span aria-hidden style={themeStyle(resolveCreatorTheme({ ...theme, pairing }))} className="grid h-16 place-items-center rounded-md bg-creator-bg text-creator-fg">
              <span className="font-creator-display text-h2" style={displayStyle}>
                Aa
              </span>
            </span>
          </Choice>
        ))}
      </fieldset>
    </div>
  );

  // The work layout (also on Arbeiten): only for pages that show work.
  const hasProjects = doc.blocks.some((block) => block.type === "project");

  const buttons = () => (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      <fieldset className={cn("grid min-w-0 grid-cols-2 gap-2", inShell ? "@creator:grid-cols-3" : "sm:grid-cols-3")}>
        <legend className="mb-3 text-small font-semibold">{t("buttonStyle")}</legend>
        {BUTTON_STYLES.map((style: CreatorButtonStyle) => (
          <Choice key={style} name={`${id}-style`} checked={resolved.buttonStyle === style} onChange={() => setTheme({ buttonStyle: style })} onTap={chosen} label={t(`styles.${style}`)}>
            <span aria-hidden style={themeStyle(resolved)} className="grid h-16 place-items-center rounded-md bg-creator-bg px-3">
              <span className={cn("grid h-control-sm w-full place-items-center rounded-creator-button font-creator-body text-caption", linkStyleClasses[style])}>{t("sampleButton")}</span>
            </span>
          </Choice>
        ))}
      </fieldset>
      <div className="grid min-w-0 grid-cols-1 gap-3">
        <h3 className="text-small font-semibold">{t("buttonShape")}</h3>
        <Segmented<CreatorButtonShape>
          label={t("buttonShape")}
          value={resolved.buttonShape}
          onValueChange={(buttonShape) => setTheme({ buttonShape })}
          className="w-full *:flex-1 pointer-coarse:h-control-lg sm:w-auto sm:justify-self-start sm:*:flex-none"
          options={BUTTON_SHAPES.map((shape) => ({ value: shape, label: t(`shapes.${shape}`) }))}
        />
      </div>
    </div>
  );

  // Back to the template's own look: every tab, not only the open one.
  const resetAll = (event: MouseEvent<HTMLButtonElement>) => {
    const before = doc;
    chosen();
    // Pressed with a key, this button goes with the focus: it moves to the open tab beside it.
    if (event.detail === 0) event.currentTarget.closest("section")?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    dispatch({ type: "theme", theme: { template: theme.template, ...kept } });
    bring("look");
    toast({ title: t("resetDone"), undoable: { before, latestOnly: true }, action: { label: t("undo"), onAction: () => dispatch({ type: "undo" }) } });
  };

  return (
    <Screen
      title={t("title")}
      preview="tablet"
      grow
      actions={
        <>
          <UndoRedo />
          {/* In the shell the page is under the bar on phones and beside the screen from md: only a low window from
              lg needs this button. */}
          {inShell && beside ? null : <PreviewButton className={inShell ? "hidden lg:inline-grid desk:hidden" : "xl:hidden"} />}
        </>
      }
    >
      {inShell ? (
        wide || beside ? null : (
          // The page stays in sight while you change it: flush under the bar, on the solid ground. On short
          // phone screens the bar scrolls away, so the page sticks to the top (no gap to see through).
          // A quarter of the screen with its padding (a hairline frame, no bezel), a little more where
          // the screen is short; it shows the part being changed (`follow`), not only the page's head.
          // It shows what a change did, so a toast does not stand over it (data-toast-avoid).
          <div data-sticky-preview data-toast-avoid className="sticky top-16 layer-raised -mx-4 bg-canvas-muted px-4 pb-3 max-lg:short:top-0 md:-mx-8 md:px-8 lg:hidden">
            <PhonePreview frame="hairline" focus={follow} className="h-[calc(25svh-var(--spacing-3))] short:h-[30svh]" />
          </div>
        )
      ) : (
        // The team area's creator view keeps its own frame (the page beside the screen from xl).
        <div data-sticky-preview className="sticky top-16 layer-raised -mx-4 bg-canvas px-4 pb-3 md:-mx-8 md:px-8 lg:top-0 xl:hidden">
          <PhonePreview className="h-[30svh]" />
        </div>
      )}

      {/* Stable ids: the section panel jumps to these titles. */}
      <Panel title={t("template")} id={NAV_ANCHORS.designTemplate}>
        <TemplatePicker still capped value={theme.template} profile={doc.profile} onChange={pickTemplate} onTap={chosen} />
      </Panel>

      {hasProjects ? <WorkLayoutControl /> : null}

      <Panel
        title={t("customize")}
        id={NAV_ANCHORS.designCustomize}
        action={
          // On laptops the way back stands beside the title (it resets every tab, so not in one). The row keeps its
          // height without it: nothing moves when the first colour is picked.
          <span className="flex min-h-control-sm items-center max-lg:hidden">
            {customized ? (
              <Button variant="ghost" size="sm" icon={startOverIcon} onClick={resetAll}>
                {t("resetAll")}
              </Button>
            ) : null}
          </span>
        }
      >
        {/* The room, not the window: beside the live page a tablet leaves this card a phone's width. */}
        <div className="@container min-w-0">
          <Tabs<DesignTab>
            label={t("tabsLabel")}
            value={group}
            onValueChange={(tab) => {
              setGroup(tab);
              bring(tab);
            }}
            tabs={DESIGN_TABS.map((value) => ({ value, label: t(`tabs.${value}`) }))}
          >
            {(active) => (active === "color" ? color() : active === "fonts" ? fonts() : buttons())}
          </Tabs>
        </div>
        {customized ? (
          // Phones and tablets: below the tabs, for the same reason.
          <div className="border-t border-line pt-4 lg:hidden">
            <Button variant="ghost" icon={startOverIcon} onClick={resetAll}>
              {t("resetAll")}
            </Button>
          </div>
        ) : null}
      </Panel>
    </Screen>
  );
}
