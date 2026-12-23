import { isKitEmail } from "@linkyo/blocks/rules";

/** An address a person can be written to: Zod's own e-mail pattern without Zod (packages/blocks/src/rules.ts), at most 254 characters. */
export const isEmail = (value: string): boolean => isKitEmail(value.trim());
