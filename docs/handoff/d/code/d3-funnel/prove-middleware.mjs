import { register } from "node:module";
register(new URL("./next-hooks.mjs", import.meta.url));
const root = "/home/user/link-prod/apps/web/node_modules/next-intl/dist/esm/production/";
const { default: createMiddleware } = await import(`${root}middleware/middleware.js`);
const nextServer = await import("next/server");
const { NextRequest } = nextServer.default ?? nextServer;
const PATHS = {
  "/funktionen": { de: "/funktionen", en: "/features", ar: "/features" },
  "/hilfe": { de: "/hilfe", en: "/help", ar: "/help" },
  "/kontakt": { de: "/kontakt", en: "/contact", ar: "/contact" },
  "/ueber-uns": { de: "/ueber-uns", en: "/about", ar: "/about" },
  "/sicherheit": { de: "/sicherheit", en: "/security", ar: "/security" },
  "/preise": { de: "/preise", en: "/pricing", ar: "/pricing" },
};
const intl = createMiddleware({ locales: ["de", "en", "ar"], defaultLocale: "de", localePrefix: "always", localeCookie: false, pathnames: PATHS });
const show = (path, language = "de") => {
  const r = intl(new NextRequest(`https://x.test${path}`, { headers: { "accept-language": language } }));
  console.log(path.padEnd(42), language, r.status, "loc:", r.headers.get("location") ?? "-", "rw:", r.headers.get("x-middleware-rewrite") ?? "-", "next:", r.headers.get("x-middleware-next") ?? "-", "cookie:", r.headers.get("set-cookie") ?? "-", "\n     link:", r.headers.get("link") ?? "-");
};
for (const p of ["/de/funktionen","/en/features","/en/features?a=1&b=%C3%A4","/ar/help","/en/funktionen","/en/funktionen?utm=x&y=2","/de/features","/de/help?q=1","/ar/hilfe/","/en/features/","/EN/features","/en/Features","/en/help/opengraph-image","/en/hilfe/opengraph-image-1x2y","/en/hilfe/nope","/en/templates","/de/app/settings","/de/p/jonas-brandt/cv","/en"]) show(p);
for (const [p,l] of [["/features","en"],["/features","de"],["/funktionen","ar"],["/hilfe","en"],["/pricing","de"],["/","ar"]]) show(p,l);
