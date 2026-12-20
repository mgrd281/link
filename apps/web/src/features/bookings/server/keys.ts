import { addressPart } from "@/lib/rate-limit";
import { ipHash } from "@/lib/server/ip-hash";

/**
 * The IP key a booking counts under (ADR 0110 §10, EW10): the address's /64 for IPv6, the whole address for IPv4
 * (`addressPart`), hashed with the daily Berlin salt (`ipHash`). Every instance gives one network the same key all day
 * and a different one the next, and rotating addresses inside one /64 does not escape the limits. "booking" separates
 * it from the IP hashes other features keep. Null for no address and for the machine itself (local runs). The database
 * never sees an address: booking_create, booking_link_resend and booking_limit_take take this key.
 */
export function bookingIpKey(ip: string, now: Date = new Date()): string | null {
  const part = addressPart(ip);
  return part === null ? null : ipHash(`booking\u0000${part}`, now);
}
