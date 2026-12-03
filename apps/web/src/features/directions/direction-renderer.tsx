import type { Page } from "@linkyo/blocks";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { ReactNode } from "react";

import { GalleryRenderer } from "./gallery/renderer";
import { MosaicRenderer, type TileSize } from "./mosaic/renderer";
import { PosterRenderer } from "./poster/renderer";
import type { DirectionId } from "./registry";
import { StageRenderer } from "./stage/renderer";

/** The real renderer — used by the public page and the dashboard's live preview alike. */
export function DirectionRenderer({
  direction,
  page,
  theme,
  sizes,
  preview = false,
  dock,
  now,
}: {
  direction: DirectionId;
  page: Page;
  theme: ResolvedCreatorTheme;
  sizes?: Record<string, TileSize> | undefined;
  preview?: boolean;
  /** Poster only: the Linkyo bar that slides in on scroll. */
  dock?: ReactNode;
  /** The instant the page is drawn for: shows that ended by then are left out (ADR 0097). Default: the current time. */
  now?: Date | undefined;
}) {
  switch (direction) {
    case "poster":
      return <PosterRenderer page={page} theme={theme} preview={preview} dock={dock} now={now} />;
    case "gallery":
      return <GalleryRenderer page={page} theme={theme} preview={preview} now={now} />;
    case "stage":
      return <StageRenderer page={page} theme={theme} preview={preview} now={now} />;
    case "mosaic":
      return <MosaicRenderer page={page} theme={theme} sizes={sizes} preview={preview} now={now} />;
  }
}
