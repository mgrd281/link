// Resolves the bare "next/…" imports of next-intl outside Next (plain Node needs the .js).
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const req = createRequire("/home/user/link-prod/apps/web/package.json");
export async function resolve(specifier, context, next) {
  if (/^next\/(server|navigation|link|headers)(\.js)?$/.test(specifier)) return { url: pathToFileURL(req.resolve(specifier.endsWith(".js") ? specifier : `${specifier}.js`)).href, shortCircuit: true };
  return next(specifier, context);
}
