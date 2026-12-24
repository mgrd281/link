/*
 * Whether the database had no prepared pages when this browser last asked (the migration is not there yet). Then the
 * screens start as they were before it, instead of with empty places for a list that does not come. It is asked all the same.
 */
const KEY = "linkyo.prepared.absent";

export function wasAbsent(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function noteAbsent(absent: boolean): void {
  try {
    if (absent) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // A browser that keeps nothing starts with the empty places.
  }
}
