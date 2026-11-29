/**
 * MERGE THIS FILE INTO YOUR EXISTING Firebase Functions project.
 * It preserves the existing Student Rewards username + PIN login while the
 * website itself is hosted on GitHub Pages.
 *
 * Requires dependencies already used by the B3 project:
 *   firebase-admin
 *   firebase-functions
 *
 * Deploy after merging:
 *   firebase deploy --only functions:studentRewardsLogin,functions:studentRewardsRedeem,functions:studentRewardsCancel
 */
const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const crypto = require("crypto");
const {resolveStudent}=require("./student-login-core.cjs");
const studentTools=require('./student-tool-policy.js');
const rewardsStore=require('./rewards-store.cjs');
const {cancelRedemption}=require("./rewards-cancel-core.cjs");
const purchase=require("./rewards-purchase-core.cjs");
const notify=require("./rewards-notify.cjs");
if (!admin.apps.length) admin.initializeApp();
// STAGING COPY of backend/functions/student-rewards-functions.js (fun-torah-tools-staging only): refuses to run against a production
// project and only the staging site may call it. Everything else is identical to the live file.
require('./firebase-resource-targets.cjs').assertNoProductionFirebaseTarget(admin.apps[0]);
const STAGING_ORIGINS=['https://fun-torah-tools-staging.web.app',/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/];
const rtdb = admin.database();
const SR_ROOT = "studentRewards";
const DAY_MS = 24*60*60*1000;
// Store adapter for the purchase core (rewards-purchase-core.cjs).
const purchaseStore={
  get:async path=>(await rtdb.ref(path).get()).val(),
  tx:(path,fn)=>rtdb.ref(path).transaction(fn)
};
function timeMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const n=Number(value); if (Number.isFinite(n) && n>0) return n;
  const p=Date.parse(String(value||"")); return Number.isFinite(p)?p:0;
}
function cooldownText(until) {
  const mins=Math.max(1,Math.ceil(Math.max(0,timeMs(until)-Date.now())/60000));
  const days=Math.floor(mins/1440), hours=Math.floor((mins%1440)/60);
  if(days>=7){const weeks=Math.floor(days/7),rem=days%7;return `${weeks} week${weeks===1?"":"s"}${rem?`, ${rem} day${rem===1?"":"s"}`:""}`;}
  if(days>=1)return `${days} day${days===1?"":"s"}${hours?`, ${hours} hour${hours===1?"":"s"}`:""}`;
  if(hours>=1)return `${hours} hour${hours===1?"":"s"}`;
  return `${mins} min`;
}

function cors(req, res) {
  // The main staging address, or this session's own staging preview channel (same pattern as STAGING_ORIGINS).
  const origin = String(req.headers.origin || "");
  const previewOk = /^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(origin);
  res.set("Access-Control-Allow-Origin", previewOk ? origin : "https://fun-torah-tools-staging.web.app");
  res.set("Vary", "Origin");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") { res.status(204).send(""); return true; }
  return false;
}
function sha256(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}
async function siteEnabled() {
  const snap = await rtdb.ref(`${SR_ROOT}/settings/studentWebsiteEnabled`).get();
  return String(snap.val()) !== "false";
}
function safeEqual(a,b){
  try { const A=Buffer.from(String(a),"utf8"),B=Buffer.from(String(b),"utf8"); return A.length===B.length && crypto.timingSafeEqual(A,B); }
  catch { return false; }
}

