/* Student Report time periods. Pure functions, no network, no page access.
   The choices "today" and "yesterday" are whole New York school days (midnight to midnight, the same day the
   Chayus Meter records under); "7", "14" and "30" stay rolling days back from now; "0" is all time.
   A range is {since, until, day, ...}: since is included, until is not (0 = no limit), day is 'YYYY-MM-DD' for one day, else ''. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.B3ReportPeriod=api;
})(typeof self!=='undefined'?self:this,function(){
'use strict';
const DAY=86400000,TZ='America/New_York';
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const partsOf=ms=>{const p={};fmt.formatToParts(new Date(ms)).forEach(x=>{p[x.type]=x.value});return p};
function dayOf(ms){const p=partsOf(ms);return p.year+'-'+p.month+'-'+p.day}
/* How far New York's clock is from UTC at that moment (changes with summer time). */
function offsetAt(ms){const p=partsOf(ms);return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)-Math.floor(ms/1000)*1000}
/* The moment a New York day begins. */
function startOf(day){const wall=Date.parse(day+'T00:00:00Z');return wall-offsetAt(wall-offsetAt(wall))}
function shiftDay(day,n){return new Date(Date.parse(day+'T12:00:00Z')+n*DAY).toISOString().slice(0,10)}
/* Whole calendar days from one moment to another, in New York. */
function daysBetween(from,to){return Math.round((Date.parse(dayOf(to)+'T12:00:00Z')-Date.parse(dayOf(from)+'T12:00:00Z'))/DAY)}

/* value = the <select> value, text = its label. phrase reads inside a sentence; label names the real date, so a saved file still makes sense later. */
function range(value,text,now=Date.now()){
 if(value==='today'||value==='yesterday'){
  const today=dayOf(now),day=value==='today'?today:shiftDay(today,-1);
  const date=new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',year:'numeric'});
  return {since:startOf(day),until:startOf(shiftDay(day,1)),day,phrase:value,label:(value==='today'?'Today':'Yesterday')+' – '+date,fileDay:day};
 }
 const days=Number(value)||0;
 return {since:days?now-days*DAY:0,until:0,day:'',phrase:String(text||'').toLowerCase(),label:String(text||''),fileDay:new Date(now).toISOString().slice(0,10)};
}
/* For tools that save one entry per New York school day ('YYYY-MM-DD'). The day a rolling period starts in counts in full,
   the same way the Chayus Meter shows it. */
const inDays=(r,day)=>r.day?day===r.day:!r.since||String(day)>=dayOf(r.since);
const within=(r,t)=>{t=Number(t)||0;return !!t&&t>=r.since&&(!r.until||t<r.until)};
/* For tools that save only running totals and the last time used:
   'used' that day, 'none' (not used), or 'unknown' (used again after that day, which replaced the older time). */
function dayUse(r,last){last=Number(last)||0;return within(r,last)?'used':last&&r.until&&last>=r.until?'unknown':'none'}

return {range,within,inDays,dayUse,dayOf,startOf,shiftDay,daysBetween};
});
