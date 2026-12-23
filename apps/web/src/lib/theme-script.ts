import { APP_PLATFORMS } from "@/features/app-mode/app-mode";

/** The one place a visitor's choice of look is kept: "light" or "dark"; nothing stored = "Automatic", the device's. */
export const THEME_STORAGE_KEY = "ly-theme";

/**
 * Runs in every page's <head>, before the first paint: the stored look, so there is no flash, and the browser's own
 * bars with it.
 *
 * 1. `set()` writes the stored choice to `<html data-theme>`, or takes the attribute away while nothing is stored (the
 *    page then follows the device). It runs at once, when another tab changes the choice (`storage`), and when the
 *    browser brings a page back from its memory (`pageshow` with `persisted`): that page still wears the look it had
 *    when it was left, and no `storage` event reaches it.
 * 2. `bars()` makes the page's pair of `theme-color` metas (one per `prefers-color-scheme`; app/[locale]/layout.tsx and
 *    the dashboard's shell) follow the choice: the chosen one's `media` becomes "all", the other's "not all"; without a
 *    choice both say `prefers-color-scheme` again. Only `media` changes, never `content`: React finds the metas of the
 *    server's HTML by their content, so it does not add a second pair, and each page keeps its own two colours. A meta
 *    without such a query is left alone: creator pages carry their theme's colour (poster/browser-top.ts).
 *    An observer runs it again when the attribute changes (the switch, components/theme-switch.tsx) and when the head
 *    gets new metas (Next.js swaps them when a link changes the page without a new document).
 *
 * (The spaces inside `[ "data-theme" ]` keep the lint rule from reading it as an arbitrary Tailwind value.)
 *
 * Not inside Linkyo's iPhone app (`<html data-app>`, which the app sets before any of the page's scripts run; ADR
 * 0087): the app sets its appearance natively, so the web view follows the device's (`prefers-color-scheme`) whatever
 * a page once stored. The same platforms as `inAppMode()`.
 */
export const themeInitScript =
  `(function(){var d=document,h=d.documentElement;if(${JSON.stringify(APP_PLATFORMS)}.indexOf(h.dataset.app)>=0)return;` +
  `function set(){var t=null;try{t=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){return}` +
  `if(t==="light"||t==="dark"){if(h.dataset.theme!==t)h.dataset.theme=t}else delete h.dataset.theme}` +
  `function bars(){var t=h.dataset.theme;d.querySelectorAll('meta[name="theme-color"]').forEach(function(m){` +
  `var s=m.dataset.scheme||(/^\\(prefers-color-scheme: (light|dark)\\)$/.exec(m.media)||[])[1];if(!s)return;` +
  `m.dataset.scheme=s;m.media=t?(t===s?"all":"not all"):"(prefers-color-scheme: "+s+")"})}` +
  `set();bars();var o=new MutationObserver(bars);o.observe(h,{attributes:true,attributeFilter:[ "data-theme" ]});o.observe(d.head,{childList:true});` +
  `addEventListener("storage",function(e){if(e.key==="${THEME_STORAGE_KEY}"||e.key===null)set()});` +
  `addEventListener("pageshow",function(e){if(e.persisted)set()})})();`;