const B3_REWARD_NAME_BY_ID = {
  chaim_chaikin: "Chaim Chaikin",
  mayer_chaim_chaikin: "Chaim Chaikin",
  yossi_gourarie: "Yossi Gourarie",
  sholom_huebner: "Sholom Huebner",
  sholom_dovber_huebner: "Sholom Huebner",
  moshe_lapine: "Moshe Lapine",
  kehos_notik: "Kehos Notik",
  yisroel_oirechman: "Yisroel Oirechman",
  moshe_raichman: "Moshe Raichman",
  moshe_tuvia_raichman: "Moshe Raichman",
  avrohom_rosenfeld: "Avrohom Rosenfeld",
  levi_rozmarin: "Levi Rozmarin",
  arik_traxler: "Arik Traxler",
  ari_greenberg: "Ari Greenberg",
  zev_rosenfeld: "Zev Rosenfeld",
  levi_schtroks: "Levi Schtroks",
  yisroel_aryeh_simmonds: "Yisroel Aryeh Simmonds",
  leibel_vogel: "Leibel Vogel",
  leib_wolf: "Leib Wolf"
};
const B3_ET = new Set(["chaim_chaikin","mayer_chaim_chaikin","yossi_gourarie","sholom_huebner","sholom_dovber_huebner","moshe_lapine","kehos_notik","yisroel_oirechman","moshe_raichman","moshe_tuvia_raichman","avrohom_rosenfeld","levi_rozmarin","arik_traxler"]);
const B3_WT = new Set(["ari_greenberg","zev_rosenfeld","levi_schtroks","yisroel_aryeh_simmonds","leibel_vogel","leib_wolf"]);
function slugifyName(value){return String(value||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");}
function normalizeName(value){return String(value||"").toLowerCase().replace(/[^a-z0-9]+/g,"");}
function rosterClass(id){return B3_ET.has(id)?"et":B3_WT.has(id)?"wt":"";}
async function rewardStudentForB3(b3StudentId, allowedName, enteredName){
  const targetName=B3_REWARD_NAME_BY_ID[b3StudentId] || allowedName || enteredName;
  const target=normalizeName(targetName);
  const snap=await rtdb.ref(`${SR_ROOT}/students`).get();
  const rows=snap.val()||{};
  for(const [id,s] of Object.entries(rows)){
    if(s && s.active!==false && (!s.b3StudentId||s.b3StudentId===b3StudentId) && normalizeName(s.name)===target) return {studentId:String(id),student:s};
  }
  return null;
}

exports.studentRewardsLogin = onRequest(
  { cors: STAGING_ORIGINS, region: "us-central1", memory: "256MiB" },
  async (req, res) => {
    if (cors(req,res)) return;
    if (req.method !== "POST") return res.status(405).json({error:"Use POST"});
    try {
      if (!await siteEnabled()) return res.status(423).json({error:"Student Website Temporarily Unavailable"});

      // New unified B3 Games login: full name + the same class PIN used everywhere else.
      const enteredName=String(req.body?.name || "").trim();
      const suppliedB3Id=String(req.body?.b3StudentId || "").trim().toLowerCase();
      const pin=String(req.body?.pin || "").trim();
      if(enteredName || suppliedB3Id){
        const get=async path=>(await rtdb.ref(path).get()).val();
        const identity=await resolveStudent(get,{...req.body,name:enteredName,pin,b3StudentId:suppliedB3Id});
        const b3StudentId=identity.id,allowed=identity.profile,classId=identity.classId;
        if(!studentTools.allowed(identity.cls,b3StudentId,'student-rewards'))return res.status(403).json({error:'Your teacher has turned off Student Rewards for you.'});
        if(!['et','wt'].includes(classId)&&identity.cls.toolGrants?.['student-rewards']!==true)
          return res.status(403).json({error:'Student Rewards is not enabled for your class.'});
        const rows=await get(`${SR_ROOT}/students`)||{};
        let match=null;
        const linked=Object.entries(rows).filter(([id,row])=>row&&row.active!==false&&row.b3StudentId===b3StudentId);
        if(linked.length>1)return res.status(409).json({error:'Multiple rewards accounts are linked. Ask your teacher.'});
        if(linked.length)match={studentId:linked[0][0],student:linked[0][1]};
        // Preserve existing B3 balances, but never match a generic class by name alone.
        if(!match&&['et','wt'].includes(classId)){
          const legacyMatch=await rewardStudentForB3(b3StudentId,allowed.name,enteredName);
          if(legacyMatch)match=legacyMatch;
        }
        if(!match){
          const rewardId='b3_'+sha256(b3StudentId).slice(0,28);
          const rewardClassId='b3_'+classId;
          const ref=rtdb.ref(`${SR_ROOT}/students/${rewardId}`);
          const result=await ref.transaction(current=>current||{id:rewardId,b3StudentId,name:allowed.name,initials:String(allowed.name).split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase(),classId:rewardClassId,rewardBalance:0,active:true});
          match={studentId:rewardId,student:result.snapshot.val()};
          await rtdb.ref(`${SR_ROOT}/classes/${rewardClassId}`).transaction(current=>current||{id:rewardClassId,name:identity.cls.name||classId,active:true,b3ClassId:classId});
          await rtdb.ref(`${SR_ROOT}/enrollments/${rewardClassId}/${rewardId}`).set(true);
        }
        await rtdb.ref(`${SR_ROOT}/students/${match.studentId}/b3StudentId`).set(b3StudentId);
        // Give back points from any purchase that was interrupted before its request was saved.
        await purchase.repair(purchaseStore,match.studentId).catch(err=>console.warn("purchase repair",err));
        const uid=`sr_${sha256(match.studentId).slice(0,28)}`;
        const customToken=await admin.auth().createCustomToken(uid,{
          studentRewardsStudentId:match.studentId,
          studentRewardsRole:"student",
          studentRewardsClassId:String(match.student.classId||""),
          b3StudentId,
          b3StudentName:String(allowed.name||enteredName||match.student.name||"Student"),
          b3ClassId:classId||""
        });
        return res.status(200).json({ok:true,customToken,studentId:match.studentId,b3StudentId,b3StudentName:String(allowed.name||enteredName||match.student.name||"Student"),classId:classId||""});
      }

      // Backward-compatible old Student Rewards username/PIN login.
      const username=String(req.body?.username || "").trim().toLowerCase();
      if(!username || !pin) return res.status(400).json({error:"Enter your full name and Class PIN."});
      const key=sha256(username);
      const authSnap=await rtdb.ref(`${SR_ROOT}/privateAuth/byUsername/${key}`).get();
      const authRow=authSnap.val();
      if(!authRow || !authRow.studentId || !authRow.pinHash || !safeEqual(authRow.pinHash,sha256(pin))) return res.status(401).json({error:"The username or PIN is incorrect."});
      const studentId=String(authRow.studentId);
      const studentSnap=await rtdb.ref(`${SR_ROOT}/students/${studentId}`).get();
      const student=studentSnap.val();
      if(!student || student.active===false) return res.status(403).json({error:"This student account is not active."});
      const uid=`sr_${sha256(studentId).slice(0,28)}`;
      const customToken=await admin.auth().createCustomToken(uid,{studentRewardsStudentId:studentId,studentRewardsRole:"student"});
      return res.status(200).json({ok:true,customToken,studentId});
    } catch (err) {
      console.error("studentRewardsLogin",err);
      return res.status(Number.isInteger(err.code)?err.code:500).json({error:Number.isInteger(err.code)?err.message:"Could not sign in right now."});
    }
  }
);

exports.studentRewardsRedeem = onRequest(
  { cors: STAGING_ORIGINS, region: "us-central1", memory: "256MiB" },
  async (req, res) => {
    if (cors(req,res)) return;
    if (req.method !== "POST") return res.status(405).json({error:"Use POST"});
    try {
      if (!await siteEnabled()) return res.status(423).json({error:"Student Website Temporarily Unavailable"});
      const header = String(req.headers.authorization || "");
      if (!header.startsWith("Bearer ")) return res.status(401).json({error:"Please sign in again."});
      const decoded = await admin.auth().verifyIdToken(header.slice(7));
      const studentId = decoded.studentRewardsStudentId;
      if (!studentId || decoded.studentRewardsRole !== "student") return res.status(403).json({error:"Student sign-in required."});
      const rewardId = String(req.body?.rewardId || "");
      const rewardSnap = await rtdb.ref(`${SR_ROOT}/rewards/${rewardId}`).get();
      const reward = rewardSnap.val();
      if (!reward || reward.active === false) return res.status(404).json({error:"That reward is unavailable."});
      // Per-class stores: the reward must belong to the student's own store, and that store must be open.
      {
        const [classes,enrollments,settings,student]=await Promise.all(["classes","enrollments","settings",`students/${studentId}`].map(p=>rtdb.ref(`${SR_ROOT}/${p}`).get().then(x=>x.val())));
        const root={classes:classes||{},enrollments:enrollments||{},settings:settings||{},students:{[studentId]:student||{}}};
        const storeClass=rewardsStore.storeClassFor(root,studentId,String(decoded.studentRewardsClassId||""));
        if (!rewardsStore.itemInStore(root,storeClass,reward)) return res.status(403).json({error:"That reward is not in your class store."});
        if (rewardsStore.isTeacherStore(root,storeClass) && !rewardsStore.storeOpenFor(root,storeClass)) return res.status(409).json({error:"The Prize Store is closed right now."});
      }
      if (reward.available === false) return res.status(409).json({error:"That reward is closed right now."});
      const cooldownUntil=timeMs(reward.cooldownUntil);
      if (cooldownUntil>Date.now()) return res.status(409).json({error:`That reward will be available again in ${cooldownText(cooldownUntil)}.`});
      const cost = Number(reward.cost || 0);
      const qty = Number(reward.quantity ?? -1);
      if (qty === 0) return res.status(409).json({error:"That reward is unavailable right now."});

      // Finish or undo any purchase this student left half-done earlier.
      await purchase.repair(purchaseStore,studentId).catch(err=>console.warn("purchase repair",err));

      // 1) Charge atomically with a durable marker, 2) reserve stock and cooldown,
      // 3) save the purchase request, 4) clear the marker. If anything fails or the
      // function dies, the points are returned (now, or by repair on the next visit).
      const requestRef = rtdb.ref(`${SR_ROOT}/redemptionsByStudent/${studentId}`).push();
      const purchaseId = requestRef.key;
      const charged = await purchase.charge(purchaseStore, studentId, purchaseId, {rewardId, cost, quantityReserved: qty > 0});
      if (!charged.ok) {
        return res.status(409).json({error: charged.insufficient ? "You do not have enough points yet." : "Could not update your point balance."});
      }
      const undo = async (stockReserved) => {
        if (stockReserved) await rtdb.ref(`${SR_ROOT}/rewards/${rewardId}/quantity`).transaction(current=>Number(current||0)+1).catch(()=>{});
        await purchase.refund(purchaseStore, studentId, purchaseId);
      };

      let stockReserved = false;
      try {
        if (qty > 0) {
          let soldOut = false;
          const qtyTx = await rtdb.ref(`${SR_ROOT}/rewards/${rewardId}/quantity`).transaction(current => {
            // A first pass can see no stored value yet (nothing cached): return a guess so the server rechecks and retries with the real stock.
            if (current === null) return 0;
            const n = Number(current || 0);
            if (n <= 0) { soldOut = true; return; }
            return n - 1;
          });
          if (!qtyTx.committed) {
            await undo(false);
            return res.status(409).json({error: soldOut ? "That reward just became unavailable." : "Could not reserve that reward."});
          }
          stockReserved = true;
        }

        const cooldownDays=Math.max(0,Number(reward.cooldownDays||0)),rewardRef=rtdb.ref(`${SR_ROOT}/rewards/${rewardId}`);
        let purchaseMs=Date.now(),blockedUntil=0;
        if(cooldownDays>0){
          const cdTx=await rewardRef.transaction(current=>{
            if(!current || current.active===false || current.available===false) return;
            const existingUntil=timeMs(current.cooldownUntil);
            if(existingUntil>Date.now()){blockedUntil=existingUntil;return;}
            purchaseMs=Date.now();
            return {...current,lastRedeemedAt:purchaseMs,cooldownUntil:purchaseMs+cooldownDays*DAY_MS};
          });
          if(!cdTx.committed){
            await undo(stockReserved);
            return res.status(409).json({error:blockedUntil?`That reward will be available again in ${cooldownText(blockedUntil)}.`:"That reward is unavailable right now."});
          }
        }else{
          await rewardRef.update({lastRedeemedAt:purchaseMs,cooldownUntil:null});
        }

        const requestedAt = new Date(purchaseMs).toISOString();
        await requestRef.set({
          id: purchaseId,
          studentId,
          rewardId,
          cost,
          status: "pending",
          quantityReserved: qty > 0,
          requestedAt
        });
      } catch (err) {
        // The request was not saved: put everything back before reporting the error.
        const saved = await rtdb.ref(`${SR_ROOT}/redemptionsByStudent/${studentId}/${purchaseId}`).get().then(x=>x.exists()).catch(()=>false);
        if (!saved) await undo(stockReserved).catch(e2=>console.error("purchase undo failed; repair will retry", e2));
        throw err;
      }
      await purchase.confirm(purchaseStore, studentId, purchaseId).catch(err=>console.warn("purchase confirm; repair will clear", err));
      // Tell the prize's teacher (badge, pop-up, optional email). Never blocks or fails the purchase.
      try{
        const nstore={get:async p=>(await rtdb.ref(p).get()).val(),update:u=>rtdb.ref().update(u)};
        await notify.indexPurchase(nstore,{purchaseId,studentId,rewardId,createdBy:reward.createdBy,at:Date.now()});
        const stu=await nstore.get(`${SR_ROOT}/students/${studentId}`);
        await notify.queueEmail(nstore,{reward,student:stu,purchaseId,cost,now:new Date().toISOString()});
      }catch(err){console.warn("purchase notify",err)}
      return res.status(200).json({ok:true,balance:charged.balance,requestId:purchaseId});
    } catch (err) {
      console.error("studentRewardsRedeem", err);
      return res.status(Number.isInteger(err.code)?err.code:500).json({error:"Could not request that reward right now."});
    }
  }
);

// A student may cancel his own Prize Store request while it is still pending.
exports.studentRewardsCancel = onRequest(
  { cors: STAGING_ORIGINS, region: "us-central1", memory: "256MiB" },
  async (req, res) => {
    if (cors(req,res)) return;
    if (req.method !== "POST") return res.status(405).json({error:"Use POST"});
    try {
      if (!await siteEnabled()) return res.status(423).json({error:"Student Website Temporarily Unavailable"});
      const header = String(req.headers.authorization || "");
      if (!header.startsWith("Bearer ")) return res.status(401).json({error:"Please sign in again."});
      const decoded = await admin.auth().verifyIdToken(header.slice(7));
      const studentId = decoded.studentRewardsStudentId;
      if (!studentId || decoded.studentRewardsRole !== "student") return res.status(403).json({error:"Student sign-in required."});
      const store = {
        get: async path => (await rtdb.ref(path).get()).val(),
        update: updates => rtdb.ref().update(updates),
        tx: (path, fn) => rtdb.ref(path).transaction(fn)
      };
      return res.status(200).json(await cancelRedemption(store, String(studentId), String(req.body?.requestId || "")));
    } catch (err) {
      const code = Number.isInteger(err.code) ? err.code : 500;
      if (code === 500) console.error("studentRewardsCancel", err);
      return res.status(code).json({error: code === 500 ? "Could not cancel that request right now." : err.message});
    }
  }
);
