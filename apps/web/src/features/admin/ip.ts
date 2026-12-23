const PART = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
const V4 = new RegExp(`^(?:${PART}\\.){3}${PART}$`);
const GROUP = /^[0-9a-f]{1,4}$/i;

/**
 * An address somebody may block: IPv4, or IPv6 with its eight groups, "::" once for those that are zero, and its last
 * two as IPv4 if it likes. "::" alone is no visitor's address, and "999" or "abc" is none at all.
 */
export function isIpAddress(text: string): boolean {
  if (V4.test(text)) return true;
  const halves = text.split("::");
  if (halves.length > 2 || text === "::") return false;
  const groups = halves.flatMap((half) => (half === "" ? [] : half.split(":")));
  const tail = groups.at(-1) ?? "";
  // "::ffff:203.0.113.7": the IPv4 at the end stands for two groups.
  const mapped = V4.test(tail);
  const words = mapped ? groups.slice(0, -1) : groups;
  const length = words.length + (mapped ? 2 : 0);
  return words.every((group) => GROUP.test(group)) && (halves.length === 2 ? length < 8 : length === 8);
}
