import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The site's policy forbids event handlers written into HTML and `<base>` (`script-src-attr 'none'`, `base-uri 'none'` in
 * ./csp). So no code of ours may write one: React sets its handlers from its scripts, and HTML as text stands in a
 * `<script>` or a `<style>` only. Read from the code, for pages nobody builds ahead as well.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const files = ["apps/web/src", "apps/web/public", "packages/ui/src", "packages/blocks/src"].flatMap((folder) =>
  readdirSync(path.join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:tsx?|m?js|html|svg)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => ({ name: path.relative(ROOT, file), text: readFileSync(file, "utf8") })),
);

/** What would be such an attribute, a `<base>`, or HTML written past React. */
const FORBIDDEN: Record<string, RegExp> = {
  "an event handler as an attribute": /(?:^|[\s"'])on[a-z]{3,}=\\?["'`{]/m,
  "an event handler set as an attribute": /setAttribute(?:NS)?\([^)]*["'`]on[a-z]/i,
  "a <base>": /<base[\s/>]|createElement\(\s*["'`]base["'`]/i,
  "HTML written past React": /\.(?:inner|outer)HTML\s*=|insertAdjacentHTML|document\.write|createContextualFragment|srcdoc/i,
};
const findings = (text: string): string[] => Object.entries(FORBIDDEN).flatMap(([name, pattern]) => (pattern.test(text) ? [name] : []));

describe("the HTML our code writes", () => {
  it("is found where it is", () => {
    expect(files.length).toBeGreaterThan(1000);
    for (const text of ['<img src="x" onerror="go()">', "`<a onclick='go()'>`", '"<svg onload=\\"go()\\">"', "<div onclick={go}>", 'node.setAttribute("onclick", go)', '<base href="/">', "box.innerHTML = text", "<iframe srcDoc={page} />"]) expect(findings(text), text).toHaveLength(1);
    for (const text of ["<button onClick={go}>", "image.onload = () => undefined;", "const online = '1';", "<Baseline />", "https://a.example/?on=1"]) expect(findings(text), text).toEqual([]);
  });

  it("has no event handler and no <base>, and none comes in as text", () => {
    for (const { name, text } of files) expect(findings(text), name).toEqual([]);
  });

  it("holds text of ours as HTML in a <script> or a <style> only", () => {
    const uses = files.flatMap(({ name, text }) => [...text.matchAll(/<([\w.]+)[^<>]*\sdangerouslySetInnerHTML/g)].map((match) => [name, match[1] ?? ""] as const));
    const written = files.reduce((sum, { text }) => sum + (text.match(/dangerouslySetInnerHTML=/g)?.length ?? 0), 0);
    expect(uses.length).toBeGreaterThan(5);
    expect(uses.length).toBe(written);
    for (const [name, tag] of uses) expect(["script", "style"], name).toContain(tag);
  });
});
