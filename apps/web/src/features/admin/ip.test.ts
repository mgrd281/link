import { describe, expect, it } from "vitest";

import { isIpAddress } from "./ip";

/* What the Security screen takes to be blocked. The database has the last word (`inet`); this keeps typing errors out. */
describe("isIpAddress()", () => {
  it.each(["203.0.113.7", "0.0.0.0", "255.255.255.255", "2001:db8::17", "2001:0DB8:0000:0000:0000:0000:0000:0017", "::1", "2001:db8:1:2:3:4:5:6", "fe80::", "::ffff:203.0.113.7"])("%s is one", (address) => {
    expect(isIpAddress(address)).toBe(true);
  });

  it.each(["", "999", "abc", "::", "203.0.113", "203.0.113.256", "203.0.113.7.1", "2001:db8", "2001:db8::1::2", "2001:db8:1:2:3:4:5:6:7", "1:2:3:4:5:6:7::8:9", "2001:db8::12345", "2001:db8::g", "203.0.113.7:443", ":::", "203.0.113.0/24"])(
    "%j is none",
    (text) => {
      expect(isIpAddress(text)).toBe(false);
    },
  );
});
