/**
 * What stands where the other kind of account store would be (ADR 0137): a build either has real accounts or is the demo,
 * so next.config.ts puts this file in the place of the store that build never makes, `deferred-store.ts` in a demo and
 * `local-store.ts` with real accounts. Everybody imports the two by their full names, which the build looks for;
 * `other-store.test.ts` holds that, and that this file has every name they are asked for.
 */
const refuse = (): never => {
  throw new Error("This build has the other account store (next.config.ts).");
};
class OtherStore {
  /** Making one is a broken build: it says so at once. */
  readonly demo = refuse();
}

export { OtherStore as DeferredAccountStore, OtherStore as LocalAccountStore };
export { STORAGE_KEY } from "./demo-key";

/** The accounts the demo keeps in this browser: with real accounts there are none. */
export const deviceAccounts = (): never[] => [];
/** What the demo's versions and invites read its JSON with: asked for only behind `accountStore.demo`. */
export { refuse as countedFor, refuse as filled, refuse as parseDb };
