import { useEffect, useState } from "react";

/** How long after the last key the database is asked. */
const SEARCH_WAIT = 300;

/** What is typed, once the typing rests. */
export function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    const timer = setTimeout(() => {
      setSettled(value);
    }, SEARCH_WAIT);
    return () => {
      clearTimeout(timer);
    };
  }, [value, settled]);
  return settled;
}
