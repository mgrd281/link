import "server-only";

import type { BookingHours } from "@linkyo/blocks/booking";
import { getTranslations } from "next-intl/server";

import { addDays, dayIn, isTimeZone, weekdayOf } from "@/lib/time/zoned-core";

import { blockLang, daysText } from "./block-text";
import type { BookingLang } from "./format";

/**
 * Whether a studio is open right now (programme D4 item 3, ADR 0110 §7): one line in the booking block's week list.
 *
 * The page is cached, so its HTML holds only words that are always true ("Das sind auch die Öffnungszeiten",
 * `OpeningLine` in directions/shared/booking-parts.tsx). The state is worked out in the visitor's browser by the few
 * lines of script below, written into the page itself and only into pages that have opening hours, as the visit counter
 * is (features/analytics/beacon-script.ts): no module in any bundle, so every other page carries not one byte of it.
 *
 * The script goes by the next fourteen real days the database hands out (`booking_opening_days`: holidays, days off,
 * special days and hours off are in them already), on the studio's clock, whatever the visitor's zone. A day it does not
 * know (an old copy of the page) keeps the resting words. It writes nothing but the line's words and its `data-open`,
 * and reads nothing but the clock.
 */

/** The next days in the studio's zone: the date, its weekday's short word, its ranges in minutes after midnight. */
export type OpeningDays = [day: string, weekday: string, ranges: [number, number][]][];

/** As many days as `booking_opening_days` can hand out. */
const MAX_DAYS = 31;
/** As many days as `booking_hours_for` asks it for. */
const DAYS = 14;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isMinute = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1440;
/** A real calendar date: "2027-02-30" is none. */
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
/** ISO weekday of a date: 1 Monday … 7 Sunday. */
const isoWeekday = (day: string): number => weekdayOf(day) || 7;

/** The ranges of a day, each after the one before (they may touch), or null. */
function readRanges(raw: unknown): [number, number][] | null {
  if (!Array.isArray(raw)) return null;
  const ranges: [number, number][] = [];
  let end = 0;
  for (const range of raw as unknown[]) {
    if (!Array.isArray(range) || range.length !== 2) return null;
    const [from, to] = range as unknown[];
    if (!isMinute(from) || !isMinute(to) || from < end || from >= to) return null;
    ranges.push([from, to]);
    end = to;
  }
  return ranges;
}

/** `hours.opening` of public_page_extras(), read strictly; null for anything else (then the page has no line). */
export function readOpening(rawHours: unknown, lang: BookingLang): { zone: string; days: OpeningDays } | null {
  if (!isRecord(rawHours) || typeof rawHours.timeZone !== "string" || !isTimeZone(rawHours.timeZone)) return null;
  const { opening } = rawHours;
  if (!Array.isArray(opening) || opening.length < 1 || opening.length > MAX_DAYS) return null;
  const days: OpeningDays = [];
  for (const entry of opening as unknown[]) {
    if (!isRecord(entry) || !isDay(entry.day)) return null;
    const before = days.at(-1);
    if (before && addDays(before[0], 1) !== entry.day) return null;
    const ranges = readRanges(entry.ranges);
    if (!ranges) return null;
    const weekday = isoWeekday(entry.day);
    days.push([entry.day, daysText(lang, { from: weekday, to: weekday }), ranges]);
  }
  return { zone: rawHours.timeZone, days };
}

/**
 * What the page runs. `o.z` the zone, `o.d` the days, `o.w` the words. Ranges that touch, over midnight too, count as
 * one. The states: open ("bis 20:00", or no end when it lies more than a day ahead or past the last day it knows),
 * opens today, opens within six days, closed. opening.test.ts runs it against a fake page.
 */
const SOURCE = `(function(o){
var doc=document,all=[];
o.d.forEach(function(x,n){x[2].forEach(function(r){
var s=n*1440+r[0],e=n*1440+r[1],l=all[all.length-1];
if(l&&l[1]===s)l[1]=e;else all.push([s,e])})});
function two(n){return(n<10?"0":"")+n}
function clock(m){m=m%1440||(m?1440:0);return two(Math.floor(m/60))+":"+two(m%60)}
function state(){
var p={},i=0,k,s,e,now;
new Intl.DateTimeFormat("en-CA",{timeZone:o.z,calendar:"gregory",numberingSystem:"latn",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).formatToParts(new Date()).forEach(function(x){p[x.type]=x.value});
while(i<o.d.length&&o.d[i][0]!==p.year+"-"+p.month+"-"+p.day)i++;
if(i===o.d.length)return null;
now=i*1440+ +p.hour*60+ +p.minute;
for(k=0;k<all.length;k++){
s=all[k][0];e=all[k][1];
if(now>=e)continue;
if(now>=s)return{open:true,text:e-now>1440||e===o.d.length*1440?o.w.always:o.w.open.replace("{time}",clock(e))};
if(Math.floor(s/1440)-i>6)break;
if(Math.floor(s/1440)===i)return{open:false,text:o.w.today.replace("{time}",s%1440?clock(s):"00:00")};
return{open:false,text:o.w.day.replace("{day}",o.d[Math.floor(s/1440)][1]).replace("{time}",s%1440?clock(s):"00:00")}}
return{open:false,text:o.w.closed}}
function draw(){
if(doc.hidden)return;
var now=null;try{now=state()}catch(e){}
[].forEach.call(doc.querySelectorAll("[data-opening]"),function(line){
line.lastElementChild.textContent=now?now.text:o.w.label;
if(now&&now.open)line.setAttribute("data-open","");else line.removeAttribute("data-open")})}
function start(){draw();setInterval(draw,30000);doc.addEventListener("visibilitychange",draw)}
if(doc.readyState==="complete")start();else addEventListener("load",start)
})`;

/**
 * The inline script for a page, or null without opening hours: the words from `creator.opening` in the page's language
 * (`{time}` and `{day}` are the script's to fill), the argument as JSON with "<" escaped so it cannot end the tag.
 */
export async function openingScript(rawHours: unknown, locale: string): Promise<string | null> {
  const lang = blockLang(locale);
  const opening = readOpening(rawHours, lang);
  if (!opening) return null;
  const t = await getTranslations({ locale: lang, namespace: "creator.opening" });
  const word = (key: "label" | "open" | "always" | "today" | "day" | "closed") => String(t.raw(key));
  const w = { label: word("label"), open: word("open"), always: word("always"), today: word("today"), day: word("day"), closed: word("closed") };
  return `${SOURCE}(${JSON.stringify({ z: opening.zone, d: opening.days, w }).replace(/</g, "\\u003c")});`;
}

/** The weekly hours of the sample page with fourteen days from `now`, in the shape the database answers. */
export function sampleOpening(hours: BookingHours, now: Date): { timeZone: string; days: BookingHours["days"]; opening: { day: string; ranges: [number, number][] }[] } {
  const today = dayIn(hours.timeZone, now);
  const opening = Array.from({ length: DAYS }, (_, index) => {
    const day = addDays(today, index);
    return { day, ranges: hours.days.find((entry) => entry.weekday === isoWeekday(day))?.ranges ?? [] };
  });
  return { timeZone: hours.timeZone, days: hours.days, opening };
}
