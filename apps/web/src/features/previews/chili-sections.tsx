import type { Profile } from "@linkyo/blocks";

import type { PosterSection } from "@/features/directions/poster/sections";

import { renderChiliAbout } from "./chili-about";
import { Directions } from "./chili-directions";
import { ChiliReviews } from "./chili-reviews";

/** Fall back to the standard Poster layout if the creator changes the structure of a prepared section. */
export function renderChiliSection(section: PosterSection, locale: Profile["locale"]) {
  const { items } = section;
  const [first, google, apple, credit] = items.map((item) =>
    item.kind === "block" ? item.block : undefined,
  );
  if (section.id === "about" && items.length === 1 && first?.type === "about" && first.id === "about") {
    return (
      <div className="contents" data-block={first.id}>
        {renderChiliAbout(first, locale)}
        <ChiliReviews locale={locale} />
      </div>
    );
  }
  if (
    section.id === "directions" &&
    items.length === 4 &&
    first?.type === "card" &&
    first.id === "map" &&
    google?.type === "link" &&
    google.id === "google-maps" &&
    apple?.type === "link" &&
    apple.id === "apple-maps" &&
    credit?.type === "text" &&
    credit.id === "map-credit"
  ) {
    return <Directions locale={locale} map={first} google={google} apple={apple} credit={credit} />;
  }
  return null;
}
