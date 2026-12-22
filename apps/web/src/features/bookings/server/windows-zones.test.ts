import { describe, expect, it } from "vitest";

import { WINDOWS_ZONES, windowsZone } from "./windows-zones";

describe("WINDOWS_ZONES", () => {
  it("covers the whole CLDR table (about 140 Windows names)", () => {
    expect(Object.keys(WINDOWS_ZONES).length).toBeGreaterThanOrEqual(135);
  });

  it.each([
    ["W. Europe Standard Time", "Europe/Berlin"],
    ["Romance Standard Time", "Europe/Paris"],
    ["GMT Standard Time", "Europe/London"],
    ["Eastern Standard Time", "America/New_York"],
    ["Pacific Standard Time", "America/Los_Angeles"],
    ["Arab Standard Time", "Asia/Riyadh"],
    ["Arabian Standard Time", "Asia/Dubai"],
    ["Egypt Standard Time", "Africa/Cairo"],
    ["Turkey Standard Time", "Europe/Istanbul"],
    ["UTC", "Etc/UTC"],
    ["Central Europe Standard Time", "Europe/Budapest"],
    ["India Standard Time", "Asia/Kolkata"],
    ["AUS Eastern Standard Time", "Australia/Sydney"],
    ["Dateline Standard Time", "Etc/GMT+12"],
  ])("maps %s to %s", (windows, iana) => {
    expect(windowsZone(windows)).toBe(iana);
  });

  it("names only zones that Intl.DateTimeFormat accepts", () => {
    for (const [windows, iana] of Object.entries(WINDOWS_ZONES)) {
      expect(
        () => new Intl.DateTimeFormat("en-US", { timeZone: iana }),
        `${windows} → ${iana}`,
      ).not.toThrow();
    }
  });

  it("is frozen data", () => {
    expect(Object.isFrozen(WINDOWS_ZONES)).toBe(true);
  });

  it("reads a name however it is cased or spaced, and Outlook's tzone://Microsoft/ form", () => {
    expect(windowsZone("w. europe standard time")).toBe("Europe/Berlin");
    expect(windowsZone("  W.  Europe   Standard Time ")).toBe("Europe/Berlin");
    expect(windowsZone("tzone://Microsoft/Utc")).toBe("Etc/UTC");
    expect(windowsZone("tzone://Microsoft/W. Europe Standard Time")).toBe("Europe/Berlin");
  });

  it("answers undefined for a name it does not know", () => {
    expect(windowsZone("Customized Time Zone")).toBeUndefined();
    expect(windowsZone("Europe/Berlin")).toBeUndefined();
    expect(windowsZone("")).toBeUndefined();
    expect(windowsZone("constructor")).toBeUndefined();
    expect(windowsZone("__proto__")).toBeUndefined();
  });
});
