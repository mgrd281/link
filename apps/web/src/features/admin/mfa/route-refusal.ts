import { mfaRefusal, type MfaRefusal } from "./answers";

/** A console route's `error` word when it asks for the second step first (H2.1); null for every other word. */
export const refusalWord = (error: unknown): MfaRefusal | null => (typeof error === "string" ? mfaRefusal({ message: `linkyo:${error}` }) : null);

/** The same from a refused answer (403), whose body is read here. */
export async function routeRefusal(response: { json?: () => Promise<unknown> }): Promise<MfaRefusal | null> {
  const body = (await response.json?.().catch(() => null)) as { error?: unknown } | null | undefined;
  return refusalWord(body?.error);
}
