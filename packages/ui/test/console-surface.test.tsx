import type * as Radix from "radix-ui";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "../src/dialog";
import { consoleSurface } from "../src/lib/console-surface";
import { Toaster } from "../src/toast";

// A portal draws nothing on the server: the dialog is rendered in place here, so its markup can be read.
vi.mock("radix-ui", async (original) => {
  const radix = await original<typeof Radix>();
  return { ...radix, AlertDialog: { ...radix.AlertDialog, Portal: ({ children }: { children?: ReactNode }) => children } };
});

/** The elements of the markup that carry the marker, by tag. */
const marked = (html: string) => [...html.matchAll(/<(\w+)[^>]*\sdata-console="([^"]*)"/g)].map(([, tag, value]) => `${String(tag)}=${String(value)}`);

const dialog = (console?: boolean) =>
  renderToStaticMarkup(
    <ConfirmDialog
      open
      onOpenChange={() => undefined}
      title="Änderungen verwerfen?"
      description="Deine Seite geht zurück."
      confirmLabel="Verwerfen"
      cancelLabel="Abbrechen"
      onConfirm={() => undefined}
      {...(console === undefined ? {} : { console })}
    />,
  );

describe("console surfaces (ADR 0062, ADR 0098)", () => {
  it("consoleSurface gives the local marker only when asked", () => {
    expect(consoleSurface(true)).toEqual({ "data-console": "local" });
    expect(consoleSurface(false)).toEqual({});
    expect(consoleSurface(undefined)).toEqual({});
  });

  it("puts the marker on the toasts' viewport only with `console`", () => {
    const html = renderToStaticMarkup(<Toaster closeLabel="Schließen" regionLabel="Mitteilungen ({hotkey})" console />);
    // The toasts render inside the viewport (an ordered list), so they all take its palette.
    expect(marked(html)).toEqual(["ol=local"]);
    expect(html).toMatch(/<ol[^>]*data-console="local"[^>]*data-side="bottom"/);
    for (const plain of [<Toaster key="a" closeLabel="Schließen" />, <Toaster key="b" closeLabel="Schließen" console={false} />]) {
      expect(renderToStaticMarkup(plain)).not.toContain("data-console");
    }
  });

  it("puts the marker on the confirmation dialog and its backdrop only with `console`", () => {
    const html = dialog(true);
    expect(html).toContain("Änderungen verwerfen?");
    expect(marked(html)).toEqual(["div=local", "div=local"]);
    // The backdrop, then the dialog itself.
    expect(html).toMatch(/^<div data-state="open" data-console="local" class="layer-modal fixed inset-0 bg-scrim/);
    expect(html).toMatch(/<div role="alertdialog"[^>]*data-console="local"/);
    expect(dialog()).toContain("Änderungen verwerfen?");
    expect(dialog()).not.toContain("data-console");
    expect(dialog(false)).not.toContain("data-console");
  });
});
