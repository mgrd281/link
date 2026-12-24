import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags", () => ({ webVitalsEnabled: () => world.on }));

const { MarkMissing } = await import("./missing-mark");
const draw = () => renderToStaticMarkup(<MarkMissing><p>not found</p></MarkMissing>);

describe("the mark on an address nobody has", () => {
  it("is not there while the switch is off: the page is what it would be without it", () => {
    world.on = false;
    expect(draw()).toBe("<p>not found</p>");
  });

  it("is there while it is on", () => {
    world.on = true;
    expect(draw()).toBe('<p>not found</p><span data-missing="true" hidden=""></span>');
  });
});
