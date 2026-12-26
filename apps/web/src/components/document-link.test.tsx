import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { ListRow } from "@/features/app/list";
import { ErrorScreen, NotFoundScreen } from "@/features/errors/error-screen";
import ar from "@/messages/ar.json";

import { DocumentLink } from "./document-link";

const view = vi.hoisted(() => ({ pathname: "/", app: false }));
// The localized navigation needs Next's router: its links are drawn with a mark, so a test can tell them apart.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) => <a data-soft="" href={href}>{children}</a>,
  usePathname: () => view.pathname,
}));
vi.mock("@/features/app-mode/use-app-mode", () => ({ useAppMode: () => view.app, useKeepAppSignal: () => undefined }));

const inArabic = (node: ReactNode) => renderToStaticMarkup(<NextIntlClientProvider locale="ar" messages={ar}>{node}</NextIntlClientProvider>);
/** The links of a piece of HTML: soft ones (`Link`) and documents (plain ones), by their address. */
const links = (html: string) => {
  const all = [...html.matchAll(/<a\b([^>]*)>/g)].map((match) => match[1] ?? "");
  const address = (attributes: string) => /href="([^"]*)"/.exec(attributes)?.[1];
  return { soft: all.filter((attributes) => attributes.includes("data-soft")).map(address), documents: all.filter((attributes) => !attributes.includes("data-soft")).map(address) };
};

const SRC = path.resolve(import.meta.dirname, "..");
const read = (folder: string) =>
  readdirSync(path.join(SRC, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => ({ name: path.relative(SRC, file), text: readFileSync(file, "utf8") }));

describe("a link that loads a document of its own", () => {
  it("is a plain link with the language, which the router does not take", () => {
    expect(links(inArabic(<DocumentLink href="/checkout/pro" className="font-semibold">Pro</DocumentLink>))).toEqual({ soft: [], documents: ["/ar/checkout/pro"] });
    expect(links(inArabic(<DocumentLink href="/">Linkyo</DocumentLink>)).documents).toEqual(["/ar"]);
  });

  it("is what a row of the dashboard's lists becomes when it leads out of the dashboard", () => {
    expect(links(inArabic(<ListRow title="Team" href="/admin" fullLoad />))).toEqual({ soft: [], documents: ["/ar/admin"] });
    expect(links(inArabic(<ListRow title="Plan" href="/app/settings/plan" />))).toEqual({ soft: ["/app/settings/plan"], documents: [] });
  });
});

/**
 * The booking flow and the manage page have a policy of their own, stricter than any other page's (next.config.ts), and a
 * document keeps its policy. Whoever went on inside such a document could neither sign in nor pay.
 */
describe("the ways out of a booking page", () => {
  it("load a new document from a not-found or an error page there, and only there", () => {
    for (const app of [false, true]) {
      view.app = app;
      for (const pathname of ["/termin", "/p/ronja-feldkamp/termin", "/p/nobody/Termin"]) {
        view.pathname = pathname;
        for (const screen of [<NotFoundScreen key="n" />, <ErrorScreen key="e" error={null} retry={() => undefined} />]) {
          const { soft, documents } = links(inArabic(screen));
          expect(soft, pathname).toEqual([]);
          expect(documents.length, pathname).toBeGreaterThan(0);
          for (const address of documents) expect(address).toMatch(/^\/ar(?:\/|$)/);
        }
      }
      for (const pathname of ["/nothing-here", "/p/nobody", "/termine", "/app/nope"]) {
        view.pathname = pathname;
        expect(links(inArabic(<NotFoundScreen />)).documents, pathname).toEqual([]);
      }
    }
  });

  it("are plain links in the pages themselves: nothing there uses the router's", () => {
    const booking = ["app/[locale]/termin", "app/[locale]/p/[slug]/termin", "app/b", "features/bookings/visitor", "features/bookings/manage"].flatMap(read);
    expect(booking.length).toBeGreaterThan(20);
    for (const { name, text } of booking) expect(text, name).not.toMatch(/next\/link|i18n\/navigation|\buseRouter\b/);
  });
});

/** The dashboard asks about words that are not saved while it stands (`beforeunload`, features/app/shell.tsx): these ways leave it as a document, never page by page. */
describe("the ways from the dashboard to the team area and the checkout", () => {
  it("are documents of their own, every one of them", () => {
    const found: string[] = [];
    for (const { name, text } of ["features/app", "features/ai", "features/account", "features/referrals", "features/analytics", "features/event-feeds", "features/media-kit", "app/[locale]/app"].flatMap(read)) {
      const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      /** The text of an address: written out, or a constant of the same file. */
      const written = (node: ts.Node): string => {
        const constant = ts.isIdentifier(node) ? new RegExp(`const ${node.text} = "([^"]*)"`).exec(text)?.[1] : undefined;
        return constant ?? node.getText(source).replace(/^["'`]/, "");
      };
      const visit = (node: ts.Node) => {
        if (ts.isJsxAttribute(node) && node.name.getText(source) === "href" && node.initializer) {
          const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
          if (value && /^\/(?:admin|checkout)(?:[/?"'`]|$)/.test(written(value))) {
            const tag = node.parent.parent.tagName.getText(source);
            const full = node.parent.properties.some((other) => ts.isJsxAttribute(other) && other.name.getText(source) === "fullLoad");
            expect(tag === "DocumentLink" || tag === "a" || full, `${name}: <${tag} href=${value.getText(source)}>`).toBe(true);
            found.push(name);
          }
        }
        if (ts.isCallExpression(node) && /\b(?:push|replace|prefetch)$/.test(node.expression.getText(source)) && node.arguments[0]) expect(written(node.arguments[0]), `${name}: ${node.getText(source)}`).not.toMatch(/^\/(?:admin|checkout)(?:[/?"'`]|$)/);
        node.forEachChild(visit);
      };
      visit(source);
    }
    expect(found.sort()).toEqual(["features/ai/pro-sheet.tsx", "features/app/assistants/connect-screen.tsx", "features/app/nav.tsx", "features/app/settings-screen.tsx", "features/app/settings/plan-screen.tsx"]);
  });
});
