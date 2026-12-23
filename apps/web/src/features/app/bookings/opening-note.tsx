import { useTranslations } from "next-intl";

import { isHolidayRegion } from "@/features/bookings/holidays";
import { zoneCountry } from "@/features/bookings/zone-names";

/**
 * Below "Ja" to the opening hours (ADR 0110 §7): the page knows public holidays by the Bundesland alone. Without one the
 * booking engine keeps every holiday bookable and the page calls the studio open, so the owner is told here what to do.
 * Nothing once a Bundesland is chosen.
 */
export function OpeningNote({ zone, region }: { zone: string; region: string | null }) {
  const t = useTranslations("app.bookings.hours.opening");
  if (isHolidayRegion(region)) return null;
  return (
    <p className="text-small text-pretty text-fg-secondary" data-opening-note>
      {zoneCountry(zone) === "DE" ? t("noRegion") : t("elsewhere")}
    </p>
  );
}
