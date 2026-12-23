/**
 * What stood in a field before React was awake reaches its state (early-input.ts). The hook runs on stand-ins for a ref and
 * an effect; in a real page `e2e/early-input-app.spec.ts` types before the scripts arrive.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const effects = vi.hoisted((): (() => void)[] => []);
vi.mock("react", () => ({ useRef: <T,>(current: T) => ({ current }), useEffect: (effect: () => void) => void effects.push(effect) }));

const { useEarlyInput } = await import("./early-input");

/** A field as the document holds it: what the server drew, and what stands in it now. */
const text = (value: string, defaultValue = "") => ({ value, defaultValue, checked: false, defaultChecked: false });
const tick = (checked: boolean, defaultChecked: boolean, value = "on") => ({ value, defaultValue: value, checked, defaultChecked });

describe("what was put into a field before React was awake", () => {
  const taken: string[] = [];
  const take = (value: string) => void taken.push(value);
  beforeEach(() => {
    taken.length = 0;
    effects.length = 0;
  });

  it("is handed over: typed text, a server's value changed or emptied, a ticked box, a picked radio button", () => {
    const early = useEarlyInput();
    early(take)(text("nora@example.com"));
    early(take)(text("Nora", "Mila"));
    early(take)(text("", "Mila"));
    early(take)(tick(true, false));
    early(take)(tick(true, false, "spam"));
    expect(taken).toEqual(["nora@example.com", "Nora", "", "on", "spam"]);
  });

  it("a text area has no tick to compare", () => {
    useEarlyInput()(take)({ value: "Hello", defaultValue: "" });
    useEarlyInput()(take)({ value: "", defaultValue: "" });
    expect(taken).toEqual(["Hello"]);
  });

  it("an untouched field says nothing, nor does the radio button another one was picked over", () => {
    const early = useEarlyInput();
    early(take)(text(""));
    early(take)(text("Mila", "Mila"));
    early(take)(tick(false, false));
    early(take)(tick(true, true));
    early(take)(tick(false, true, "ordinary"));
    expect(taken).toEqual([]);
  });

  it("only while the page wakes up: afterwards every change comes from React itself", () => {
    const early = useEarlyInput();
    early(take)(null);
    for (const effect of effects) effect();
    early(take)(text("typed later"));
    early(take)(tick(true, false));
    expect(taken).toEqual([]);
  });
});
