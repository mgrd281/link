import { readFileSync } from "node:fs";
import path from "node:path";

import {
  ArrowLeftRight,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  Blocks,
  BriefcaseBusiness,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  CalendarSync,
  CalendarX2,
  ChartNoAxesColumn,
  CircleAlert,
  Clock,
  Contact,
  Earth,
  Ellipsis,
  File as FileIcon,
  FolderKanban,
  Gamepad2,
  Gift,
  Heading,
  LayoutDashboard,
  LayoutList,
  LayoutTemplate,
  MapPin,
  Music,
  Pencil,
  Phone,
  Rows2,
  Share,
  SquareUser,
  Tag,
  Timer,
  Trash2,
  TriangleAlert,
  Undo2,
  UsersRound,
  UserStar,
  Video,
} from "lucide-react";
import { describe, expect, it } from "vitest";

import * as glyphs from "../src/glyphs";
import { DIRECTIONAL, ICON_GROUPS, ICON_MEANINGS, icons } from "../src/icons";

describe("icon registry (S-01)", () => {
  it("covers every meaning plan §5 names, with the glyph it names", () => {
    expect(icons).toMatchObject({
      analytics: ChartNoAxesColumn,
      more: Ellipsis,
      warning: TriangleAlert,
      error: CircleAlert,
      invite: Gift,
      verified: BadgeCheck,
      external: ArrowUpRight,
      share: Share,
      edit: Pencil,
      delete: Trash2,
      undo: Undo2,
      music: Music,
      team: UsersRound,
      creators: UserStar,
      customers: Contact,
      features: Blocks,
      portfolio: FolderKanban,
    });
    // Used on a few screens, so single names (./glyphs.ts); §5 row 4: the streamer kind is a game pad, not a platform's logo.
    expect(glyphs).toMatchObject({ gamingIcon: Gamepad2, workIcon: BriefcaseBusiness });
  });

  it("says what it means: the page is a sheet, a plan is a price tag, a section is a split box (polish pass)", () => {
    expect(icons).toMatchObject({ page: FileIcon, plan: Tag, section: Rows2 });
    // The glyphs they replaced said something else: a task list, the template layout, the letter H.
    expect(icons.page).not.toBe(LayoutList);
    expect(icons.plan).not.toBe(LayoutTemplate);
    expect(icons.section).not.toBe(Heading);
    // The template glyph keeps its own meaning.
    expect(icons.templates).toBe(LayoutTemplate);
  });

  it("tells the team console's customers and creators apart, and names the console's own glyphs (polish pass)", () => {
    // A contact card and a person with a star: the person in a square that creators wore was the
    // contact card's twin at 16 px (side by side in the console's navigation and its tab bar).
    expect(icons.customers).toBe(Contact);
    expect(icons.creators).toBe(UserStar);
    expect(icons.creators).not.toBe(SquareUser);
    // The console's shell draws these through the registry, no longer straight from lucide.
    expect(icons).toMatchObject({ overview: LayoutDashboard, switchArea: ArrowLeftRight, block: Ban });
    // Both ways at once: the switch between the team area and the dashboard never mirrors.
    expect(DIRECTIONAL.has(icons.switchArea)).toBe(false);
  });

  it("has the booking meanings of programme B1, never reusing the event glyph", () => {
    expect(icons).toMatchObject({
      booking: CalendarClock,
      time: Clock,
      duration: Timer,
      addToCalendar: CalendarPlus,
      reschedule: CalendarSync,
      cancelBooking: CalendarX2,
      holiday: CalendarOff,
      place: MapPin,
      video: Video,
      phone: Phone,
    });
    expect(icons.event).toBe(CalendarDays);
    for (const meaning of ICON_GROUPS.booking) {
      expect(icons[meaning], meaning).not.toBe(icons.event);
      expect(DIRECTIONAL.has(icons[meaning]), meaning).toBe(false);
    }
    expect(glyphs).toMatchObject({ timezoneIcon: Earth, availabilityIcon: CalendarCheck2 });
    expect(ICON_GROUPS.booking).toEqual(["booking", "time", "duration", "addToCalendar", "reschedule", "cancelBooking", "holiday"]);
  });

  it("gives every meaning its own glyph: no glyph means two things", () => {
    const seen = new Map<unknown, string>();
    for (const meaning of ICON_MEANINGS) {
      const glyph = icons[meaning];
      expect(seen.get(glyph), `${meaning} reuses the glyph of ${seen.get(glyph) ?? ""}`).toBeUndefined();
      seen.set(glyph, meaning);
    }
    for (const [name, glyph] of Object.entries(glyphs)) {
      expect(seen.get(glyph), `${name} reuses the glyph of ${seen.get(glyph) ?? ""}`).toBeUndefined();
      seen.set(glyph, name);
    }
  });

  it("lists every meaning in exactly one group of the /design page", () => {
    const grouped = Object.values(ICON_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...ICON_MEANINGS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("mirrors the ways through the product and none of the media controls", () => {
    for (const meaning of ["back", "forward", "next", "previous", "external", "undo", "redo", "send", "signIn", "signOut", "sidebarOpen", "sidebarClose", "increase", "decrease"] as const) {
      expect(DIRECTIONAL.has(icons[meaning]), meaning).toBe(true);
    }
    for (const meaning of ICON_GROUPS.media) {
      expect(DIRECTIONAL.has(icons[meaning]), meaning).toBe(false);
    }
    for (const meaning of ["add", "close", "search", "more", "analytics", "warning", "share", "delete"] as const) {
      expect(DIRECTIONAL.has(icons[meaning]), meaning).toBe(false);
    }
  });

  it("imports none of the deprecated lucide aliases", () => {
    const source = readFileSync(path.join(import.meta.dirname, "../src/icons.ts"), "utf8");
    const imports = /import \{([^}]*)\} from "lucide-react"/.exec(source)?.[1] ?? "";
    expect(imports).toContain("ChartNoAxesColumn");
    for (const alias of ["AlertTriangle", "MoreHorizontal", "BarChart3", "Music2", "AlertCircle"]) expect(imports).not.toMatch(new RegExp(`\\b${alias}\\b`));
  });
});
