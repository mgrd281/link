import type { Block } from "@linkyo/blocks";
import { bookingView } from "@linkyo/blocks/booking";
import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { BookingRowList, BookingWeekList } from "../shared/booking-parts";
import { SectionAction } from "./section-action";
import { displayStyle, pageSide, pressable } from "./styles";

/**
 * The booking block on a Poster page (ADR 0110 §7), every template including Laufbahn, drawn on the server.
 *
 * What it draws comes from `withBookingOffer` (`@linkyo/blocks/booking`), which the page loader applies with the
 * account's live offer; a block without that view is never drawn (`blocksShownNow` drops it first). Its parts:
 * - the services as rows in the anatomy of a date row (`./events.tsx`): the shortest duration where the date stands,
 *   the title, every duration on its own line (never cut), price and places, and the accent circle "Termin wählen".
 *   On a canvas page (`desk`) the rows stand in two columns from layout.work;
 * - with `hours: true`, the week ("Mo–Fr 9–13 und 14–20") and its zone, also when there is no offer;
 * - "Alle freien Termine" under them, only when the page has no other way into the flow at its top (one booking entry
 *   per kind: the hero's action or this one, never both).
 *
 * The section that holds it does not rise in (`poster-reveal`): the renderer leaves that motion out for it.
 */
export function BookingBlock({ block, surface, heading, desk = false }: { block: Block; surface: string; heading: "h2" | "h3"; desk?: boolean | undefined }) {
  const t = useTranslations("booking.block");
  const view = bookingView(block);
  if (view === null) return null;
  return (
    <div data-booking="" className="grid min-w-0 gap-3">
      {view.rows.length > 0 ? (
        <BookingRowList
          rows={view.rows}
          listClassName={desk ? "@work:grid-cols-2 @work:gap-3" : undefined}
          className={cn("rounded-creator-card p-3", surface, pressable)}
          chipClassName="rounded-md bg-creator-bg"
          displayStyle={displayStyle}
          textSide={pageSide}
        />
      ) : null}
      {view.hours ? <BookingWeekList week={view.hours} heading={heading} className={cn("rounded-creator-card p-4", surface)} /> : null}
      {view.all ? <SectionAction action={{ label: t("all"), url: view.all }} block={block.id} place="foot" /> : null}
    </div>
  );
}
