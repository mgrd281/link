/** What a reference may look like when it is typed: "ly 4k7qx2", "LY4K7QX2", "LY-4K7QX2". */
const REFERENCE = /^LY-?([0-9A-Z]{6})$/;

/**
 * A typed reference as the database spells it (`LY-` and six Crockford characters), or null. Pure: the manage page's
 * server, the team's route and the team's console read a reference the same way.
 */
export function normaliseReference(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 20) return null;
  const match = REFERENCE.exec(input.replace(/\s+/g, "").toUpperCase());
  const tail = match?.[1]?.replace(/[IL]/g, "1").replace(/O/g, "0");
  return tail !== undefined && /^[0-9A-HJKMNP-TV-Z]{6}$/.test(tail) ? `LY-${tail}` : null;
}

/**
 * Whether a text may hold a booking number, however loosely it is typed (dashes, spaces, any case, Arabic digits). Rather
 * too often than too seldom: `booking_numbers` in SQL reads the numbers and looks them up.
 */
export const mayNameReference = (text: string): boolean => /ly(?:[^0-9a-z٠-٩۰-۹]*[0-9a-z٠-٩۰-۹]){6}/i.test(text);
