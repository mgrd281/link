import { hasImage, type Profile } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import { cn, Icon } from "@linkyo/ui";
import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";

import { ShareButton } from "@/features/directions/poster/share";
import { pressable } from "@/features/directions/poster/styles";
import { initials, MediaImage } from "@/features/directions/shared/creator-kit";

const px = (n: number): string => `${String(n)}px`;

/**
 * The kit's bar (ADR 0095), solid and flush with the top from the first paint, on the project page's structure
 * (`ProjectBar`, left as it is): the way back to the page (its owner's photo, or initials, and name, the only thing a
 * phone has room for), "Media kit" after a hairline from the column width on, then the enquiry (an icon on phones,
 * its label from layout.prose) and Share. Never on paper. In the dashboard's aside the way back is plain text and
 * there is no Share: the aside is no address of its own; nor in the owner's full view (`share={false}`), whose
 * address is the dashboard's.
 */
export function KitBar({ profile, base, enquiry, inDashboard, share = true }: { profile: Profile; base: string; enquiry: string | null; inDashboard: boolean; share?: boolean }) {
  const t = useTranslations("mediaKit");
  const name = profile.displayName;
  const owner = (
    <>
      <span className="relative size-control-sm shrink-0 overflow-hidden rounded-full bg-creator-surface-2">
        {hasImage(profile.avatar) ? (
          <MediaImage src={profile.avatar.src} focal={profile.avatar.focal} alt="" sizes={px(tokens.size.controlSm)} />
        ) : (
          // The initials are a picture of the owner, drawn as generated content: as text they would join the way back's
          // visible words ("MA Mila Aurel") and leave its name ("Mila Aurel · Page") behind them (WCAG 2.5.3).
          <span
            aria-hidden
            data-initials={initials(name)}
            className="absolute inset-0 grid place-items-center bg-creator-accent font-creator-display text-small text-creator-accent-fg after:content-[attr(data-initials)]"
          />
        )}
      </span>
      <span className="truncate text-small font-semibold">
        <bdi dir="auto">{name}</bdi>
      </span>
    </>
  );
  const back = "flex min-h-touch-target min-w-0 items-center gap-2 rounded-xs pe-2";
  return (
    <header data-kit-bar className="sticky top-0 layer-sticky h-16 border-b border-creator-line bg-creator-bg print:hidden">
      <div className="mx-auto flex h-full max-w-creator items-center gap-2 ps-2 pe-2 @prose:ps-0 @prose:pe-0 @work:box-content @work:max-w-work @work:px-creator-gutter">
        {inDashboard ? (
          <span className={back}>{owner}</span>
        ) : (
          // Named by the visible name first ("Elijah Buchan · Page"), so speaking what is seen reaches it (WCAG 2.5.3).
          <a href={base} aria-label={t("bar.toPage", { name })} className={cn(back, "focus-visible:focus-ring")}>
            {owner}
          </a>
        )}
        <span aria-hidden className="hidden shrink-0 border-s border-creator-line ps-3 text-small text-creator-fg-muted @prose:inline">
          {t("label")}
        </span>
        <span className="flex-1" />
        {enquiry ? (
          <a
            href={enquiry}
            data-kit-enquiry="bar"
            className={cn(
              "inline-flex min-h-touch-target w-touch-target shrink-0 items-center justify-center rounded-creator-button bg-creator-accent text-small font-semibold text-creator-accent-fg @prose:w-auto @prose:gap-2 @prose:px-4",
              pressable,
            )}
          >
            <Icon icon={Mail} size="sm" className="shrink-0" />
            <span className="@max-prose:sr-only">{t("contact.write")}</span>
          </a>
        ) : null}
        {inDashboard || !share ? null : <ShareButton title={t("meta.title", { name })} />}
      </div>
    </header>
  );
}
