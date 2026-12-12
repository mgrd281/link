import type { VideoPlayback } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { ArrowDown, ArrowRight, ArrowUpRight, AtSign, CircleAlert, Info, MailCheck, Play, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { cx } from "./cx";
import { ClickToLoadIsland, NewsletterFormIsland, type NewsletterAttributes, type NewsletterClasses, type NewsletterIcons } from "./players";

/**
 * The players and the newsletter form of a creator page, drawn where the page is rendered: on a public
 * page on the server, so their client islands (`./players.tsx`) carry no icon kit and no class merging
 * into the visitor's browser (ADR 0008). The same components render the dashboard's preview.
 */

/**
 * "Play from YouTube" before loading (audit item 23): the template's button shape, at least a control
 * high and growing with its words (a label that wraps is never cut or squeezed), touch grown to 44 px.
 * Joined here, so the island carries no class list of its own (ADR 0008).
 */
const ASK_BUTTON =
  "relative inline-flex h-auto min-h-control-md max-w-full items-center justify-center rounded-creator-button bg-creator-accent py-2 text-center text-small leading-tight font-semibold text-balance wrap-anywhere text-creator-accent-fg transition-[scale] duration-micro focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none before:absolute before:inset-0 pointer-coarse:before:-inset-0.5";

/**
 * Click-to-load embed (brand privacy promise): nothing from YouTube/TikTok/Instagram loads until the
 * visitor taps; YouTube links play right here (privacy mode, after the tap).
 */
export function ClickToLoad({
  provider,
  title,
  poster,
  className,
  children,
  compact = false,
  marked = false,
  lead = false,
  tight = false,
  url,
  playback = "inline",
}: {
  provider: string;
  /** The video's link: YouTube links play right here (privacy mode, after the tap). */
  url?: string | undefined;
  /** Whole video here, a short preview then the platform, or the platform right away. */
  playback?: VideoPlayback | undefined;
  title: string;
  poster: ReactNode;
  className?: string;
  /** Overlay content (e.g. duration). */
  children?: ReactNode;
  compact?: boolean;
  /** The card names its company itself (the Shorts mark, or a chip such as "YouTube · 8:05"): a small card then draws no chip of its own. */
  marked?: boolean;
  /** A canvas page's highlighted first video (ADR 0093), with `compact`: the small card below layout.work, the full card from there. */
  lead?: boolean;
  /** A very small card (a canvas page's row of four, ADR 0093): from layout.work the question before loading sits tighter. */
  tight?: boolean;
}) {
  return (
    <ClickToLoadIsland
      provider={provider}
      url={url}
      playback={playback}
      title={title}
      poster={poster}
      compact={compact}
      marked={marked}
      {...(lead ? { lead } : {})}
      {...(tight ? { tight } : {})}
      classes={{
        link: cn("group/video relative isolate block w-full overflow-hidden focus-visible:focus-ring", className),
        ended: cn("relative isolate grid w-full overflow-hidden", className),
        // Before loading after "Always ask" (audit item 23): a plain panel, a hairline round it, the card's own shape.
        ask: cn("relative isolate grid w-full overflow-hidden border border-creator-line bg-creator-surface", className),
        // A small card (a short is 112 px wide at 320) keeps its padding small, so a long word still fits a line.
        askButton: cx(ASK_BUTTON, compact ? "px-2" : "px-4", lead && "@work:px-4"),
        askLink: "inline-flex min-h-touch-target max-w-full items-center gap-1 rounded-xs px-2 text-caption font-semibold text-creator-accent-text hover:text-creator-fg focus-visible:focus-ring",
        player: cn("block w-full border-0 bg-creator-surface-2", className),
        loaded: cn("grid place-items-center gap-2 bg-creator-surface-2 p-6 text-center text-small text-creator-fg-muted focus-visible:focus-ring", className),
        button: cn("group/video relative isolate block w-full overflow-hidden text-start focus-visible:focus-ring", className),
      }}
      icons={{
        play: <Icon icon={Play} size={compact ? "sm" : "md"} solid className={lead ? "translate-x-0.5 @work:size-icon-md" : "translate-x-0.5"} />,
        external: <Icon icon={ArrowUpRight} size="sm" />,
        shield: <Icon icon={ShieldCheck} size="lg" className="text-creator-accent-text" />,
      }}
    >
      {children}
    </ClickToLoadIsland>
  );
}

/** The sign-up form's classes and icons, joined here so the island carries none of them (ADR 0008). */
const NEWSLETTER_CLASSES: NewsletterClasses = {
  row: "grid grid-cols-1 gap-2 @prose:grid-cols-[minmax(0,1fr)_auto]",
  field:
    "flex h-control-lg min-w-0 items-center gap-3 rounded-creator-button border border-creator-line-strong bg-creator-bg px-4 transition-colors duration-micro focus-within:border-creator-accent-text focus-within:focus-field focus-within:outline-creator-accent-text",
  input: "h-full w-full min-w-0 bg-transparent text-start text-body text-creator-fg outline-none placeholder:text-creator-fg-muted rtl:text-end",
  submit:
    "inline-flex h-control-lg w-full items-center justify-center gap-2 rounded-creator-button bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg transition-[scale,opacity] duration-micro focus-visible:focus-ring active:scale-pressed aria-disabled:opacity-disabled @prose:w-auto",
  problem: "flex items-start gap-2 text-small font-semibold text-creator-fg",
};

const newsletterIcons = (): NewsletterIcons => ({
  email: <Icon icon={AtSign} size="md" className="shrink-0 text-creator-fg-muted" />,
  submit: <Icon icon={ArrowRight} size="md" />,
  problem: <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />,
});

/**
 * The plain form posts to our own route (it works without JavaScript); only a real form's field has a name, so a sample
 * carries no address, with or without JavaScript. `data-fan-form` marks a real form.
 */
const newsletterAttributes = (real: boolean): NewsletterAttributes => ({
  form: { method: "post", action: "/api/fans/subscribe", ...(real ? { "data-fan-form": "" as const } : {}) },
  input: { ...(real ? { name: "email" as const } : {}), type: "email", required: true, maxLength: 254, autoComplete: "email", inputMode: "email", dir: "ltr" },
});

/** A note that replaces the form after a submit: an example's "nothing was sent", a real sign-up's "check your mail". */
function NewsletterAnswer({ icon, title, body, mark }: { icon: ReactNode; title: string; body: string; mark: "data-newsletter-example" | "data-newsletter-sent" }) {
  return (
    <div role="status" {...{ [mark]: "" }} className="flex items-start gap-3 rounded-creator-button border border-creator-line bg-creator-bg p-4">
      <span className="grid size-control-md shrink-0 place-items-center rounded-full border border-creator-line-strong text-creator-fg">{icon}</span>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-body font-semibold">{title}</span>
        <span className="text-small text-creator-fg-muted">{body}</span>
      </span>
    </div>
  );
}

/** A sign-up form that takes real sign-ups (ADR 0122): the page, the block, the name the consent names, the privacy notice. */
export interface FanForm {
  page: string;
  block: string;
  /** The page's name as visitors see it: the consent sentence says who gets the address. */
  name: string;
  /** The page's notice on the fan list (`#fan-privacy`). */
  privacy: string;
}

/**
 * Newsletter sign-up: one field, one button in the creator's accent, a line underneath (`./players.tsx`). With `fan`
 * (a creator page whose fan list is on) it takes real sign-ups, and the line is the consent sentence with the page's
 * privacy notice; without, it is a sample that sends nothing. Everything here but the island is drawn on the server:
 * the hidden fields, the line and the answers (ADR 0008).
 */
export function NewsletterForm({ label, locale, back, fan }: { label?: string | undefined; locale?: string | undefined; back?: string | undefined; fan?: FanForm | null | undefined }) {
  const t = useTranslations("creator");
  const hidden = (
    <>
      {fan ? (
        <>
          <input type="hidden" name="page" value={fan.page} />
          <input type="hidden" name="block" value={fan.block} />
          {/* People never see this field; scripts that fill in every field give themselves away. */}
          <div hidden>
            <label>
              Website
              <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          </div>
        </>
      ) : (
        <input type="hidden" name="sample" value="1" />
      )}
      {locale ? <input type="hidden" name="locale" value={locale} /> : null}
      {back ? <input type="hidden" name="back" value={back} /> : null}
    </>
  );
  const shared = {
    classes: NEWSLETTER_CLASSES,
    icons: newsletterIcons(),
    attributes: newsletterAttributes(Boolean(fan)),
    label: label?.trim() ? label.trim() : t("subscribe"),
    fields: hidden,
    example: <NewsletterAnswer icon={<Icon icon={Info} size="md" />} title={t("newsletter.exampleTitle")} body={t("newsletter.exampleBody")} mark="data-newsletter-example" />,
  };
  if (fan) return <FanNewsletterForm shared={shared} fan={fan} />;
  return (
    <NewsletterFormIsland
      {...shared}
      note={
        <p className="flex items-center gap-2 text-caption text-creator-fg-muted">
          <Icon icon={ShieldCheck} size="sm" className="shrink-0" />
          {t("newsletterPromise")}
        </p>
      }
    />
  );
}

/**
 * The real form's words, drawn here on the server: the consent sentence (the name in a <bdi>), the privacy link on
 * its own line, and the answers the island shows. `creator.fans` is left out of the page's messages
 * (client-messages.ts), so these travel only with a page that has the form.
 */
function FanNewsletterForm({ shared, fan }: { shared: Omit<Parameters<typeof NewsletterFormIsland>[0], "note" | "fan">; fan: FanForm }) {
  const t = useTranslations("creator.fans");
  const note = (
    <div className="grid justify-items-start gap-1 text-caption text-creator-fg-muted">
      <p className="flex items-start gap-2 text-pretty">
        <Icon icon={ShieldCheck} size="sm" className="mt-0.5 shrink-0" />
        <span>{t.rich("consent", { creator: fan.name, name: (chunks) => <bdi>{chunks}</bdi> })}</span>
      </p>
      <a
        href={fan.privacy}
        className="-mx-2 inline-flex min-h-touch-target items-center gap-1 rounded-xs px-2 font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg focus-visible:focus-ring motion-reduce:transition-none"
      >
        {t("privacyLink")}
        {/* The section further down this page (FanPrivacy), not another site. */}
        <Icon icon={ArrowDown} size="sm" className="shrink-0" />
      </a>
    </div>
  );
  return (
    <NewsletterFormIsland
      {...shared}
      note={note}
      fan={{
        sent: <NewsletterAnswer icon={<Icon icon={MailCheck} size="md" />} title={t("sentTitle")} body={t("sentBody")} mark="data-newsletter-sent" />,
        problems: { invalid: t("invalid"), full: t("full"), busy: t("busy"), limited: t("limited"), unavailable: t("unavailable"), failed: t("failed") },
      }}
    />
  );
}
