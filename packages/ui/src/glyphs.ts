/**
 * Meanings used on a few screens, one glyph each (ADR 0127, D2.4). `icons` (./icons.ts) holds the shared vocabulary in one
 * object, which every page that draws an icon loads whole; these are single names, so a page loads only those it draws.
 * A meaning that more than a few areas share moves to `icons`; a table of pictograms for content (a page kind, a block type)
 * lives beside its screen in a file named `*-icons.ts`, the one place outside the kit where lucide is imported directly.
 *
 * Re-exports only: no constant, no object, or the bundler would keep them all.
 */
/** The next place up in a list. */
export { ArrowUp as upIcon } from "lucide-react";
/** The next place down in a list, or further down this page. */
export { ArrowDown as downIcon } from "lucide-react";
/** Fold what is open (`icons.expand` opens it). */
export { ChevronUp as collapseIcon } from "lucide-react";
/** The system's own list opens (a picker row). */
export { ChevronsUpDown as pickIcon } from "lucide-react";
/** Add or upload a picture. */
export { ImagePlus as addImageIcon } from "lucide-react";
/** Save this as a picture. */
export { ImageDown as saveImageIcon } from "lucide-react";
/** Add a person. */
export { UserPlus as addPersonIcon } from "lucide-react";
/** Take a person out. */
export { UserMinus as removePersonIcon } from "lucide-react";
/** Make a second one of this. */
export { CopyPlus as duplicateIcon } from "lucide-react";
/** Paste from the clipboard. */
export { ClipboardPaste as pasteIcon } from "lucide-react";
/** Take over from another place. */
export { Import as importIcon } from "lucide-react";
/** Print. */
export { Printer as printIcon } from "lucide-react";
/** Back to the start: reset a design, play a demo again, take a decision back. */
export { RotateCcw as startOverIcon } from "lucide-react";
/** Money paid back. */
export { ReceiptText as refundIcon } from "lucide-react";
/** End a connection to a service. */
export { Unlink as disconnectIcon } from "lucide-react";
/** Open the controls. */
export { SlidersHorizontal as adjustIcon } from "lucide-react";
/** The part of a picture that must stay in view. */
export { Crosshair as focalPointIcon } from "lucide-react";
/** Paused by its owner. */
export { CirclePause as onHoldIcon } from "lucide-react";
/** Still to come. */
export { Hourglass as pendingIcon } from "lucide-react";
/** A date that must be met. */
export { AlarmClock as deadlineIcon } from "lucide-react";
/** A step that has not started. */
export { Circle as todoIcon } from "lucide-react";
/** The step or change that is under way. */
export { CircleDot as currentIcon } from "lucide-react";
/** Something is missing. */
export { CircleDashed as unfinishedIcon } from "lucide-react";
/** Looked for and not found. */
export { SearchX as noResultsIcon } from "lucide-react";
/** No connection. */
export { WifiOff as offlineIcon } from "lucide-react";
/** A picture without what it needs. */
export { ImageOff as noImageIcon } from "lucide-react";
/** This person counts, is assigned or may go on. */
export { UserCheck as personOnIcon } from "lucide-react";
/** This person is stopped, refused or did not come. */
export { UserX as personOffIcon } from "lucide-react";
/** A page still being written. */
export { FilePen as draftIcon } from "lucide-react";
/** A legal text that is not checked yet. */
export { FileWarning as draftTextIcon } from "lucide-react";
/** Published pages, counted. */
export { Rocket as launchedIcon } from "lucide-react";
/** A test or sample data. */
export { FlaskConical as testIcon } from "lucide-react";
/** A safety matter that needs a look. */
export { ShieldAlert as riskIcon } from "lucide-react";
/** Lift a protection. */
export { ShieldOff as unprotectIcon } from "lucide-react";
/** This area is closed to you. */
export { ShieldX as noAccessIcon } from "lucide-react";
/** Sign-in and its second step. */
export { KeyRound as keyIcon } from "lucide-react";
/** Data protection. */
export { LockKeyhole as privacyIcon } from "lucide-react";
/** The legal side: imprint, rules, a licence. */
export { Scale as legalIcon } from "lucide-react";
/** A decision with its reasons. */
export { Gavel as decisionIcon } from "lucide-react";
/** End a contract. */
export { FileX as cancelContractIcon } from "lucide-react";
/** The media kit. */
export { FileUser as mediaKitIcon } from "lucide-react";
/** Who can see the page. */
export { View as visibilityIcon } from "lucide-react";
/** Your own account's row. */
export { CircleUserRound as profileIcon } from "lucide-react";
/** A language or a translation. */
export { Languages as languageIcon } from "lucide-react";
/** A phone. */
export { Smartphone as mobileIcon } from "lucide-react";
/** A tablet. */
export { Tablet as tabletIcon } from "lucide-react";
/** A computer. */
export { Laptop as laptopIcon } from "lucide-react";
/** Keyboard shortcuts. */
export { Keyboard as shortcutsIcon } from "lucide-react";
/** The command key. */
export { Command as commandIcon } from "lucide-react";
/** Everything, unfiltered. */
export { LayoutGrid as allIcon } from "lucide-react";
/** Several pictures. */
export { Images as galleryIcon } from "lucide-react";
/** The order of things. */
export { ListOrdered as orderIcon } from "lucide-react";
/** The foot of a page. */
export { PanelBottom as footerIcon } from "lucide-react";
/** The few words about you. */
export { TextQuote as bioIcon } from "lucide-react";
/** Social profiles. */
export { AtSign as handleIcon } from "lucide-react";
/** A chat. */
export { MessageCircle as chatIcon } from "lucide-react";
/** Clients and brands. */
export { Building2 as clientsIcon } from "lucide-react";
/** What others say. */
export { MessageSquareQuote as quoteIcon } from "lucide-react";
/** A figure. */
export { Hash as numberIcon } from "lucide-react";
/** Who the audience is. */
export { PersonStanding as audienceIcon } from "lucide-react";
/** How much people react. */
export { Activity as engagementIcon } from "lucide-react";
/** What a job costs. */
export { Coins as rateIcon } from "lucide-react";
/** Without a limit. */
export { Infinity as unlimitedIcon } from "lucide-react";
/** Comes back every month. */
export { Repeat as recurringIcon } from "lucide-react";
/** Tickets for a date. */
export { Ticket as ticketIcon } from "lucide-react";
/** Tell me when it starts. */
export { BellRing as remindIcon } from "lucide-react";
/** Stars: a rating or a repository's count. */
export { Star as ratingIcon } from "lucide-react";
/** Hide the stars. */
export { StarOff as noRatingIcon } from "lucide-react";
/** Checked and nothing open. */
export { SearchCheck as verificationIcon } from "lucide-react";
/** Made by a person, beside the AI's mark; a drawn motion, beside a film. */
export { PenTool as craftedIcon } from "lucide-react";
/** A recorded run, shown again. */
export { CirclePlay as recordingIcon } from "lucide-react";
/** Where the data lies. */
export { Server as hostingIcon } from "lucide-react";
/** A hint. */
export { Lightbulb as hintIcon } from "lucide-react";
/** Made for you. */
export { HandHeart as thanksIcon } from "lucide-react";
/** It worked, and it is a moment. */
export { PartyPopper as celebrateIcon } from "lucide-react";
/** One question after the other. */
export { Footprints as stepByStepIcon } from "lucide-react";
/** Try it right here. */
export { MousePointerClick as tryIcon } from "lucide-react";
/** The pointer a demo draws. */
export { MousePointer2 as pointerIcon } from "lucide-react";
/** The paid plan (the old direction boards only). */
export { Gem as premiumIcon } from "lucide-react";
/** The page filled with its colour. */
export { PaintBucket as vividIcon } from "lucide-react";
/** A colour of your own. */
export { SwatchBook as customColorIcon } from "lucide-react";
/** Work and offers. */
export { BriefcaseBusiness as workIcon } from "lucide-react";
/** A streamer. */
export { Gamepad2 as gamingIcon } from "lucide-react";
/** A time zone. */
export { Earth as timezoneIcon } from "lucide-react";
/** When someone has time. */
export { CalendarCheck2 as availabilityIcon } from "lucide-react";
/** The next one in a player. */
export { SkipForward as skipForwardIcon } from "lucide-react";
/** The one before in a player. */
export { SkipBack as skipBackIcon } from "lucide-react";
/** Light. */
export { Sun as themeLightIcon } from "lucide-react";
/** Dark. */
export { Moon as themeDarkIcon } from "lucide-react";
/** As the device is set. */
export { SunMoon as themeAutoIcon } from "lucide-react";
/** People who signed up to hear from the page's owner (the fan list). */
export { HeartHandshake as fansIcon } from "lucide-react";
/** An e-mail is on its way to you. */
export { MailCheck as mailSentIcon } from "lucide-react";
/** An AI assistant of your own that is connected (`icons.ai` is Linkyo's). */
export { Bot as assistantIcon } from "lucide-react";
