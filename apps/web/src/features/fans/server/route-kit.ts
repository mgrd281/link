import "server-only";

/**
 * What the fan list's public routes share (ADR 0122): they take plain HTML forms (urlencoded, so the form works
 * without JavaScript, answered with a 303 to a page) and the sign-up island's JSON.
 */

/** The request came from a form post (not the island's JSON). */
export const isFormPost = (request: Request): boolean => !(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json");

/**
 * Another site's page posting to ours: browsers say so (`Sec-Fetch-Site: cross-site`). Such a post is refused, so no
 * other site can sign its visitors up to a list (each would still need the e-mail's link, but the e-mails would go
 * out). A request without the header (an old browser, a script) is judged by the other checks alone.
 */
export const crossSite = (request: Request): boolean => (request.headers.get("sec-fetch-site") ?? "").toLowerCase() === "cross-site";

/** The fields of a posted body: a form's or a JSON object's. */
export function bodyFields(text: string, form: boolean): (name: string) => unknown {
  if (form) {
    const params = new URLSearchParams(text);
    return (name) => params.get(name) ?? "";
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const record = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  return (name) => record[name];
}

/** A 303 to a path on this site (relative: the browser resolves it against the address it posted to). */
export const seeOther = (path: string): Response => new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
