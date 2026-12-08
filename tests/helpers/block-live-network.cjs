'use strict';
// Tests must NEVER reach the live Firebase project (b3-games). Pages hard-code live function URLs, so a test that loads a
// page with fake tokens would otherwise send real requests and fill the live logs with 500/401 errors
// (live bug 2026-12-08: tests/teacher-center-auth-browser.test.cjs called studentRewardsTeacher with fake tokens).
// Call this FIRST on every page/context a test opens (later page.route() calls take priority over it).
// Cloud Functions get an empty harmless answer; every other Firebase/Google backend host is refused.
const FUNCTIONS=/^https:\/\/(us-central1-[a-z0-9-]+\.cloudfunctions\.net|[a-z0-9-]+\.a\.run\.app|[a-z0-9-]+\.run\.app)\//;
const DATABASE=/^https:\/\/[a-z0-9-]+(-default-rtdb)?\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)\//;
async function blockLiveNetwork(target){
 const blocked=[];
 await target.route(u=>FUNCTIONS.test(u.href)||DATABASE.test(u.href),route=>{
  const req=route.request();blocked.push(req.method()+' '+req.url());
  if(!FUNCTIONS.test(req.url()))return route.abort();
  const cors={'access-control-allow-origin':req.headers().origin||'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST, GET, OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  return route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify({ok:true,count:0,items:[]})});
 });
 return blocked;
}
module.exports={blockLiveNetwork,FUNCTIONS,DATABASE};
