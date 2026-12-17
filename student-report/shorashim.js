/* Student Report: one boy's Shorashim numbers for the chosen time period. Pure functions, no network, no page access.
   old = the older Shorashim page's record (posukPractice/shorashimLearning): running totals, plus stats.daily[day] = {a answers, r right, s seconds}
         for each day since Nov 29, 2026.
   neu = the new Shorashim page's record (shorashimPath, boys use it since Dec 14, 2026): profile, words, daily[day] = {done, right, seconds}.
   Everything named for the period (recent, mastered, answers, right, secs, days) is only from the chosen period; everything under "all" is all time. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./period.js'):root.B3ReportPeriod);
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.B3ReportShorashim=api;
})(typeof self!=='undefined'?self:this,function(P){
'use strict';
const DAILY_FROM='2026-11-29'; // the first whole day the older page kept minutes and answers per day
const obj=v=>v&&typeof v==='object'?v:{};
const n=v=>Number(v)||0;

function sum(old,neu,R){
 old=obj(old);neu=obj(neu);
 const cards=Object.values(obj(old.cards)).filter(c=>c&&c.learnedAt),words=Object.values(obj(neu.words)).filter(w=>w&&w.s==='mastered');
 const profile=obj(neu.profile),oldLast=Math.max(n(old.lastActive),...cards.map(c=>n(c.learnedAt))),newLast=n(profile.lastActive);
 const daily={},add=(day,a,r,s)=>{if(!P.inDays(R,day)||!(a||s))return;const d=daily[day]=daily[day]||{day,answers:0,right:0,secs:0};d.answers+=a;d.right+=r;d.secs+=s};
 Object.entries(obj(obj(old.stats).daily)).forEach(([day,x])=>{x=obj(x);add(day,n(x.a),n(x.r),n(x.s))});
 Object.entries(obj(neu.daily)).forEach(([day,x])=>{x=obj(x);add(day,n(x.done),n(x.right),n(x.seconds))});
 const all={cards:cards.length,mastered:words.length,games:n(old.gamesPlayed),secs:n(old.totalActiveSeconds)+n(profile.totalActiveSeconds)};
 const last=Math.max(oldLast,newLast);
 if(!last&&!all.cards&&!all.mastered&&!all.games&&!all.secs&&!Object.keys(daily).length)return null;
 const days=Object.values(daily).sort((a,b)=>a.day<b.day?-1:1),total=k=>days.reduce((t,d)=>t+d[k],0);
 if(!R.since)return {...all,all,recent:all.cards,days,last};
 const recent=cards.filter(c=>P.within(R,c.learnedAt)).length;
 // Words he already knew in the first test are not something he learned in this period.
 const mastered=words.filter(w=>w.masteredOn&&w.src!=='placed'&&P.inDays(R,w.masteredOn)).length;
 const use=recent||mastered||days.length||P.within(R,newLast)?'used':P.dayUse(R,oldLast);
 if(use==='none')return null;
 return {recent,mastered,answers:total('answers'),right:total('right'),secs:total('secs'),days,use,last,all,
  partial:!R.day&&P.dayOf(R.since)<DAILY_FROM&&n(old.totalActiveSeconds)>0};
}
/* Under a minute still says 1; nothing says 0. */
const minutes=secs=>secs>0?Math.max(1,Math.round(secs/60)):0;
return {sum,minutes,DAILY_FROM};
});
