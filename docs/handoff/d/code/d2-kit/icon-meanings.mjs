// The one table behind D2.4: what every directly imported lucide glyph means.
// Glyphs of the registry (`icons`) are not listed: the codemod reads packages/ui/src/icons.ts for them.

/** Meanings used on a few screens: named exports of packages/ui/src/glyphs.ts (`import { upIcon } from "@linkyo/ui"`). */
export const GLYPHS = {
  // Moves and ways
  upIcon: ["ArrowUp", "The next place up in a list."],
  downIcon: ["ArrowDown", "The next place down in a list, or further down this page."],
  collapseIcon: ["ChevronUp", "Fold what is open (`icons.expand` opens it)."],
  pickIcon: ["ChevronsUpDown", "The system's own list opens (a picker row)."],
  // Actions
  addImageIcon: ["ImagePlus", "Add or upload a picture."],
  saveImageIcon: ["ImageDown", "Save this as a picture."],
  addPersonIcon: ["UserPlus", "Add a person."],
  removePersonIcon: ["UserMinus", "Take a person out."],
  duplicateIcon: ["CopyPlus", "Make a second one of this."],
  pasteIcon: ["ClipboardPaste", "Paste from the clipboard."],
  importIcon: ["Import", "Take over from another place."],
  printIcon: ["Printer", "Print."],
  startOverIcon: ["RotateCcw", "Back to the start: reset a design, play a demo again, take a decision back."],
  refundIcon: ["ReceiptText", "Money paid back."],
  disconnectIcon: ["Unlink", "End a connection to a service."],
  adjustIcon: ["SlidersHorizontal", "Open the controls."],
  focalPointIcon: ["Crosshair", "The part of a picture that must stay in view."],
  // States
  onHoldIcon: ["CirclePause", "Paused by its owner."],
  pendingIcon: ["Hourglass", "Still to come."],
  deadlineIcon: ["AlarmClock", "A date that must be met."],
  todoIcon: ["Circle", "A step that has not started."],
  currentIcon: ["CircleDot", "The step or change that is under way."],
  unfinishedIcon: ["CircleDashed", "Something is missing."],
  noResultsIcon: ["SearchX", "Looked for and not found."],
  offlineIcon: ["WifiOff", "No connection."],
  noImageIcon: ["ImageOff", "A picture without what it needs."],
  personOnIcon: ["UserCheck", "This person counts, is assigned or may go on."],
  personOffIcon: ["UserX", "This person is stopped, refused or did not come."],
  draftIcon: ["FilePen", "A page still being written."],
  draftTextIcon: ["FileWarning", "A legal text that is not checked yet."],
  launchedIcon: ["Rocket", "Published pages, counted."],
  testIcon: ["FlaskConical", "A test or sample data."],
  // Safety
  riskIcon: ["ShieldAlert", "A safety matter that needs a look."],
  unprotectIcon: ["ShieldOff", "Lift a protection."],
  noAccessIcon: ["ShieldX", "This area is closed to you."],
  keyIcon: ["KeyRound", "Sign-in and its second step."],
  privacyIcon: ["LockKeyhole", "Data protection."],
  legalIcon: ["Scale", "The legal side: imprint, rules, a licence."],
  decisionIcon: ["Gavel", "A decision with its reasons."],
  cancelContractIcon: ["FileX", "End a contract."],
  // Areas and things
  mediaKitIcon: ["FileUser", "The media kit."],
  visibilityIcon: ["View", "Who can see the page."],
  profileIcon: ["CircleUserRound", "Your own account's row."],
  languageIcon: ["Languages", "A language or a translation."],
  mobileIcon: ["Smartphone", "A phone."],
  tabletIcon: ["Tablet", "A tablet."],
  laptopIcon: ["Laptop", "A computer."],
  shortcutsIcon: ["Keyboard", "Keyboard shortcuts."],
  commandIcon: ["Command", "The command key."],
  allIcon: ["LayoutGrid", "Everything, unfiltered."],
  galleryIcon: ["Images", "Several pictures."],
  orderIcon: ["ListOrdered", "The order of things."],
  footerIcon: ["PanelBottom", "The foot of a page."],
  bioIcon: ["TextQuote", "The few words about you."],
  handleIcon: ["AtSign", "Social profiles."],
  chatIcon: ["MessageCircle", "A chat."],
  clientsIcon: ["Building2", "Clients and brands."],
  quoteIcon: ["MessageSquareQuote", "What others say."],
  numberIcon: ["Hash", "A figure."],
  audienceIcon: ["PersonStanding", "Who the audience is."],
  engagementIcon: ["Activity", "How much people react."],
  rateIcon: ["Coins", "What a job costs."],
  unlimitedIcon: ["Infinity", "Without a limit."],
  recurringIcon: ["Repeat", "Comes back every month."],
  ticketIcon: ["Ticket", "Tickets for a date."],
  remindIcon: ["BellRing", "Tell me when it starts."],
  ratingIcon: ["Star", "Stars: a rating or a repository's count."],
  noRatingIcon: ["StarOff", "Hide the stars."],
  verificationIcon: ["SearchCheck", "Checked and nothing open."],
  craftedIcon: ["PenTool", "Made by a person, beside the AI's mark; a drawn motion, beside a film."],
  recordingIcon: ["CirclePlay", "A recorded run, shown again."],
  hostingIcon: ["Server", "Where the data lies."],
  hintIcon: ["Lightbulb", "A hint."],
  thanksIcon: ["HandHeart", "Made for you."],
  celebrateIcon: ["PartyPopper", "It worked, and it is a moment."],
  stepByStepIcon: ["Footprints", "One question after the other."],
  tryIcon: ["MousePointerClick", "Try it right here."],
  pointerIcon: ["MousePointer2", "The pointer a demo draws."],
  premiumIcon: ["Gem", "The paid plan (the old direction boards only)."],
  vividIcon: ["PaintBucket", "The page filled with its colour."],
  customColorIcon: ["SwatchBook", "A colour of your own."],
  // Moved out of `icons`: no screen read them there, and every page loaded them
  workIcon: ["BriefcaseBusiness", "Work and offers."],
  gamingIcon: ["Gamepad2", "A streamer."],
  timezoneIcon: ["Earth", "A time zone."],
  availabilityIcon: ["CalendarCheck2", "When someone has time."],
  skipForwardIcon: ["SkipForward", "The next one in a player."],
  skipBackIcon: ["SkipBack", "The one before in a player."],
  // Theme (D2.5 uses the same three)
  themeLightIcon: ["Sun", "Light."],
  themeDarkIcon: ["Moon", "Dark."],
  themeAutoIcon: ["SunMoon", "As the device is set."],
};

/** Duplicates of a glyph Linkyo already has: replaced by it, so the picture changes there (named in the contract), then banned. */
export const REPLACE = {
  ExternalLink: "icons.external",
  Share2: "icons.share",
  PenLine: "icons.edit",
  PencilLine: "icons.edit",
  RotateCw: "icons.refresh",
  ArrowDownUp: "icons.sort",
  FileX2: "cancelContractIcon",
  Monitor: "laptopIcon",
};

/**
 * Pictogram tables: a content key (a page kind, a block type, a link's icon, a log entry) → its glyph. They name dozens
 * of things that are content, not interface meanings, so they import lucide directly; the ban on duplicates still holds.
 * A table is a file whose name ends in `-icons.ts(x)`; Laufbahn's own tables keep their switch-off.
 */
export const TABLE_FILE = /-icons\.tsx?$/;
/** Untouched by the codemod: the Chili Massage files and Laufbahn (whose rendering is frozen). */
export const LEAVE = /features\/previews\/chili|features\/directions\/poster\/laufbahn/;
