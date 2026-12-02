/**
 * A year typed into a field: a whole number, or nothing. Shared by the block forms (a timeline's years) and the
 * media kit's collaborations (ADR 0095), in a module of its own so the kit's editor does not load the block form.
 */
export const yearOf = (text: string): number | undefined => {
  const value = Number.parseInt(text, 10);
  return Number.isInteger(value) ? value : undefined;
};
