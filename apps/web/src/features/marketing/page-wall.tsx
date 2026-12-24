import type { ComponentProps } from "react";

import { Picture } from "./picture";
import { TiltedWall } from "./tilted-wall";

/**
 * The wall of the templates page, the first thing on its screen: its top rows load at once. That is why the browser's module
 * draws its pictures (`picture.tsx`): for a picture drawn on the server that does not load lazily, React writes a request into
 * the page's data, and every page that only fetches this one ahead (the footer's link does) would download them all.
 */
export function PageWall(props: Omit<ComponentProps<typeof TiltedWall>, "picture" | "moving">) {
  return <TiltedWall picture={Picture} {...props} />;
}
