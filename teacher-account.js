window.B3TeacherAccountReady=new Promise(done=>{
// Not confirmed as a teacher: the page goes on as a boy. game-gate.js opens it again if he turns out to be a teacher after all.
const resolve=account=>{if(!(account.user&&account.authorized)&&window.__B3_PAGE_AS_BOY__===undefined)window.__B3_PAGE_AS_BOY__=true;else if(account.user&&account.authorized&&window.__B3_PAGE_AS_BOY__===undefined)window.__B3_PAGE_AS_BOY__=false;done(account)};
const deadline=Date.now()+10000;
const wait=()=>{if(window.B3SiteSettings)window.B3SiteSettings.onAuthStateChanged((user,authorized,access)=>resolve({user,authorized,access}));else if(Date.now()<deadline)setTimeout(wait,100);else resolve({authorized:false});};
wait();setTimeout(()=>resolve({authorized:false}),10000);
});