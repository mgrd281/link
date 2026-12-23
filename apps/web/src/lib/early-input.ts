import { useEffect, useRef } from "react";

/** What a field, a box or a radio button says about itself, and what the server drew (React keeps the `default…` pair at that). */
interface Field {
  value: string;
  defaultValue: string;
  checked?: boolean | undefined;
  defaultChecked?: boolean | undefined;
}

/** Whether a visitor, a password manager or the browser itself changed the field: another value, or a box or radio button now ticked. */
const changed = (field: Field): boolean => field.value !== field.defaultValue || (field.checked === true && !field.defaultChecked);

/**
 * A visitor can be faster than the page's scripts, and a password manager always is. What stands in a field then is in the
 * document, but React never heard it: while it hydrates it leaves a changed field alone, and the next render writes the old
 * state over it (`updateInput` in react-dom), or the form is sent without it. This hands such a value over once, right after
 * hydration and before any other render:
 *
 *     const early = useEarlyInput();
 *     <TextField ref={early(setEmail)} value={email} … />
 *     <input type="radio" ref={early(setKind)} value="ordinary" checked={kind === "ordinary"} … />
 *
 * For every field, box and radio button that is in the server's HTML and controlled by React (one with a `defaultValue`
 * needs nothing: React never writes to it again). Never for a field that shows saved data: a browser puts an older value
 * back after a reload, and it would be saved over the newer one. The form's other half is what happens when it is sent
 * early: `method="dialog"` on the form, or a real address (ADR 0130, item 10).
 */
export function useEarlyInput(): (take: (value: string) => void) => (field: Field | null) => void {
  // The refs are attached before the first effects run; whatever is drawn later is React's own.
  const awake = useRef(false);
  useEffect(() => {
    awake.current = true;
  }, []);
  return (take) => (field) => {
    if (!awake.current && field && changed(field)) take(field.value);
  };
}
