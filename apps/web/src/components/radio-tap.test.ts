import type { KeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";

import { radioTap } from "./radio-tap";

/** A key on a native radio that is on (`checked`) or not. */
const press = (key: string, checked: boolean) => {
  const onTap = vi.fn();
  radioTap(onTap)?.onKeyDown({ key, currentTarget: { checked } } as KeyboardEvent<HTMLInputElement>);
  return onTap.mock.calls.length;
};

describe("picking a native radio again", () => {
  it("counts a click, which is a finger, a mouse, an arrow key or Space on one that is off", () => {
    const onTap = vi.fn();
    radioTap(onTap)?.onClick();
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it("counts Space and Enter on the one that is on, for which a browser makes no click", () => {
    expect(press(" ", true)).toBe(1);
    expect(press("Enter", true)).toBe(1);
  });

  it("counts no other key, and none on a radio that is off: Space there is a click already, Enter picks nothing", () => {
    for (const key of ["Tab", "ArrowRight", "Escape", "a"]) expect(press(key, true), key).toBe(0);
    for (const key of [" ", "Enter"]) expect(press(key, false), key).toBe(0);
  });

  it("adds nothing where nobody listens", () => {
    expect(radioTap(undefined)).toBeUndefined();
  });
});
