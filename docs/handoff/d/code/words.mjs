import fs from "node:fs";
const dir = "/home/user/link-prod/apps/web/src/messages/";
const m = Object.fromEntries(["de","en","ar"].map((l)=>[l,JSON.parse(fs.readFileSync(dir+l+".json","utf8"))]));
const get=(o,p)=>p.split(".").reduce((a,k)=>a?.[k],o);
const walk=(p)=>{const v=get(m.de,p); if(v&&typeof v==="object"){for(const k of Object.keys(v))walk(p+"."+k);}else{console.log(p);for(const l of ["de","en","ar"])console.log("  "+l+": "+get(m[l],p));}};
for(const p of process.argv.slice(2))walk(p);
