/**
 * The loading-time script (programme H3.2, contract H3 appendix A): inline, so with the switch off (lib/flags.ts,
 * `webVitalsEnabled`) no byte of it ships and with it on no bundle carries it. One report when the page is left, at most
 * one per opened page: `POST /api/collect` with the kind of page ("*" for names and numbers) and up to three rounded
 * values (features/vitals/report.ts). No cookie, no identifier, nothing written to the device; nothing at all with Global
 * Privacy Control or Do Not Track, from a background tab, on the checkout and on booking pages, on a paused page and on
 * an address nobody has. That last one is noted when the page has loaded, and at the start where the browser drew the
 * page before the script ran (lib/use-head-script.ts): a click to another page takes the mark away, and the mistyped
 * address must not travel with what is sent afterwards. The two marks it looks for (`data-page-paused`, `data-missing`)
 * belong to one file each (marks.test.ts): an attribute of the same name anywhere else would silence that page and the
 * one before it. A page left without a main content tells no movement either: an address that only sends on ("/app"
 * without a session) would count as one that stands still.
 *
 * It holds no back-tick, no `${` and no backslash, so it goes into the template literal as it is; script.test.ts runs it.
 * `own` 1: a creator page (its address has no language in front, and every word of it is a name).
 */
export const vitalsScript = (own: 0 | 1): string => `(function(own){
var doc=document,nav=navigator,Observer=window.PerformanceObserver,start=location.pathname;
var parts=start.split("/").slice(own?1:2).filter(Boolean),known=Observer&&Observer.supportedEntryTypes||[];
if(nav.globalPrivacyControl===true||nav.doNotTrack==="1"||doc.visibilityState!=="visible"||quiet())return;
if(!own&&parts[0]==="checkout"||parts.indexOf("termin",own)>-1)return;
var route=(own?"/u/":"/")+parts.map(function(part,at){return part==="media-kit"||!own&&(!at||at<2&&/^(app|admin)$/.test(parts[0]))?part:"*"}).join("/");
var lcp=-1,slow={},met=false,moves=false,cls=0,shift,first,last=-1e4,watched=[],sent=false,closing=false;
function watch(type,take,least){
if(known.indexOf(type)<0)return false;
try{var one=new Observer(function(list){list.getEntries().forEach(take)});
one.observe({type:type,buffered:true,durationThreshold:least});watched.push([one,take]);return true}catch(e){return false}
}
function quiet(){return doc.querySelector("[data-page-paused],[data-missing]")}
function away(){if(location.pathname!==start)send();return sent&&!closing}
function paint(entry){if(!away())lcp=entry.startTime}
function act(entry){if(!away()&&entry.interactionId){met=true;slow[entry.interactionId]=Math.max(slow[entry.interactionId]||0,entry.duration)}}
function move(entry){
if(away()||entry.hadRecentInput)return;
if(entry.startTime-last>1e3||entry.startTime-first>5e3){shift=0;first=entry.startTime}
last=entry.startTime;shift+=entry.value;cls=Math.max(cls,shift);
}
function step(value,by,most){return Math.min(Math.round(value/by),most/by)*by}
function send(){
if(sent)return;
sent=closing=true;
watched.forEach(function(one){if(location.pathname===start)one[0].takeRecords().forEach(one[1]);one[0].disconnect()});
closing=false;
if(quiet()||lcp<0&&!met)return;
var event={t:"w",p:route},times=Object.values(slow).sort(function(a,b){return b-a});
if(lcp>=0){event.l=step(lcp,100,1e4);if(moves)event.c=step(cls*100,1,50)}
if(met)event.i=step(times[Math.min(times.length-1,Math.floor((performance.interactionCount||times.length)/50))],25,1e3);
try{fetch("/api/collect",{method:"POST",body:JSON.stringify(event),keepalive:true,credentials:"omit",referrerPolicy:"origin"}).catch(function(){})}catch(e){}
}
watch("largest-contentful-paint",paint);
if(watch("event",act,40))watch("first-input",act);
moves=watch("layout-shift",move);
doc.addEventListener("DOMContentLoaded",function(){if(quiet())sent=true});
doc.addEventListener("visibilitychange",function(){if(doc.visibilityState==="hidden")send()});
addEventListener("pagehide",send);
})(${own});`;
