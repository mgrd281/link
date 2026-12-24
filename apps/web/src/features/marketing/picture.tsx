"use client";

/**
 * The website's picture (`picture-markup.tsx`) as a client module: a server component passes only the
 * picture's address, size and layout, and the `srcset` is written in the browser and on the server from
 * them, so its long list of addresses never travels in the page's data a second time (E-03, ADR 0008).
 * A client component that needs to know when the picture is there passes `onLoad` and a `ref` (a picture
 * can load before the page's code runs, without a load event to hear).
 */
export { PictureMarkup as Picture } from "./picture-markup";
