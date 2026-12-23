/** The digits an Arabic (٠-٩) or a Persian (۰-۹) keyboard writes, as 0 to 9. The last four bits of each are its number. */
export const latinDigits = (value: string): string => value.replace(/[٠-٩۰-۹]/g, (digit) => String((digit.codePointAt(0) ?? 0) & 15));
