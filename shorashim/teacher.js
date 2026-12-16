const FIREBASE_CONFIG={apiKey:"AIzaSyDaheO5K2qL8qe3rHIZY4nTd0wuEUG_DEs",authDomain:"auth.sols.tools",databaseURL:"https://b3-games-default-rtdb.firebaseio.com",projectId:"b3-games",storageBucket:"b3-games.firebasestorage.app",messagingSenderId:"568530046190",appId:"1:568530046190:web:fd765fdd27e55a3c73f7ff"};
if(!firebase.apps.length)firebase.initializeApp(FIREBASE_CONFIG);const db=firebase.database();const ROOT='posukPractice/shorashimLearning';
// Opened from the teacher home page as ?class=<id>. B3's own classes (et/wt) and the
// plain link keep the original shared lists. Any other class has its own separate
// lists, students and leaderboards, starts empty, and needs a Google teacher sign-in.
const CLASS_ID=(new URLSearchParams(location.search).get('class')||'').trim();
const LEGACY_CLASS_IDS=['et','wt'];
const CLASS_MODE=!!CLASS_ID&&!LEGACY_CLASS_IDS.includes(CLASS_ID);
// Firebase drops empty lists, so a brand-new class may come back with no tracks at all.
function withAllTracks(c){c=c||{};['shorashim','prefix','suffix'].forEach(t=>{if(!Array.isArray(c[t]))c[t]=[]});return c}
const CLASS_ID_VALID=/^[A-Za-z0-9_-]{1,100}$/.test(CLASS_ID);
const SPACE=CLASS_MODE&&CLASS_ID_VALID?`${ROOT}/classes/${CLASS_ID}`:ROOT;
let activeTeacherAccess=null,isSiteAdmin=false,activeLegacyClassScope='',scopedStudentIds=[];
const legacyScoped=()=>!!activeLegacyClassScope&&!isSiteAdmin;
const teacherSettingsPath=()=>legacyScoped()?`${ROOT}/classes/${activeLegacyClassScope}/settings`:`${SPACE}/settings`;
const scopedListeners=[];
let fullScopeListenerBound=false;
// Teacher access is verified through the signed-in Google teacher account.
// AI picture-choice helper. Deploy the matching generateShorashimArt Cloud Function.
const GENERATE_SHORASHIM_ART_URL="https://us-central1-b3-games.cloudfunctions.net/generateShorashimArt";
let state={catalog:{shorashim:[],prefix:[],suffix:[]},settings:{minReviewMs:500,studentSiteOpen:true},students:{},leaderboards:{}};let currentTrack='shorashim';
const CATALOG_SEED_VERSION=1; // One-time unit/Perek seed. Firebase remains authoritative afterward.

/* ===== Perek 18 completion migration =====
   The class list previously stopped in pasuk 24 at "אולי יש חמשים ... בתוך העיר".
   These are the genuinely new root/word families that first appear AFTER that
   point through the end of Perek 18.  The migration is teacher-only, runs once
   safely, preserves every existing card/student record, and skips anything
   already present. */
const PEREK18_FINAL_SHORASHIM=[
  {id:'p18-25-chalal',pasuk:'25',front:'חָלַל',hebrew:'חָלִלָה',english:'far be it / profane'},
  {id:'p18-25-mut',pasuk:'25',front:'מוּת',hebrew:'לְהָמִית',english:'die / put to death'},
  {id:'p18-27-anah',pasuk:'27',front:'עָנָה',hebrew:'וַיַּעַן',english:'answered'},
  {id:'p18-27-yaal',pasuk:'27',front:'יָאַל',hebrew:'הוֹאַלְתִּי',english:'began / undertook'},
  {id:'p18-27-afar',pasuk:'27',front:'עָפָר',hebrew:'עָפָר',english:'dust'},
  {id:'p18-27-efer',pasuk:'27',front:'אֵפֶר',hebrew:'וָאֵפֶר',english:'ashes'},
  {id:'p18-28-chasar',pasuk:'28',front:'חָסַר',hebrew:'יַחְסְרוּן',english:'lacked / were missing'},
  {id:'p18-28-shachat',pasuk:'28',front:'שָׁחַת',hebrew:'הֲתַשְׁחִית',english:'destroyed / corrupted'},
  {id:'p18-28-arba',pasuk:'28',front:'אַרְבַּע',hebrew:'אַרְבָּעִים',english:'four'},
  {id:'p18-29-yasaf',pasuk:'29',front:'יָסַף',hebrew:'וַיֹּסֶף',english:'added / continued'},
  {id:'p18-30-charah',pasuk:'30',front:'חָרָה',hebrew:'יִחַר',english:'became angry'},
  {id:'p18-31-eser',pasuk:'31',front:'עֶשֶׂר',hebrew:'עֶשְׂרִים',english:'ten'},
  {id:'p18-32-paam',pasuk:'32',front:'פַּעַם',hebrew:'הַפַּעַם',english:'time / occurrence'}
];
function hebrewKey(v){return String(v||'').normalize('NFD').replace(/[\u0591-\u05C7]/g,'').replace(/[^א-ת]/g,'')}
function ensurePerek18FinalShorashim(){
  state.catalog=state.catalog||{};
  const list=state.catalog.shorashim=Array.isArray(state.catalog.shorashim)?state.catalog.shorashim:[];
  const stopWords=new Set(['עיר','בתוך','חמישים','חמשים','יש','אולי']);
  let anchor=[...list].reverse().find(i=>stopWords.has(hebrewKey(i.front))||stopWords.has(hebrewKey(i.hebrew)));
  if(!anchor)anchor=list[list.length-1];
  const targetListName=anchor?.listName||'Main List';
  const added=[];
  for(const src of PEREK18_FINAL_SHORASHIM){
    const f=hebrewKey(src.front),w=hebrewKey(src.hebrew);
    const exists=list.some(i=>i.id===src.id || hebrewKey(i.front)===f || (w&&hebrewKey(i.hebrew)===w));
    if(exists)continue;
    const item={...src,perek:18,listName:targetListName,art:[],autoArt:true,hidden:false};
    list.push(item);added.push(item);
  }
  return added;
}

const PEREK19_SHORASHIM=[[1, "shnayim", "שְׁנַיִם", "שְׁנֵי", "two"], [1, "malach", "מַלְאָךְ", "הַמַּלְאָכִים", "angel / messenger"], [1, "erev", "עֶרֶב", "בָּעֶרֶב", "evening"], [1, "shaar", "שַׁעַר", "שַׁעַר", "gate"], [2, "sur", "סוּר", "סוּרוּ", "turn aside"], [2, "lun", "לוּן", "וְלִינוּ", "stay overnight"], [2, "shechem", "שְׁכֶם", "וְהִשְׁכַּמְתֶּם", "get up early"], [2, "rechov", "רְחוֹב", "בָרְחוֹב", "street / open square"], [3, "patzar", "פָּצַר", "וַיִּפְצַר", "urge strongly"], [3, "mishteh", "מִשְׁתֶּה", "מִשְׁתֶּה", "feast"], [3, "matzah", "מַצָּה", "מַצּוֹת", "matzah"], [3, "afah", "אָפָה", "וַיֹּאפֶה", "bake"], [4, "terem", "טֶרֶם", "טֶרֶם", "before / not yet"], [4, "shachav", "שָׁכַב", "יִשְׁכָּבוּ", "lie down"], [4, "savav", "סָבַב", "נָסַבּוּ", "surround"], [4, "ad", "עַד", "עַד", "until"], [4, "katzeh", "קָצֶה", "מִקָּצֶה", "edge / end"], [5, "lailah", "לַיְלָה", "הַלַּיְלָה", "night"], [5, "yatza", "יָצָא", "הוֹצֵא", "go out / take out"], [6, "delet", "דֶּלֶת", "הַדֶּלֶת", "door"], [6, "sagar", "סָגַר", "סָגָרוּ", "close"], [7, "ach", "אָח", "אַחַי", "brother"], [7, "raa", "רָעַע", "תָּרֵעוּ", "do evil"], [8, "bat", "בַּת", "בָנוֹת", "daughter"], [8, "rak", "רַק", "רַק", "only"], [8, "tzel", "צֵל", "בְּצֵל", "shade"], [8, "korah", "קוֹרָה", "קֹרָתִי", "roof beam / roof"], [9, "echad", "אֶחָד", "הָאֶחָד", "one"], [9, "gur", "גּוּר", "לָגוּר", "dwell as a stranger"], [9, "halah", "הָלְאָה", "הָלְאָה", "farther / onward"], [9, "shavar", "שָׁבַר", "וַיִּשְׁבֹּר", "break"], [10, "yad", "יָד", "יָדְךָ", "hand"], [11, "nakah", "נָכָה", "הִכּוּ", "strike"], [11, "sanverim", "סַנְוֵרִים", "בַּסַּנְוֵרִים", "blindness"], [11, "katan", "קָטֹן", "מִקָּטֹן", "small"], [11, "laah", "לָאָה", "וַיִּלְאוּ", "become weary"], [12, "mi", "מִי", "מִי", "who"], [12, "poh", "פֹּה", "פֹה", "here"], [12, "chatan", "חָתָן", "חָתָן", "son-in-law / bridegroom"], [15, "boker", "בֹּקֶר", "הַבֹּקֶר", "morning"], [15, "shachar", "שַׁחַר", "הַשַּׁחַר", "dawn"], [15, "alah", "עָלָה", "עֲלֵה", "rise / go up"], [15, "utz", "אוּץ", "וַיָּאִיצוּ", "urge / hurry"], [15, "pen", "פֶּן", "פֶּן", "lest"], [15, "avon", "עָוֹן", "בַּעֲוֹן", "sin"], [16, "hitmahmah", "הִתְמַהְמֵהַּ", "וַיִּתְמַהְמָהּ", "linger"], [16, "chazak", "חָזַק", "וַיַּחֲזִקוּ", "hold strongly"], [16, "chamal", "חָמַל", "בְּחֶמְלַת", "have compassion"], [16, "nuach", "נוּחַ", "וַיַּנִּחֻהוּ", "place / set down"], [16, "chutz", "חוּץ", "מִחוּץ", "outside"], [17, "malat", "מָלַט", "הִמָּלֵט", "escape"], [17, "nefesh", "נֶפֶשׁ", "נַפְשֶׁךָ", "life / soul"], [17, "navat", "נָבַט", "תַּבִּיט", "look"], [17, "kikar", "כִּכָּר", "הַכִּכָּר", "plain / district"], [17, "har", "הַר", "הָהָרָה", "mountain"], [19, "chesed", "חֶסֶד", "חַסְדְּךָ", "kindness"], [19, "yachol", "יָכֹל", "אוּכַל", "be able"], [19, "davak", "דָּבַק", "תִּדְבָּקַנִי", "cling / catch up"], [20, "nus", "נוּס", "לָנוּס", "flee"], [20, "tzoar", "צָעִיר", "מִצְעָר", "small / little"], [21, "bilti", "בִּלְתִּי", "לְבִלְתִּי", "not"], [21, "hafach", "הָפַךְ", "הָפְכִּי", "overturn"], [21, "gam", "גַּם", "גַּם", "also"], [23, "shemesh", "שֶׁמֶשׁ", "הַשֶּׁמֶשׁ", "sun"], [24, "matar", "מָטַר", "הִמְטִיר", "rain down"], [24, "gafrit", "גׇּפְרִית", "גׇּפְרִית", "sulfur"], [24, "esh", "אֵשׁ", "וָאֵשׁ", "fire"], [24, "shamayim", "שָׁמַיִם", "הַשָּׁמָיִם", "heavens"], [25, "tzemach", "צֶמַח", "צֶמַח", "plant / growth"], [25, "adamah", "אֲדָמָה", "הָאֲדָמָה", "ground"], [26, "melach", "מֶלַח", "מֶלַח", "salt"], [28, "kitor", "קִיטוֹר", "קִיטֹר", "smoke"], [28, "kivshan", "כִּבְשָׁן", "הַכִּבְשָׁן", "furnace"], [29, "zachar", "זָכַר", "וַיִּזְכֹּר", "remember"], [30, "mearah", "מְעָרָה", "בַּמְּעָרָה", "cave"], [31, "bechor", "בְּכוֹר", "הַבְּכִירָה", "older / firstborn"], [31, "av", "אָב", "אָבִינוּ", "father"], [31, "ayin-none", "אַיִן", "אַיִן", "none / there is no"], [32, "shakah", "שָׁקָה", "וְנַשְׁקֶה", "give to drink"], [32, "yayin", "יַיִן", "יַיִן", "wine"], [32, "zera", "זֶרַע", "זֶרַע", "offspring / seed"], [34, "mochorat", "מָחֳרָת", "מִמָּחֳרָת", "next day"], [34, "emesh", "אֶמֶשׁ", "אֶמֶשׁ", "last night"], [36, "harah", "הָרָה", "וַתַּהֲרֶיןָ", "become pregnant"]].map(([pasuk,slug,front,hebrew,english])=>({
  id:`19-${pasuk}-${slug}`,
  perek:19,
  listName:'Main List',
  pasuk:String(pasuk),
  front,
  hebrew,
  english,
  art:[],
  autoArt:true,
  hidden:false
}));
// Any perek (or none) and any list/category. See units.js; nothing is hardcoded.
function perekOf(i){return window.B3ShorashimUnits.perekValue(i)}
function perekLabel(i){return perekOf(i)===null?'No perek':window.B3ShorashimUnits.itemUnitLabel(i,state.settings.unitLabels)}
function perekMatches(i,filter){return filter==='all'||(filter==='none'?perekOf(i)===null:String(perekOf(i))===String(filter))}
function vocalizedCatalogKey(i){return String(i?.front||'').normalize('NFC')}
function ensurePerekUnitsAnd19(){
  state.catalog=state.catalog||{};
  const list=state.catalog.shorashim=Array.isArray(state.catalog.shorashim)?state.catalog.shorashim:[];
  let tagged=0;
  for(const item of list){
    if(!item.perek&&!/^chumash-vocab-l\d/.test(String(item.id||''))){
      item.perek=String(item.id||'').startsWith('19-')?19:18;
      tagged++;
    }
  }
  const ids=new Set(list.map(i=>String(i.id||'')));
  const exact=new Set(list.map(vocalizedCatalogKey));
  const added=[];
  for(const src of PEREK19_SHORASHIM){
    if(ids.has(src.id)||exact.has(vocalizedCatalogKey(src)))continue;
    const item={...src};
    list.push(item);
    ids.add(item.id);
    exact.add(vocalizedCatalogKey(item));
    added.push(item);
  }
  return {tagged,added};
}

const teacherArtStyle=document.createElement('style');
teacherArtStyle.textContent=`
.teacher-art-preview{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.teacher-art-chip{font-size:28px;line-height:1;border:1px solid #d7dbea;background:#fff;border-radius:10px;padding:8px 10px;cursor:pointer}
.teacher-art-chip:hover{background:#fff3f3;border-color:#e39b9b}
.picture-grid{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 14px}
.picture-cell{display:flex;flex-direction:column;align-items:center;gap:4px;border:1px solid #d7dbea;background:#fff;border-radius:10px;padding:6px 8px}
.picture-emoji{font-size:30px;line-height:1.1}
.picture-img{width:34px;height:34px;object-fit:contain}
.picture-btn{padding:2px 7px;font-size:11px;border-radius:8px;font-weight:700}
.picture-cell{gap:3px;padding:4px 6px}
.picture-count{font-size:1.1rem;font-weight:800;margin:4px 0}
.picture-group{margin:12px 0 2px}
.lib-wrap{margin:8px 0 16px}
.lib-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:10px}
.lib-tabs{display:flex;gap:6px;flex-wrap:wrap}
.lib-tab{border:1px solid #c5cbe6;background:#fff;border-radius:999px;padding:8px 14px;font-weight:800;cursor:pointer}
.lib-tab.on{background:#4338ca;color:#fff;border-color:#4338ca}
.lib-count{display:inline-block;min-width:20px;padding:0 6px;border-radius:999px;background:#e0e7ff;color:#3730a3;font-size:.75rem;text-align:center}
.lib-tab.on .lib-count{background:#fff;color:#4338ca}
.lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.lib-card{border:1px solid #d7dbea;border-left:5px solid #cbd5e1;background:#fff;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px}
.lib-card.is-assigned{border-left-color:#16a34a}
.lib-head{display:flex;gap:8px;align-items:center}
.lib-title{font-size:1.05rem}
.lib-badge{font-size:.7rem;font-weight:900;border-radius:999px;padding:2px 8px;white-space:nowrap}
.lib-badge.mine{background:#dbeafe;color:#1e40af}
.lib-badge.shared{background:#fef3c7;color:#92400e}
.lib-meta{color:#475569;font-size:.85rem}
.lib-assigned{font-size:.85rem;font-weight:700}
.lib-assigned.on{color:#166534}.lib-assigned.off{color:#94a3b8}
.lib-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px}
.lib-btn{padding:4px 10px;font-size:.8rem;border-radius:8px}
.lib-share{font-size:.8rem;font-weight:700;display:flex;align-items:center;gap:4px}
.danger-text{color:#b91c1c}
.lib-empty{color:#94a3b8;padding:18px}
.lib-opt{display:flex;align-items:center;gap:8px;margin:8px 0;font-weight:700}
.lib-opt input{width:auto;margin:0;flex:none}
.lib-share input{width:auto;margin:0}
.lib-dialog h3{margin:0 0 8px}
.lib-dialog .lib-opt{flex-direction:row!important;justify-content:flex-start!important;text-align:left!important}
.lib-dialog .lib-opt input{width:auto!important}
.lib-students{margin:4px 0 8px 22px;max-height:240px;overflow:auto}
.lib-preview{max-height:320px;overflow:auto;margin:8px 0}
.lib-prow{display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid #eef0f7}
.picture-move-label{font-size:10px;color:#556;display:flex;flex-direction:column;align-items:center;gap:1px}
.picture-move{max-width:92px;font-size:10px;padding:1px 2px}
.own-pic-grid{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0 14px}
.own-pic-card{display:flex;flex-direction:column;align-items:center;gap:4px;border:1px solid #d7dbea;background:#fff;border-radius:10px;padding:8px;width:170px;text-align:center}
.own-pic-img{width:150px;height:110px;object-fit:contain;background:#f6f7ff;border-radius:8px}
`;
document.head.appendChild(teacherArtStyle);
const $=id=>document.getElementById(id);const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

/* ===== Meaning-aware picture choices =====
   The old Bulk Add path assigned the exact same three generic choices
   (✨ ⭐ 🖍️) to every imported item.  New imports now receive picture
   choices based on the English meaning.  Existing bulk/custom Shorashim
   items that still have only those generic choices are repaired once when
   the teacher dashboard loads.  Original hand-curated art is left alone. */
const GENERIC_ART_CHOICES=new Set(['✨','⭐','🖍️']);

const UNSUITABLE_ART_CHOICES=new Set([
  '👫','👬','👭','🧑‍🤝‍🧑','👩‍❤️‍👨','👨‍❤️‍👩','👩‍❤️‍👩','👨‍❤️‍👨',
  '💑','💏','👩‍❤️‍💋‍👨','👨‍❤️‍💋‍👩','👩‍❤️‍💋‍👩','👨‍❤️‍💋‍👨',
  '👨‍👩‍👦','👨‍👩‍👧','👨‍👩‍👧‍👦','👨‍👩‍👦‍👦','👨‍👩‍👧‍👧',
  '👩','👩‍🦱','👩‍🦰','👩‍🦳','👩‍🦲','👧','👵','🤰','🤱','👰','👸','🧕',
  '👩‍👦','👩‍👧','👩‍👧‍👦','👩‍👦‍👦','👩‍👧‍👧','👨‍👧','👨‍👧‍👦'
]);

// Pictures the teacher blocked (settings.blockedArt). A blocked picture is never offered again.
function artValuesOf(b){return Array.isArray(b)?b:b&&typeof b==='object'?Object.values(b):[];}
// Teacher's own extras for this class (settings.blockedArt) and the owner/admin's site-wide list (adminBlockedArt, outside every class).
function classBlockedList(){return artValuesOf(typeof state!=='undefined'&&state&&state.settings&&state.settings.blockedArt);}
function adminBlockedList(){return artValuesOf(typeof state!=='undefined'&&state&&state.adminBlocked);}
// Everything hidden from students of this class: the admin's site-wide blocks plus the teacher's own.
function blockedArtList(){return [...new Set([...classBlockedList(),...adminBlockedList()])];}
function isClassSafeArtChoice(value){
  const v=String(value||'').trim();
  if(!v) return false;
  if(blockedArtList().includes(v)) return false;
  if(UNSUITABLE_ART_CHOICES.has(v)) return false;

  // A simple boy/child icon is useful for literal vocabulary such as נַעַר.
  // Keep these two explicit teaching icons available while continuing to block
  // the broader automatic people/couple/family emoji pool below.
  if(['👦','🧒'].includes(v)) return true;

  // Automatic Unicode people cannot reliably be shown with the required
  // modest clothing and Jewish head covering on every device, so reject
  // person/couple/family emoji and favor objects, symbols, scenery, etc.
  if(/[\u{1F466}-\u{1F469}\u{1F471}-\u{1F478}\u{1F481}-\u{1F487}\u{1F575}\u{1F57A}\u{1F645}-\u{1F647}\u{1F64B}-\u{1F64F}\u{1F9D1}-\u{1F9DD}]/u.test(v)) return false;

  // Explicit romance/affection symbols are not appropriate for these cards.
  if(['🫶','💋','💌'].includes(v)) return false;
  return true;
}

function sanitizeClassArtPool(art){
  return [...new Set((Array.isArray(art)?art:[])
    .map(x=>String(x||'').trim())
    .filter(isClassSafeArtChoice))];
}

function sanitizeClassArt(art){
  return sanitizeClassArtPool(art).slice(0,4);
}
// Teacher sees up to 20 suggested pictures per word (item.artPool);
// students see only the up-to-4 the teacher selects (item.art).
const ART_POOL_MAX=20;
const ART_STUDENT_MAX=4;
function sanitizeSuggestionPool(art){
  return sanitizeClassArtPool(art).slice(0,ART_POOL_MAX);
}
function suggestionPoolOf(item){
  // Selected pictures always stay in the pool, listed first.
  return sanitizeSuggestionPool([...((item&&item.art)||[]),...((item&&item.artPool)||[])]);
}

// Perek 19: reliable, meaning-specific choices when the AI picture service is unavailable.
// These are suggestions, not teacher approvals, and only fill currently missing artwork.
const PEREK19_ART_RULES=[
  [/^(two|angel|evening|gate)$/i,['2️⃣','👼','🌆','🚪']],
  [/^(two)$/i,['2️⃣','✌️','🎲']],
  [/^angel/i,['🪽','☁️','✨']],
  [/^evening$/i,['🌆','🌇','🌙']],
  [/^gate$/i,['🚪','🏰','🔑']],
  [/^turn aside|turn away$/i,['↪️','🔄','👣']],
  [/^stay overnight$/i,['🛏️','🌙','🏠']],
  [/^get up early|early rising$/i,['🌅','⏰','☀️']],
  [/^street|open square$/i,['🛣️','🏘️','🏙️']],
  [/^urge strongly|urge|hurry$/i,['📣','⚡','👣']],
  [/^feast$/i,['🍽️','🥘','🍞']],
  [/^matzah$/i,['🫓','🍞','🌾']],
  [/^baked?$/i,['🍞','🥖','♨️']],
  [/^bake$/i,['🍞','🥖','♨️']],
  [/^lie down|lay down$/i,['🛏️','😴','🌙']],
  [/^surround(ing)?$/i,['⭕','🔄','🏘️']],
  [/^surround$/i,['⭕','🔄','🏘️']],
  [/^(nation|people)/i,['👥','🌍','🏘️']],
  [/^edge|end$/i,['📐','🔚','🏞️']],
  [/^went out|go out|take out$/i,['🚪','➡️','👣']],
  [/^door$/i,['🚪','🔑','🏠']],
  [/^closed?$/i,['🔒','🚪','🔐']],
  [/^brother$/i,['👦','👥','🤝']],
  [/^do evil|evil|bad$/i,['❌','⚠️','🚫']],
  [/^daughters?$/i,['🧒','🎒','🏠']],
  [/^roof beam|roof$/i,['🪵','🏠','📐']],
  [/^dwell as a stranger|dwell|stranger$/i,['🏠','🧳','👣']],
  [/^farther|onward$/i,['🛣️','➡️','👣']],
  [/^break|broke$/i,['🔨','🧩','⚡']],
  [/^only$/i,['1️⃣','☝️','🔹']],
  [/^these$/i,['👇','👉','📍']],
  [/^shade$/i,['🌳','⛱️','☁️']],
  [/^one$/i,['1️⃣','☝️','🔹']],
  [/^now$/i,['⏰','⌚','📍']],
  [/^broke$/i,['💔','🔨','🧩']],
  [/^hit|strike$/i,['💥','⚡','🎯']],
  [/^blindness$/i,['👁️','🚫','🌑']],
  [/^become weary$/i,['😮‍💨','🪑','💤']],
  [/^until$/i,['⏳','⌛','🕰️']],
  [/^who$/i,['❓','👤','🔎']],
  [/^here$/i,['📍','👇','🏠']],
  [/^son-in-law|bridegroom$/i,['👔','🏠','🤝']],
  [/^we$/i,['👥','🤝','🫂']],
  [/^what$/i,['❓','🔎','💭']],
  [/^dawn$/i,['🌅','☀️','🌄']],
  [/^went up|rise|go up$/i,['⬆️','🪜','🌄']],
  [/^in case|lest$/i,['⚠️','❓','🛡️']],
  [/^sin$/i,['❌','⚠️','🚫']],
  [/^linger$/i,['⏳','🐢','⌛']],
  [/^hold strongly$/i,['🧲','💪','🤝']],
  [/^have compassion|compassion$/i,['❤️','🤲','🛟']],
  [/^place|set down$/i,['📦','⬇️','🪑']],
  [/^escape|flee$/i,['🚪','👣','➡️']],
  [/^life|soul$/i,['❤️','🌱','🌿']],
  [/^rest$/i,['🛏️','😴','🪑']],
  [/^outside$/i,['🏞️','🚪','🌳']],
  [/^i$/i,['👤','☝️','🗣️']],
  [/^able|be able$/i,['💪','✅','🏆']],
  [/^attached$/i,['🔗','📎','🧲']],
  [/^this$/i,['👇','👉','📍']],
  [/^close$/i,['📍','🏠','↔️']],
  [/^also$/i,['➕','✅','🔗']],
  [/^turned over|overturn$/i,['🔄','📦','↩️']],
  [/^name$/i,['🏷️','📛','✍️']],
  [/^sun$/i,['☀️','🌞','🌅']],
  [/^rain|rain down$/i,['🌧️','☔','💧']],
  [/^sulfur$/i,['🪨','🌋','🟡']],
  [/^heavens$/i,['🌌','☁️','🌤️']],
  [/^plant|grew|growth$/i,['🌱','🌿','🌳']],
  [/^ground$/i,['🌱','🟫','🏞️']],
  [/^smoke$/i,['💨','🔥','🏭']],
  [/^furnace$/i,['🔥','🧱','🏭']],
  [/^salt$/i,['🧂','🍽️','⚪']],
  [/^remember(ed)?$/i,['📸','🗓️','🔔']],
  [/^remember$/i,['📸','🗓️','🔔']],
  [/^older|firstborn$/i,['🥇','1️⃣','👶']],
  [/^none|there is no$/i,['⬜','🚫','❌']],
  [/^wine$/i,['🍇','🥤','🍷']],
  [/^offspring|seed\/child$/i,['🌱','🫘','👶']],
  [/^next day|tomorrow$/i,['📅','🌅','➡️']],
  [/^last night$/i,['🌙','🛏️','⬅️']],
  [/^cave$/i,['🪨','⛰️','🕳️']],
  [/plain|district/i,['🌾','🗺️','🏞️']],
  [/^cried$/i,['😢','💧','😥']],
  [/^not$/i,['❌','🚫','⛔']],
  [/^gave to drink$/i,['🥤','💧','🫗']],
  [/^seed\/child$/i,['🌱','🫘','👦']],
  [/^tomorrow$/i,['📅','🌅','➡️']],
  [/^last night$/i,['🌙','🛏️','⬅️']],
  [/^pregnant|become pregnant$/i,['👶','🍼','🌱']]
];
const SMART_ART_RULES=[
  [/entrance|opening|door/,['🚪','🏠','⛺','↔️']],
  [/\btent\b|ohel/,['⛺','🏕️','🏠','🌵']],
  [/\bsee\b|\bsaw\b|\bseen\b|\blook\b|\bappea?r/,['👀','👁️','🔎','✨']],
  [/behold|look!|notice/,['👀','❗','✨','🔎']],
  [/grove|tree|wood/,['🌳','🌲','🌿','🪵']],
  [/\bsit\b|\bsat\b|sitting/,['🪑','🧎','🛋️','🏕️']],
  [/\bheat\b|\bhot\b|warm/,['☀️','🔥','🌡️','🥵']],
  [/\bday\b|daytime/,['☀️','🌤️','📅','🌅']],
  [/\blift\b|\blifted\b|\bcarry\b|\bcarried\b|\braise\b/,['⬆️','🙌','📦','💪']],
  [/\beye\b|\beyes\b/,['👁️','👀','🙂','🔎']],
  [/\bthree\b|\b3\b/,['3️⃣','🔺','🔢','🧩']],
  // A singular man needs its own concrete teacher-preview cues. Avoid treating
  // איש / "man" as the same as a crowd; teacher chooses what students see.
  [/\bman\b|\bish\b|איש/u,['👤','👔','🧢','🎩','👞']],
  [/\bmen\b|\bperson\b|\bpeople\b/,['👥','📛','🏠','🗣️']],
  [/\bstand\b|\bstood\b|standing|firm/,['🧍','📍','⬆️','🚶']],
  [/\brun\b|\bran\b|running|hurr(y|ied)|quick/,['🏃','💨','👟','⚡']],
  [/\bcall\b|\bcalled\b|\bsay\b|\bsaid\b|\bspeak\b|\bspoke\b/,['🗣️','💬','📣','👄']],
  [/greet|meet|toward|towards/,['🤝','👥','➡️','📍']],
  [/\bbow\b|bowed|prostrate/,['🙇','🙏','🧎','⬇️']],
  [/\bland\b|\bearth\b|ground/,['🌍','🏞️','🌱','🗺️']],
  [/\bfind\b|\bfound\b/,['🔎','💡','✅','🎯']],
  [/grace|favor|favour|kindness/,['❤️','✨','🤲','😊']],
  [/cross|passed|pass over|across/,['➡️','🌉','🚶','🛣️']],
  [/serve|served|work|worked|labor/,['🛠️','🤲','💼','⚙️']],
  [/\btake\b|\btook\b|\btaken\b/,['✋','🤲','📦','⬅️']],
  [/\blittle\b|\bfew\b|small amount|morsel/,['🤏','1️⃣','🔹','🐜']],
  [/\bwater\b/,['💧','🚰','🌊','🫗']],
  [/\bwash\b|washed|washing/,['🧼','💦','🫧','🚿']],
  [/\bfoot\b|\bfeet\b|\bleg\b|\blegs\b/,['🦶','👣','🧦','👟']],
  [/lean|support|supported|sustain|sustained/,['🌳','🪑','💪','🤲']],
  [/\bbread\b|\bloaf\b/,['🍞','🥖','🥯','🌾']],
  [/\bheart\b|\bhearts\b/,['❤️','💗','🫶','💓']],
  [/\bmake\b|\bmade\b|\bdo\b|\bdid\b/,['🛠️','✅','🧱','🔧']],
  [/\bflour\b/,['🌾','🥣','🍞','✨']],
  [/knead|kneaded/,['🤲','🍞','🥣','👨‍🍳']],
  [/\bcake\b|\bcakes\b/,['🍰','🧁','🥮','🎂']],
  [/cattle|cow|ox|bull/,['🐄','🐂','🐮','🌾']],
  [/\bson\b|\bboy\b|\byouth\b|\blad\b/,['👦','🎒','🧢','📘','👟']],
  [/soft|tender/,['🧸','☁️','🪶','🤲']],
  [/\bgood\b|fine|excellent/,['👍','⭐','😊','✅']],
  [/\bgive\b|\bgave\b|\bgiven\b/,['🎁','🤲','➡️','💝']],
  [/\bbutter\b/,['🧈','🥛','🍞','🐄']],
  [/\bmilk\b/,['🥛','🐄','🍼','🤍']],
  [/\bface\b|\bbefore\b/,['🙂','👤','👀','➡️']],
  [/\beat\b|\bate\b|\beaten\b|food|meal/,['🍽️','🥘','😋','🍴']],
  [/return|returned|back again/,['↩️','🔙','🏠','🔄']],
  [/\btime\b/,['⏰','⌛','🕰️','📅']],
  [/\blive\b|\blived\b|\blife\b/,['❤️','🌱','🙂','🌿']],
  [/\bhear\b|\bheard\b|\blisten\b/,['👂','🔊','🎧','🎶']],
  [/\bafter\b|\bbehind\b/,['⬅️','👣','🚶','🔙']],
  [/\bfire\b|burn/,['🔥','🪵','☀️','🚒']],
  [/\bhouse\b|\bhome\b/,['🏠','🏡','🚪','🛏️']],
  [/\bmaster\b|\blord\b|\bking\b/,['👑','🏛️','⭐','🫅']],
  [/\bhand\b|\bhands\b/,['✋','🤲','🖐️','👋']],
  [/\bhead\b/,['👤','🧠','🎩','🙂']],
  [/\bmouth\b/,['👄','🗣️','💬','😮']],
  [/\bchild\b|\bchildren\b/,['🧒','🎒','🧸','📘','🧩']],
  [/\bmother\b|\bwoman\b|\bwomen\b/,['🏠','❤️','🌷','📛']],
  [/\bfather\b/,['🏠','📘','👔','❤️']],
  [/\bwalk\b|\bgo\b|\bwent\b/,['🚶','👣','➡️','🛣️']],
  [/\bcome\b|\bcame\b/,['➡️','🚶','👋','🏠']],
  [/\bup\b|\babove\b/,['⬆️','🪜','☝️','🚀']],
  [/\bdown\b|\bbelow\b/,['⬇️','👇','🪜','📉']],
  [/\bbig\b|\bgreat\b|\blarge\b/,['🐘','⬆️','🔷','💪']],
  [/\bsmall\b|\blittle\b/,['🐜','🤏','🔹','🐭']],
  [/\bold\b|elder|elderly|aged/,['🦯','⌛','🕰️','📜']],
  [/\bnew\b/,['✨','🆕','🌱','🎁']],
  [/\bnight\b/,['🌙','⭐','🌌','🛏️']],
  [/\bmorning\b/,['🌅','☀️','⏰','☕']],
  [/\blight\b|bright/,['💡','☀️','🔦','✨']],
  [/\bdark\b|darkness/,['🌑','🌙','🌌','🕶️']],
  [/\bbuy\b|\bbought\b/,['🛒','💰','🧾','🛍️']],
  [/\bsell\b|\bsold\b/,['💵','🏷️','🤝','🛍️']],
  [/\bmoney\b|silver|gold/,['💰','💵','🪙','🏦']],
  [/\bcity\b|town/,['🏙️','🏘️','🛣️','🏢']],
  [/\bfield\b/,['🌾','🌱','🚜','🏞️']],
  [/\bmountain\b|\bhill\b/,['⛰️','🏔️','🥾','🌄']],
  [/\briver\b/,['🌊','🏞️','💧','🚣']],
  [/\bwell\b|\bspring\b/,['🪣','💧','🌊','🏞️']],
  [/\banimal\b|\bbeast\b/,['🐄','🐑','🐐','🐎']],
  [/\bsheep\b|\blamb\b/,['🐑','🌾','🐏','🧶']],
  [/\bdonkey\b/,['🫏','🐴','🛤️','📦']],
  [/\bhorse\b/,['🐎','🏇','🌾','🛣️']],
  [/\bbird\b/,['🐦','🪶','🪺','🌳']],
  [/\bseed\b|plant/,['🌱','🌾','🫘','🌻']],
  [/\bhim\b|\bhis\b|\bhe\b/,['👉','👀','📍','🔹']],
  [/\bthem\b|\bthey\b/,['👥','👉','➡️','🔗']],
  [/\byou\b|\byour\b/,['👉','🏠','💬','📍']],
  [/\bto\b|\btoward\b|\btowards\b/,['➡️','👉','🛣️','🏠']],
  [/\bon\b|\bupon\b/,['⬆️','📍','🔝','🧱']]
];
const SMART_ART_FALLBACK=['🎯','💡','📖','🧩','🔎','🌟','📌','🧠','🎨','✅','➡️','👀'];

function hasOnlyGenericArt(art){
  return !Array.isArray(art)||!art.length||art.every(x=>GENERIC_ART_CHOICES.has(x));
}
function smartArtCandidatesFor(english='',front=''){
  const text=`${english} ${front}`.toLowerCase();
  const found=[];
  const add=v=>{if(v&&!found.includes(v))found.push(v)};
  PEREK19_ART_RULES.forEach(([re,choices])=>{if(re.test(String(english||'').trim()))choices.forEach(add)});
  SMART_ART_RULES.forEach(([re,choices])=>{if(re.test(text))choices.forEach(add)});
  return sanitizeClassArtPool(found);
}

function smartArtFor(english='',front=''){
  // Offline fallback must never pad with unrelated brain/lightbulb/arrow icons.
  return smartArtCandidatesFor(english,front).slice(0,4);
}
function hasBadAutoArt(item){
  const art=Array.isArray(item?.art)?item.art:[];
  // Anything created by our recent auto-art versions should be regenerated by AI.
  if(item?.autoArt===true) return true;
  // Old bulk imports used only these generic placeholders.
  if(!art.length || art.every(x=>GENERIC_ART_CHOICES.has(x))) return true;
  // Repair any already-saved picture choice that violates the class image rules.
  if(art.some(x=>!isClassSafeArtChoice(x))) return true;
  return false;
}

async function generateAiArtForItems(items,onProgress=()=>{}){
  const clean=(items||[]).filter(Boolean).map(i=>({
    id:String(i.id||''), front:String(i.front||''), english:String(i.english||'')
  })).filter(i=>i.id&&i.english);
  if(!clean.length) return new Map();
  if(!GENERATE_SHORASHIM_ART_URL) return new Map();

  const out=new Map(),batchSize=40,totalBatches=Math.ceil(clean.length/batchSize);
  // Two calls max per batch. The endpoint's Firebase lease/cache makes an
  // interrupted retry idempotent and prevents duplicate paid generations.
  for(let n=0;n<clean.length;n+=batchSize){
    const batch=clean.slice(n,n+batchSize),batchNumber=Math.floor(n/batchSize)+1;
    onProgress({phase:'request',done:n,total:clean.length,batch:batchNumber,batches:totalBatches});
    for(let attempt=0;attempt<2;attempt++){
      try{
        const res=await B3PaidApi.fetch(GENERATE_SHORASHIM_ART_URL,{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:batch,count:ART_POOL_MAX})
        });
        if(!res.ok) throw Object.assign(new Error(`AI art request failed (${res.status})`),{status:res.status});
        const data=await res.json();
        for(const row of (data.items||[])){
          const art=sanitizeSuggestionPool(row.art);
          if(row.id&&art.length) out.set(String(row.id),art);
        }
        break;
      }catch(err){
        console.warn('generateShorashimArt request failed',err);
        // Retry only transient failures. Authentication/permission failures
        // fall through immediately to the meaning-matched local illustrations.
        const authFailure=/sign[ -]?in|teacher Google|cannot use the learning tools|permission/i.test(String(err?.message||''));
        const transient=!authFailure&&(!err.status||err.status===408||err.status===429||err.status>=500);
        if(attempt===0&&transient) await new Promise(resolve=>setTimeout(resolve,900));
        else break;
      }
    }
    onProgress({phase:'complete',done:Math.min(n+batch.length,clean.length),total:clean.length,batch:batchNumber,batches:totalBatches});
  }
  return out;
}

async function fillArtForShorashim(items,{onProgress=()=>{},useAI=false}={}){
  // Automatically fill only missing artwork, including words a teacher already
  // approved. Never replace selected pictures and never incur API costs on login.
  const targets=(items||[]).filter(i=>i&&!sanitizeClassArt(i.art).length);
  if(!targets.length) return 0;
  const ai=useAI?await generateAiArtForItems(targets,onProgress):new Map();
  let changed=0;
  for(const item of targets){
    // Recheck immediately before assignment so overlapping tasks cannot replace art.
    if(sanitizeClassArt(item.art).length) continue;
    const pool=sanitizeSuggestionPool([...(ai.get(String(item.id))||[]),...smartArtCandidatesFor(item.english,item.front)]);
    const art=sanitizeClassArt(pool);
    if(art.length){
      // Automatic pictures go straight to students (blocked pictures are already filtered out).
      // Pictures a teacher already selected are never touched here.
      item.art=art; item.artPool=pool; delete item.pendingArt; item.autoArt=false; item.aiArtGenerated=ai.has(String(item.id));
      item.aiArtGeneratedAt=Date.now(); changed++;
    }else item.autoArt=true;
  }
  return changed;
}

function mergeCatalogWithoutReplacingPictures(current,local){
  const next={...(current||{})};
  const raw=next.shorashim;
  const list=Array.isArray(raw)?raw.slice():raw&&typeof raw==='object'?Object.keys(raw).sort((a,b)=>Number(a)-Number(b)).map(k=>raw[k]):[];
  const index=new Map(list.filter(Boolean).map((item,i)=>[String(item.id||''),i]));
  const timestamp=Date.now();
  for(const candidate of (local?.shorashim||[])){
    const id=String(candidate?.id||''); if(!id)continue;
    if(!index.has(id)){
      // Migration additions only; preserve the current catalog order and append.
      list.push({...candidate}); index.set(id,list.length-1); continue;
    }
    const existing=list[index.get(id)];
    if(existing&&!existing.perek&&candidate.perek)existing.perek=candidate.perek;
    const art=sanitizeClassArt(candidate.art);
    // The per-word "waiting for approval" step is off: pictures waiting from before go to students.
    if(existing&&existing.pendingArt){
      const waiting=sanitizeClassArt(existing.pendingArt);
      if(!sanitizeClassArt(existing.art).length&&waiting.length){existing.art=waiting;existing.autoArt=false;}
      delete existing.pendingArt;
    }
    if(existing&&!sanitizeClassArt(existing.art).length&&art.length){
      existing.art=art; existing.autoArt=false; existing.aiArtGenerated=!!candidate.aiArtGenerated;
      existing.aiArtGeneratedAt=candidate.aiArtGeneratedAt||timestamp;
    }
  }
  next.shorashim=list;
  return next;
}

// Chumash Vocab Level 1/2/3 (shorashim/chumash-vocab.js) are copied into the class catalog once,
// with the SAME word ids, so student progress saved under shorashim:chumash-vocab-lN-NNN carries
// over. The version flag lives in Firebase, so a word the teacher deletes later stays deleted.
const CHUMASH_VOCAB_SEED_VERSION=1;
function ensureChumashVocabLists(){
  if(legacyScoped()||Number(state.settings.chumashVocabSeedVersion||0)>=CHUMASH_VOCAB_SEED_VERSION)return[];
  const source=Array.isArray(window.FTT_CHUMASH_VOCAB)?window.FTT_CHUMASH_VOCAB:[];
  const list=state.catalog.shorashim=Array.isArray(state.catalog.shorashim)?state.catalog.shorashim:[];
  const have=new Set(list.map(i=>String(i&&i.id)));
  const added=[];
  for(const w of source){
    if(!w||have.has(String(w.id)))continue;
    const item={id:w.id,front:w.front,english:w.english,hebrew:w.front,listName:w.listName,art:[],artPool:[],hidden:false,source:w.source};
    list.push(item);added.push(item);
  }
  return added;
}
/* ===== Blocked pictures: one simple list for the whole class ===== */
const blockedSettingsPath=()=>`${teacherSettingsPath()}/blockedArt`;
// Every picture a student can see on any word (any track/list/level), once each, in first-seen order.
// This mirrors what the student Art Lab offers (review-categories.js renderArtChoices):
//  - the word's own selected pictures (item.art), exactly as saved (even ones the teacher-side
//    safety filter would reject, because students still see them and the teacher must be able to block them),
//  - the automatic suggestions students get when a word has no real picture of its own (smartArt),
//  - the emoji suggestions every Chumash Vocab word gets (FTT_CHUMASH_EMOJI),
//  - the built-in picture files, and
//  - each word's teacher-side suggested pictures (artPool / waiting pictures).
// Blocked pictures are left out here; they are listed in their own Blocked group.
function pictureValues(a){return(Array.isArray(a)?a:(a&&typeof a==='object'?Object.values(a):[])).map(v=>String(v==null?'':v).trim()).filter(Boolean);}
function studentVisiblePictures(item){
  const out=[],sa=window.FTT_STUDENT_ART,ce=window.FTT_CHUMASH_EMOJI;
  const own=pictureValues(item.art);
  if(sa&&(item.autoArt||sa.genericArt(own)))out.push(...pictureValues(sa.smartArt(item)));else out.push(...own);
  if(ce&&String(item.id||'').startsWith('chumash-vocab-'))out.push(...pictureValues(ce.suggest(item)));
  return out;
}
function usedPictureList(){
  const seen=new Set(),out=[],blocked=new Set(blockedArtList());
  const addRaw=a=>{for(const x of a){if(x&&!seen.has(x)&&!blocked.has(x)){seen.add(x);out.push(x);}}};
  const take=i=>{
    if(!i)return;
    addRaw(studentVisiblePictures(i));
    addRaw(pictureValues(i.artPool).filter(isClassSafeArtChoice));
    addRaw(pictureValues(i.pendingArt).filter(isClassSafeArtChoice));
  };
  for(const t of Object.keys(state.catalog||{}))for(const i of (Array.isArray(state.catalog[t])?state.catalog[t]:[]))take(i);
  for(const l of [window.FTT_BOOKLET_SHORASHIM,window.FTT_CHUMASH_VOCAB])for(const i of (Array.isArray(l)?l:[]))take(i);
  const bi=window.FTT_BUILTIN_PICTURES;if(bi)addRaw(bi.allBuiltIn().map(p=>p.key).filter(k=>/^builtin:file:/.test(k)));
  return out;
}
// Categories live in picture-categories.js (shared with the tests). The teacher can move a picture
// to another group: settings.pictureGroups is a list of {v,g}; a move beats the automatic group.
function pictureGroupOf(v){return window.FTT_PICTURE_GROUPS.groupOf(v,state.settings&&state.settings.pictureGroups);}
async function movePictureToGroup(v,g){
  const PG=window.FTT_PICTURE_GROUPS;if(!PG.GROUPS.includes(g))return;
  const keep=[...PG.overrideMap(state.settings.pictureGroups)].filter(([k])=>k!==v).map(([k,grp])=>({v:k,g:grp}));
  if(PG.autoGroup(v)!==g)keep.push({v,g});
  state.settings.pictureGroups=keep;
  status('☁️ Saving…','syncing');
  await db.ref(`${teacherSettingsPath()}/pictureGroups`).set(keep.length?keep:null);
  status('☁️ Saved');renderPictureBlockPanel();
}
function pictureCellHtml(v,btn){
  const bi=window.FTT_BUILTIN_PICTURES,p=/^builtin:/.test(v)&&bi?bi.allBuiltIn().find(x=>x.key===v):null;
  const face=p?`<img class="picture-img" src="${esc(p.src)}" alt="${esc(p.label)}" title="${esc(p.label)}">`:/^(data:|https?:)/.test(v)?`<img class="picture-img" src="${esc(v)}" alt="Picture">`:`<span class="picture-emoji">${esc(v)}</span>`;
  return `<span class="picture-cell">${face}${btn}</span>`;
}
// After a block, a word that lost a picture gets another from its own suggestions, or none.
function refillItemArt(item,hadCount){
  let art=sanitizeClassArt(item.art);
  if(art.length<hadCount){
    const extra=suggestionPoolOf(item).filter(x=>!art.includes(x));
    art=[...art,...extra].slice(0,Math.min(hadCount,ART_STUDENT_MAX));
    if(!art.length)art=sanitizeClassArt(smartArtCandidatesFor(item.english,item.front));
  }
  item.art=art;item.artPool=suggestionPoolOf(item);delete item.pendingArt;
}
async function setBlockedPictures(list){
  state.settings.blockedArt=list;
  await db.ref(blockedSettingsPath()).set(list.length?list:null);
}
function allCatalogItems(){return Object.keys(state.catalog||{}).flatMap(t=>Array.isArray(state.catalog[t])?state.catalog[t]:[]);}
async function blockPicture(v){
  v=String(v||'').trim();if(!v||blockedArtList().includes(v))return; // already blocked (an admin block cannot be doubled up)
  const had=new Map();
  for(const i of allCatalogItems())if(i&&Array.isArray(i.art))had.set(i,i.art.filter(x=>String(x).trim()).length);
  state.settings.blockedArt=[...classBlockedList(),v]; // from here every picture filter drops it
  for(const i of allCatalogItems()){
    if(!i)continue;
    const touched=[i.art,i.artPool,i.pendingArt].some(a=>Array.isArray(a)&&a.includes(v));
    if(touched)refillItemArt(i,had.get(i)||0);
  }
  status('☁️ Saving…','syncing');
  await setBlockedPictures(state.settings.blockedArt);
  await saveCatalog();
  renderCatalog();
}
async function unblockPicture(v){
  if(adminBlockedList().includes(v))return; // only the owner/admin can lift a site-wide block
  await setBlockedPictures(classBlockedList().filter(x=>x!==v));
  status('☁️ Saved');
  renderCatalog();
}
// Owner/admin block: hidden for every class and every student on the whole site. No teacher can lift it.
async function adminBlockPicture(v){
  v=String(v||'').trim();if(!v||!isSiteAdmin||adminBlockedList().includes(v))return;
  const list=[...adminBlockedList(),v];
  state.adminBlocked=list;
  status('☁️ Saving…','syncing');
  await db.ref(adminBlockedPath()).set(list);
  status('☁️ Saved');renderCatalog();
}
async function adminUnblockPicture(v){
  if(!isSiteAdmin)return;
  const list=adminBlockedList().filter(x=>x!==v);
  state.adminBlocked=list;
  status('☁️ Saving…','syncing');
  await db.ref(adminBlockedPath()).set(list.length?list:null);
  status('☁️ Saved');renderCatalog();
}
const isFilePicture=v=>/^(data:|https?:|builtin:)/.test(v);
function renderPictureBlockPanel(){
  const box=$('teacherPictureBlockPanel');if(!box)return;
  const used=usedPictureList(),mine=classBlockedList().filter(v=>!adminBlockedList().includes(v)),adminList=adminBlockedList();
  const PG=window.FTT_PICTURE_GROUPS,groups=PG.groupAll(used,state.settings&&state.settings.pictureGroups);
  const blockBtn=v=>`<button type="button" class="danger picture-btn" data-block-art="${esc(v)}">${isSiteAdmin?'Block for whole site':'Block'}</button>`;
  const moveOpts=v=>PG.GROUPS.filter(g=>g!==pictureGroupOf(v)&&(g!=='Uploaded or drawn'||isFilePicture(v))).map(g=>`<option value="${esc(g)}">${esc(g)}</option>`).join('');
  const cell=v=>pictureCellHtml(v,blockBtn(v)+`<label class="picture-move-label">Move to <select class="picture-move" data-move-art="${esc(v)}" aria-label="Move this picture to another group"><option value="">…</option>${moveOpts(v)}</select></label>`);
  const shown=PG.GROUPS.filter(g=>groups.get(g).length);
  const sections=shown.map(g=>`<h4 class="picture-group" data-group="${esc(g)}">${esc(g)} <span class="mini-note">(${groups.get(g).length})</span></h4><div class="picture-grid">${groups.get(g).map(cell).join('')}</div>`).join('');
  const breakdown=shown.map(g=>`${esc(g)} ${groups.get(g).length}`).join(' + ');
  const adminCells=adminList.map(v=>pictureCellHtml(v,isSiteAdmin?`<button type="button" class="ghost picture-btn" data-admin-unblock-art="${esc(v)}">Unblock</button>`:'<span class="mini-note">Admin only</span>')).join('')||'<span class="mini-note">Nothing blocked by the admin.</span>';
  const note=isSiteAdmin?'<b>Block for whole site</b> hides a picture for every class and student on the site, and no teacher can lift it.':'<b>Block</b> hides a picture from every word in this class. Pictures the admin blocked are hidden for everyone; only the admin can unblock them.';
  box.innerHTML=`<h3>🖼️ Pictures used for words</h3><p id="pictureCount" class="picture-count">${used.length} picture${used.length===1?'':'s'}${mine.length||adminList.length?` · ${mine.length+adminList.length} blocked`:''}</p><p id="pictureBreakdown" class="mini-note">${breakdown?`${breakdown} = ${used.length}`:''}</p><p class="mini-note">Every picture a student can see on any word, once each, in one group. Use <b>Move to</b> if one is in the wrong group. ${note}</p>
  <div id="pictureGrid">${sections||'<span class="mini-note">No pictures yet.</span>'}</div>
  <h4 class="picture-group" id="adminBlockedHeading">🛑 Blocked by admin <span class="mini-note">(${adminList.length})</span></h4><div id="adminBlockedGrid" class="picture-grid">${adminCells}</div>
  <h4 class="picture-group" id="blockedHeading">🚫 Blocked by you for this class <span class="mini-note">(${mine.length})</span></h4><div id="blockedGrid" class="picture-grid">${mine.map(v=>pictureCellHtml(v,`<button type="button" class="ghost picture-btn" data-unblock-art="${esc(v)}">Unblock</button>`)).join('')||'<span class="mini-note">Nothing blocked.</span>'}</div>
  <div id="ownPicturesPanel"></div>`;
  box.querySelectorAll('[data-block-art]').forEach(b=>b.onclick=()=>isSiteAdmin?adminBlockPicture(b.dataset.blockArt):blockPicture(b.dataset.blockArt));
  box.querySelectorAll('[data-unblock-art]').forEach(b=>b.onclick=()=>unblockPicture(b.dataset.unblockArt));
  box.querySelectorAll('[data-admin-unblock-art]').forEach(b=>b.onclick=()=>adminUnblockPicture(b.dataset.adminUnblockArt));
  box.querySelectorAll('[data-move-art]').forEach(sel=>sel.onchange=()=>{if(sel.value)movePictureToGroup(sel.dataset.moveArt,sel.value);});
  renderOwnPicturesPanel();
}
// Students' own pictures ("My own picture"): the teacher sees every one and can remove any.
const removedOwnKey=k=>String(k).replace(/[.#$\/\[\]]/g,'_');
function studentOwnPictures(){
  const out=[],removed=(state.settings&&state.settings.removedStudentPictures)||{};
  for(const [id,s] of Object.entries(state.students||{})){
    const mp=s&&s.myPictures;if(!mp||typeof mp!=='object')continue;
    for(const [key,p] of Object.entries(mp)){
      if(!p||!p.src)continue;
      const at=removed[id]&&removed[id][removedOwnKey(key)];if(at&&Number(at)>=Number(p.at||0))continue;
      const it=itemFor(key);
      out.push({id,name:s.name||id,key,src:p.src,at:p.at||0,word:it?`${it.front} — ${it.english}`:key});
    }
  }
  return out.sort((x,y)=>String(x.name).localeCompare(String(y.name))||y.at-x.at);
}
async function removeStudentOwnPicture(id,key){
  const stamp=Date.now(),k=removedOwnKey(key),cur=state.settings.removedStudentPictures||{};
  state.settings.removedStudentPictures={...cur,[id]:{...(cur[id]||{}),[k]:stamp}};
  status('☁️ Saving…','syncing');
  await db.ref(`${teacherSettingsPath()}/removedStudentPictures/${id}/${k}`).set(stamp);
  status('☁️ Saved');renderOwnPicturesPanel();
}
function renderOwnPicturesPanel(){
  const box=$('ownPicturesPanel');if(!box)return;
  const list=studentOwnPictures();
  const cards=list.map((p,i)=>`<div class="own-pic-card"><img class="own-pic-img" src="${esc(p.src)}" alt="Picture by ${esc(p.name)}"><div><b>${esc(p.name)}</b><div class="mini-note">${esc(p.word)}</div></div><button type="button" class="danger picture-btn" data-remove-own="${i}">Remove</button></div>`).join('')||'<span class="mini-note">No student has added their own picture yet.</span>';
  box.innerHTML=`<h4 class="picture-group" id="ownPicturesHeading">📷 Students' own pictures <span class="mini-note">(${list.length})</span></h4><p class="mini-note">Added by students with My own picture. Each is shown only to that student, in place of the regular picture.</p><div id="ownPicturesGrid" class="own-pic-grid">${cards}</div>`;
  box.querySelectorAll('[data-remove-own]').forEach(b=>b.onclick=()=>{const p=list[Number(b.dataset.removeOwn)];if(p&&confirm(`Remove ${p.name}'s picture for "${p.word}"?`))removeStudentOwnPicture(p.id,p.key);});
}
function splitKey(k){const i=k.indexOf(':');return[k.slice(0,i),k.slice(i+1)]}function itemFor(key){const[t,id]=splitKey(key);return(state.catalog[t]||[]).find(x=>x.id===id)||(t==='shorashim'&&Array.isArray(window.FTT_BOOKLET_SHORASHIM)?window.FTT_BOOKLET_SHORASHIM.find(x=>x.id===id):null)||(t==='shorashim'&&Array.isArray(window.FTT_CHUMASH_VOCAB)?window.FTT_CHUMASH_VOCAB.find(x=>x.id===id):null)||null}function fmtSec(sec){sec=Math.round(sec||0);const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60);return h?`${h}h ${m}m`:m?`${m}m`:`${sec}s`}function dateLabel(ts){if(!ts)return'Never';return new Date(ts).toLocaleString()}function today(){const d=new Date();return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
// A learned word counts only while it is a real, visible, teacher-approved word: the same rule the student page uses (class-metrics-core.js).
function isCountedWord(item){return !!item&&(window.ShorashimClass?window.ShorashimClass.isAvailable(item):!item.hidden)}
function learned(s,type){return Object.values(s.cards||{}).filter(c=>c.learnedAt&&(!type||c.itemType===type)&&isCountedWord(itemFor(c.itemKey)))}function reviewDone(s){const r=s.dailyReview||{};const total=learned(s).length;const seen=r.date===today()?Object.keys(r.seen||{}).length:0;return{total,seen,complete:!!total&&r.date===today()&&seen>=total}}
function learnedWordKeys(s,type){const M=window.ShorashimMastery,done=(s.reviewCycles&&s.reviewCycles[type]&&s.reviewCycles[type].done)||{};if(!M)return learned(s,type).map(c=>c.itemKey);return M.learnedGroups(s,k=>{const it=itemFor(k);return isCountedWord(it)?it:null},type).map(g=>g.keys.find(k=>done[k])||g.keys[0]);}
function learnedWords(s,type){return learnedWordKeys(s,type).length}
function status(t,k=''){const e=$('teacherCloudStatus');e.textContent=t;e.className='cloud-status '+k}
// Firebase cost (#51): loadAll() reads the catalog, settings, students and scores once, and the
// live listeners bound right after it subscribe to the same paths. Holding the paths open first
// makes that one download instead of two (the class student list with its card drawings is the
// big one). The hold is dropped once the real listeners are attached.
const noSync=()=>{};
function holdPaths(paths){
  const refs=paths.map(path=>db.ref(path));
  refs.forEach(ref=>ref.on('value',noSync,noSync));
  return()=>refs.forEach(ref=>ref.off('value',noSync));
}
let releaseStartupHold=noSync;
const adminBlockedPath=()=>`${ROOT}/adminBlockedArt`;
let adminBlockedBound=false;
async function loadAdminBlocked(){
  if(adminBlockedBound)return;adminBlockedBound=true;
  const apply=snap=>{state.adminBlocked=artValuesOf(snap.val());if(!$('teacherApp').classList.contains('hidden'))renderPictureBlockPanel();};
  try{apply(await db.ref(adminBlockedPath()).once('value'));}catch(err){console.warn('Could not read the site picture block list',err);}
  db.ref(adminBlockedPath()).on('value',apply,()=>{});
}
async function loadAll(){
  status('☁️ Loading…','syncing');
  await loadAdminBlocked();
  if(legacyScoped()){
    const roster=await window.B3TeacherClassRosters.load();
    const selected=roster.classes.find(row=>row.id===activeLegacyClassScope);
    if(!selected)throw new Error('This class is not assigned to your teacher account.');
    scopedStudentIds=selected.studentIds||[];
    releaseStartupHold();
    releaseStartupHold=holdPaths([`${ROOT}/catalog`,`${ROOT}/settings`,`${ROOT}/classes/${activeLegacyClassScope}/settings`,...scopedStudentIds.map(id=>`${ROOT}/students/${id}`),...scopedStudentIds.map(id=>`${ROOT}/leaderboards/match/8/${id}`)]);
    const [catalogSnap,globalSettingsSnap,classSettingsSnap,...studentSnaps]=await Promise.all([
      db.ref(`${ROOT}/catalog`).once('value'),db.ref(`${ROOT}/settings`).once('value'),db.ref(`${ROOT}/classes/${activeLegacyClassScope}/settings`).once('value'),
      ...scopedStudentIds.map(id=>db.ref(`${ROOT}/students/${id}`).once('value'))
    ]);
    state.catalog=withAllTracks(catalogSnap.val()||state.catalog);
    state.settings={minReviewMs:500,studentSiteOpen:true,...(globalSettingsSnap.val()||{}),...(classSettingsSnap.val()||{})};
    state.students=Object.fromEntries(scopedStudentIds.map((id,index)=>[id,studentSnaps[index]?.val()]).filter(([,value])=>value));
    state.leaderboards={match:{'8':{}}};
    const scores=await Promise.all(scopedStudentIds.map(id=>db.ref(`${ROOT}/leaderboards/match/8/${id}`).once('value')));
    scores.forEach((snap,index)=>{if(snap.exists())state.leaderboards.match['8'][scopedStudentIds[index]]=snap.val();});
    bindLegacyScopedListeners(globalSettingsSnap.val()||{});
    releaseStartupHold();releaseStartupHold=noSync;
    $('teacherMinReview').value=String(state.settings.minReviewMs||500);renderStudentSiteControl();renderAll();
    loadShorashimRecordings();status('☁️ Connected');applyRequestedTeacherView();return;
  }
  // Stricter database rules may refuse the whole class student list. That must not
  // stop the words, settings or the teacher's library from loading.
  let studentListBlocked=false;
  // Kept for the life of the page: the live score listener sits one level below
  // `leaderboards`, so letting go of this would download the scores a second time.
  holdPaths([`${SPACE}/catalog`,`${SPACE}/settings`,`${SPACE}/students`,`${SPACE}/leaderboards`]);
  const[a,b,c,d]=await Promise.all([db.ref(`${SPACE}/catalog`).once('value'),db.ref(`${SPACE}/settings`).once('value'),db.ref(`${SPACE}/students`).once('value').catch(err=>{studentListBlocked=true;console.warn('Could not read the class student list',err);return null;}),db.ref(`${SPACE}/leaderboards`).once('value').catch(err=>{console.warn('Could not read the class leaderboards',err);return null;})]);
  state.catalog=withAllTracks(a.val()||state.catalog);
  state.settings={minReviewMs:500,studentSiteOpen:true,...(b.val()||{})};
  state.students=(c&&c.val())||{};
  state.leaderboards=(d&&d.val())||{};
  // Seed the Perek-unit catalog only once.  The version flag is stored in Firebase,
  // so a word deleted later stays deleted even after page reloads or file updates.
  const needsCatalogSeed=!CLASS_MODE&&!legacyScoped()&&Number(state.settings.catalogSeedVersion||0)<CATALOG_SEED_VERSION;
  const p18Added=needsCatalogSeed?ensurePerek18FinalShorashim():[];
  const unitMigration=needsCatalogSeed?ensurePerekUnitsAnd19():{tagged:0,added:[]};
  if(needsCatalogSeed)state.settings.catalogSeedVersion=CATALOG_SEED_VERSION;
  const chumashAdded=ensureChumashVocabLists();
  if(chumashAdded.length)state.settings.chumashVocabSeedVersion=CHUMASH_VOCAB_SEED_VERSION;
  let promoted=0;
  for(const i of (state.catalog.shorashim||[])){ // waiting-for-approval step is off: waiting pictures go to students
    if(!i||!i.pendingArt)continue;
    const w=sanitizeClassArt(i.pendingArt);
    if(!sanitizeClassArt(i.art).length&&w.length)i.art=w;
    delete i.pendingArt;promoted++;
  }
  const needsArt=(state.catalog.shorashim||[]).filter(i=>!i.hidden&&!sanitizeClassArt(i.art).length);
  let repaired=0;
  if(needsArt.length){
    status(`☁️ Checking matching pictures for ${needsArt.length} words…`,'syncing');
    repaired=await fillArtForShorashim(needsArt);
  }
  if(promoted||repaired||chumashAdded.length||p18Added.length||unitMigration.tagged||unitMigration.added.length){
    const saved=await db.ref(`${SPACE}/catalog`).transaction(current=>mergeCatalogWithoutReplacingPictures(current,state.catalog));
    if(saved.committed)state.catalog=withAllTracks(saved.snapshot.val()||state.catalog);
  }
  const stillMissingArt=(state.catalog.shorashim||[]).filter(i=>!i.hidden && !sanitizeClassArt(i.art).length).length;
  if(stillMissingArt)console.warn(`${stillMissingArt} Shorashim words need teacher-selected pictures; no paid API request was made automatically.`);
  if(needsCatalogSeed)await db.ref(`${SPACE}/settings/catalogSeedVersion`).set(CATALOG_SEED_VERSION);
  if(chumashAdded.length)await db.ref(`${SPACE}/settings/chumashVocabSeedVersion`).set(CHUMASH_VOCAB_SEED_VERSION);
  $('teacherMinReview').value=String(state.settings.minReviewMs||500);
  renderStudentSiteControl();
  renderAll();
  loadShorashimRecordings();
  bindFullScopeListener();
  const updates=[];
  if(studentListBlocked)updates.push('student list not available');
  if(p18Added.length)updates.push(`${p18Added.length} Perek 18 word${p18Added.length===1?'':'s'} added`);
  if(unitMigration.tagged)updates.push(`${unitMigration.tagged} existing word${unitMigration.tagged===1?'':'s'} tagged Perek 18`);
  if(unitMigration.added.length)updates.push(`${unitMigration.added.length} Perek 19 word${unitMigration.added.length===1?'':'s'} added`);
  if(repaired)updates.push(`${repaired} picture set${repaired===1?'':'s'} created`);
  status(updates.length?`☁️ Connected • ${updates.join(' • ')}`:'☁️ Connected');
  applyRequestedTeacherView();
}
function renderAll(){if(window.renderShorashimLibrary)window.renderShorashimLibrary();renderDashboard();renderCatalog();renderLeaderboard();if(window.renderShorashimMastery)window.renderShorashimMastery()}
/* ===== Perakim, lists and labels: all teacher-configurable ===== */
function refreshPerekFilter(){
  const sel=$('teacherPerekFilter');if(!sel)return;
  const wanted=sel.value||'all',words=state.catalog.shorashim||[];
  const perakim=[...new Set(words.map(perekOf).filter(n=>n!==null))].sort((a,b)=>a-b);
  const opts=[['all','All Perakim'],...perakim.map(n=>[String(n),window.B3ShorashimUnits.unitLabel('perek:'+n,state.settings.unitLabels)])];
  if(words.some(i=>perekOf(i)===null))opts.push(['none','No perek']);
  sel.innerHTML=opts.map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('');
  sel.value=opts.some(([v])=>v===wanted)?wanted:'all';
  const rename=$('teacherRenameUnit');if(rename)rename.classList.toggle('hidden',currentTrack!=='shorashim'||legacyScoped());
}
function renderBookletControl(){
  const wrap=$('teacherBookletWrap'),box=$('teacherShowBooklet');if(!wrap||!box)return;
  wrap.classList.toggle('hidden',currentTrack!=='shorashim'||legacyScoped());
  box.checked=state.settings.showBooklet!==false;
}
async function renameUnitLabel(){
  const U=window.B3ShorashimUnits,pf=$('teacherPerekFilter')?.value||'all',list=$('teacherListName')?.value||U.DEFAULT_LIST;
  const key=/^\d+$/.test(pf)?'perek:'+pf:'list:'+list;
  const current=U.unitLabel(key,state.settings.unitLabels),fallback=U.defaultUnitLabel(key);
  const scope=key.startsWith('perek:')?`all Perek ${pf} words`:`words in “${list}” that have no perek`;
  const answer=prompt(`Name students see for ${scope}.\nLeave blank to use “${fallback}”.`,current===fallback?'':current);
  if(answer===null)return;
  const label=answer.trim().slice(0,80);
  state.settings.unitLabels={...(state.settings.unitLabels||{})};
  if(label)state.settings.unitLabels[U.labelStorageKey(key)]=label;else delete state.settings.unitLabels[U.labelStorageKey(key)];
  status('☁️ Saving…','syncing');
  await db.ref(`${teacherSettingsPath()}/unitLabels/${U.labelStorageKey(key)}`).set(label||null);
  status('☁️ Saved');renderCatalog();
}
async function setShowBooklet(show){
  state.settings.showBooklet=!!show;
  status('☁️ Saving…','syncing');
  await db.ref(`${teacherSettingsPath()}/showBooklet`).set(!!show);
  status('☁️ Saved');
}

/* ===== Each teacher's own library =====
   Stored at shorashimLibraries/<teacher uid>, separate from every other teacher and
   from the owner. A class only sees what its teacher copies into the class. */
let teacherLibrary={catalog:{shorashim:[],prefix:[],suffix:[]},settings:{}},teacherLibraryUid='';
function libraryAvailable(){return CLASS_MODE&&CLASS_ID_VALID&&window.B3ShorashimUnits.validUid(teacherLibraryUid);}
function libraryRef(){return db.ref(window.B3ShorashimUnits.libraryPath(teacherLibraryUid));}
function renderLibraryStatus(note=''){
  const box=$('teacherLibraryStatus');if(!box)return;
  const U=window.B3ShorashimUnits,c=teacherLibrary.catalog,n=U.countWords(c);
  const units=U.unitsFor(c.shorashim,teacherLibrary.settings.unitLabels).map(u=>`${u.label} (${u.count})`);
  box.textContent=(n?`${n} word${n===1?'':'s'} in your library${units.length?': '+units.join(', '):''}.`:"Your library is empty. Save this class's words into it, or ask the owner to give you a list.")+(note?' '+note:'');
}
async function loadTeacherLibrary(){
  const user=firebase.auth().currentUser;teacherLibraryUid=user?.uid||'';
  const panel=$('teacherLibraryPanel');
  if(!libraryAvailable()){if(panel)panel.classList.add('hidden');return;}
  panel?.classList.remove('hidden');
  try{
    const v=(await libraryRef().once('value')).val()||{};
    teacherLibrary={catalog:window.B3ShorashimUnits.withAllTracks(v.catalog),settings:v.settings||{}};
    // One-time, copy-only migration: a teacher who already built words in this class
    // gets them in their own library. Nothing in the class is moved or changed.
    if(!window.B3ShorashimUnits.countWords(teacherLibrary.catalog)&&window.B3ShorashimUnits.countWords(state.catalog)){
      const added=await saveClassToLibrary();
      renderLibraryStatus(added?`(${added} word${added===1?' was':'s were'} copied from this class to start your library.)`:'');if(window.initShorashimLibrary)window.initShorashimLibrary();return;
    }
    renderLibraryStatus();
    if(window.initShorashimLibrary)window.initShorashimLibrary();
  }catch(err){console.error('Could not load teacher library',err);if($('teacherLibraryStatus'))$('teacherLibraryStatus').textContent='Could not load your library. Please reload the page.';}
}
async function saveClassToLibrary(){
  const U=window.B3ShorashimUnits;let added=0;
  const result=await libraryRef().transaction(cur=>{
    cur=cur||{};const merged=U.mergeCatalogById(cur.catalog,state.catalog);added=merged.added;
    return {...cur,catalog:merged.catalog,settings:U.mergeSettings(cur.settings,{namedLists:state.settings.namedLists,unitLabels:state.settings.unitLabels}),updatedAt:Date.now()};
  });
  if(result.committed){const v=result.snapshot.val()||{};teacherLibrary={catalog:U.withAllTracks(v.catalog),settings:v.settings||{}};}
  return added;
}
function openLibraryDialog(){
  const U=window.B3ShorashimUnits,c=teacherLibrary.catalog,labels=teacherLibrary.settings.unitLabels;
  if(!U.countWords(c))return alert('Your library is empty.');
  const rows=U.unitsFor(c.shorashim,labels).map(u=>[`shorashim|${u.key}`,`🌳 ${u.label}`,u.count]);
  if(c.prefix.length)rows.push(['prefix|*','Prefixes',c.prefix.length]);
  if(c.suffix.length)rows.push(['suffix|*','Suffixes',c.suffix.length]);
  $('teacherLibraryChoices').innerHTML=rows.map(([v,t,n])=>`<label style="display:block;margin:6px 0"><input type="checkbox" data-library-choice="${esc(v)}"> ${esc(t)} <span class="mini-note">(${n} word${n===1?'':'s'})</span></label>`).join('');
  $('teacherLibraryDialog').showModal();
}
async function copyLibraryToClass(e){
  e.preventDefault();
  const U=window.B3ShorashimUnits;
  const chosen=new Set([...$('teacherLibraryChoices').querySelectorAll('[data-library-choice]:checked')].map(x=>x.dataset.libraryChoice));
  if(!chosen.size)return alert('Choose at least one list.');
  const include=(item,track)=>chosen.has(track==='shorashim'?`shorashim|${U.unitKey(item)}`:`${track}|*`);
  status('☁️ Adding words to this class…','syncing');
  let added=0;
  try{
    const result=await db.ref(`${SPACE}/catalog`).transaction(cur=>{const m=U.mergeCatalogById(cur,teacherLibrary.catalog,include);added=m.added;return m.catalog;});
    const nextSettings=U.mergeSettings(state.settings,{namedLists:teacherLibrary.settings.namedLists,unitLabels:teacherLibrary.settings.unitLabels});
    await db.ref(teacherSettingsPath()).update({namedLists:nextSettings.namedLists||null,unitLabels:nextSettings.unitLabels||null});
    state.settings={...state.settings,namedLists:nextSettings.namedLists,unitLabels:nextSettings.unitLabels};
    if(result.committed)state.catalog=withAllTracks(result.snapshot.val()||state.catalog);
    $('teacherLibraryDialog').close();renderAll();
    status(`☁️ Saved • ${added} word${added===1?'':'s'} added to this class`);
  }catch(err){
    console.error('Could not copy library words to class',err);
    status('⚠️ Could not add the words. Please try again.','error');
    alert('Could not add the words to this class. Please try again.');
  }
}
async function copyClassToLibrary(){
  status('☁️ Saving to your library…','syncing');
  try{
    const n=await saveClassToLibrary();
    renderLibraryStatus();
    status(`☁️ Saved • ${n} new word${n===1?'':'s'} added to your library`);
  }catch(err){
    console.error('Could not save class words to library',err);
    renderLibraryStatus('Could not save to your library. Please try again.');
    status('⚠️ Could not save to your library','error');
  }
}
function bindFullScopeListener(){
  if(legacyScoped()||fullScopeListenerBound)return;
  fullScopeListenerBound=true;
  const visible=()=>!$('teacherApp').classList.contains('hidden');
  db.ref(`${SPACE}/catalog`).on('value',snap=>{
    if(!visible()||!snap.exists())return;
    state.catalog=withAllTracks(snap.val());renderAll();
  });
  db.ref(`${SPACE}/settings`).on('value',snap=>{
    if(!visible()||!snap.exists())return;
    state.settings={minReviewMs:500,studentSiteOpen:true,...snap.val()};
    renderStudentSiteControl();renderAll();
  });
  const studentsRef=db.ref(`${SPACE}/students`);
  const applyStudent=snap=>{if(!visible()||!snap.key)return;state.students[snap.key]=snap.val()||{};renderAll();};
  const studentsRefused=err=>console.warn('Live student updates are not available',err);
  studentsRef.on('child_added',applyStudent,studentsRefused);
  studentsRef.on('child_changed',applyStudent,studentsRefused);
  studentsRef.on('child_removed',snap=>{if(!visible()||!snap.key)return;delete state.students[snap.key];renderAll();},studentsRefused);
  state.leaderboards.match=state.leaderboards.match||{};
  const leaderboardsRef=db.ref(`${SPACE}/leaderboards/match`);
  const applyLeaderboard=snap=>{
    if(!visible()||!snap.key)return;
    state.leaderboards.match[snap.key]=snap.val()||{};renderLeaderboard();
  };
  leaderboardsRef.on('child_added',applyLeaderboard);
  leaderboardsRef.on('child_changed',applyLeaderboard);
  leaderboardsRef.on('child_removed',snap=>{if(!visible()||!snap.key)return;delete state.leaderboards.match[snap.key];renderLeaderboard();});
}
function bindLegacyScopedListeners(initialGlobalSettings={}){
  let globalSettings=initialGlobalSettings,classSettings=state.settings;
  const on=(path,callback)=>{const ref=db.ref(path);scopedListeners.push(ref);ref.on('value',callback);};
  on(`${ROOT}/catalog`,snap=>{if(snap.exists())state.catalog=withAllTracks(snap.val());renderAll();});
  on(`${ROOT}/settings`,snap=>{globalSettings=snap.val()||{};state.settings={minReviewMs:500,studentSiteOpen:true,...globalSettings,...classSettings};renderStudentSiteControl();renderCatalog();});
  on(`${ROOT}/classes/${activeLegacyClassScope}/settings`,snap=>{classSettings=snap.val()||{};state.settings={minReviewMs:500,studentSiteOpen:true,...globalSettings,...classSettings};renderStudentSiteControl();renderCatalog();});
  scopedStudentIds.forEach(id=>on(`${ROOT}/students/${id}`,snap=>{if(snap.exists())state.students[id]=snap.val();else delete state.students[id];renderAll();}));
  scopedStudentIds.forEach(id=>on(`${ROOT}/leaderboards/match/8/${id}`,snap=>{if(snap.exists())state.leaderboards.match['8'][id]=snap.val();else delete state.leaderboards.match['8'][id];renderLeaderboard();}));
}
function renderDashboard(){const arr=Object.entries(state.students),total=arr.reduce((n,[,s])=>n+learned(s).length,0),done=arr.filter(([,s])=>reviewDone(s).complete).length,time=arr.reduce((n,[,s])=>n+(s.totalActiveSeconds||0),0);$('teacherStats').innerHTML=[['Students',arr.length],['Learned cards',total],['Class study time',fmtSec(time)],['Review complete today',`${done}/${arr.length}`]].map(([a,b])=>`<div class="tstat"><span>${a}</span><b>${b}</b></div>`).join('');const body=$('teacherStudentsBody');body.innerHTML='';arr.sort((a,b)=>(a[1].name||a[0]).localeCompare(b[1].name||b[0])).forEach(([id,s])=>{const r=reviewDone(s),tr=document.createElement('tr');tr.innerHTML=`<td><b>${esc(s.name||id)}</b></td><td>${learnedWords(s,'shorashim')}</td><td>${learned(s,'prefix').length+learned(s,'suffix').length}</td><td>${fmtSec(s.totalActiveSeconds)}</td><td>${r.total?`${r.seen}/${r.total}${r.complete?' ✓':''}`:'—'}</td><td>${dateLabel(s.lastActive)}</td>`;tr.onclick=()=>openStudent(id);body.appendChild(tr)})}
function openStudent(id){const s=state.students[id];if(!s)return;const cards=learned(s);$('studentDetail').classList.remove('hidden');$('studentDetail').innerHTML=`<div class="student-detail-head"><div><div class="eyebrow">Student details</div><h2>${esc(s.name||id)}</h2></div><button id="closeStudentCloud" class="ghost">Close</button></div><div class="teacher-grid">${[['Shorashim',learned(s,'shorashim').length],['Affixes',learned(s,'prefix').length+learned(s,'suffix').length],['Study time',fmtSec(s.totalActiveSeconds)],['Sessions',(s.sessions||[]).length+(s.activeSession?1:0)],...cycleStats(s)].map(([a,b])=>`<div class="tstat"><span>${a}</span><b>${b}</b></div>`).join('')}</div><h3>Learning history</h3><div>${cards.slice().sort((a,b)=>b.learnedAt-a.learnedAt).map(c=>{const i=itemFor(c.itemKey);return`<div class="history-row-cloud"><b dir="rtl">${esc(i?.front||c.itemId)}</b><span>${esc(i?.english||'')}</span><span>${esc(c.itemType)}${c.itemType==='shorashim'&&i?` • ${perekLabel(i)}`:''}</span><span>${dateLabel(c.learnedAt)}</span><span>${reviewCountText(c)}</span></div>`}).join('')||'<p>No learned cards yet.</p>'}</div><h3>Card gallery</h3><div class="teacher-gallery">${cards.map(cardHTML).join('')}</div>`;$('closeStudentCloud').onclick=()=>$('studentDetail').classList.add('hidden');$('studentDetail').scrollIntoView({behavior:'smooth'})}
function reviewCountText(c){const n=window.B3ReviewCycles?window.B3ReviewCycles.reviewCountOf(c):Math.max(0,Math.floor(Number(c&&c.reviewCount)||0));return n?`Reviewed ${n}×`:'Not reviewed yet'}
function cycleStats(s){const R=window.B3ReviewCycles;if(!R)return[];const out=[];[['shorashim','Review cycle'],['prefix','Prefix cycle'],['suffix','Suffix cycle']].forEach(([t,label])=>{const keys=learnedWordKeys(s,t);if(!keys.length)return;const p=R.peek(s,t,keys);out.push([label,`#${p.cycle} · ${p.left} left`])});return out}
function cardHTML(c){const i=itemFor(c.itemKey);if(!i)return'';const d=c.design||{},arts=(d.arts||[]).map(a=>a.kind==='illustration'?`<div class="art" style="left:${a.left||50}%;top:${a.top||66}%;width:${(a.size||84)*.55}px;height:${(a.size||84)*.4}px"><img src="${esc(a.value)}"></div>`:`<div class="art" style="left:${a.left||50}%;top:${a.top||66}%;font-size:${(a.size||84)*.55}px">${a.value||''}</div>`).join('');return`<div class="teacher-card-mini"><div class="teacher-card-face" style="background:${d.backgroundColor||'#fff9e8'}"><div class="term" style="left:${d.hebrewPos?.left||50}%;top:${d.hebrewPos?.top||28}%;font-size:${Math.min(34,(d.hebrewSize||58)*.55)}px;color:${d.hebrewColor||'#222'}">${esc(i.front)}</div>${arts}${d.drawing?`<img class="drawing" src="${esc(d.drawing)}">`:''}</div><div class="teacher-card-meta">${esc(i.english)}${c.itemType==='shorashim'?` • ${perekLabel(i)}`:''} • ${dateLabel(c.learnedAt)} • ${reviewCountText(c)}</div></div>`}
function listNameOf(i){return i.listName||'Main List'}
function namedLists(){
  state.settings.namedLists=state.settings.namedLists||{};
  const saved=Array.isArray(state.settings.namedLists[currentTrack])?state.settings.namedLists[currentTrack]:[];
  const fromItems=(state.catalog[currentTrack]||[]).map(listNameOf);
  return [...new Set(['Main List',...saved,...fromItems])].sort((a,b)=>a.localeCompare(b));
}
function refreshNamedLists(prefer){const sel=$('teacherListName');if(!sel)return;const names=namedLists();const wanted=prefer||sel.value||'Main List';sel.innerHTML=names.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');sel.value=names.includes(wanted)?wanted:'Main List'}
function commonnessOf(item){const n=Number(item?.commonness??item?.commonnessScore??item?.frequency);return Number.isFinite(n)?Math.max(1,Math.min(10,Math.round(n))):null;}
function needsTeacherApproval(item){const n=commonnessOf(item);return currentTrack==='shorashim'&&n!==null&&n<=5;}
async function toggleTeacherApproval(id){const item=(state.catalog[currentTrack]||[]).find(x=>x.id===id);if(!item)return;item.teacherApproved=item.teacherApproved!==true;renderCatalog();await saveCatalog();}
function renderCatalog(){
  currentTrack=$('teacherTrack').value;
  renderPictureBlockPanel();
  refreshNamedLists();
  refreshPerekFilter();
  renderBookletControl();
  const chosen=$('teacherListName')?.value||'Main List',
        perekFilter=$('teacherPerekFilter')?.value||'all',
        all=state.catalog[currentTrack]||[],
        list=all.filter(i=>listNameOf(i)===chosen).filter(i=>currentTrack!=='shorashim'||perekMatches(i,perekFilter));
  const perekWrap=$('teacherPerekWrap');if(perekWrap)perekWrap.classList.toggle('hidden',currentTrack!=='shorashim');

  $('teacherCatalog').innerHTML=list.map((i,idx)=>{
    const selectedArt=sanitizeClassArt(i.art||[]),pool=suggestionPoolOf(i);
    const art=`<div class="teacher-art-count">Students see ${selectedArt.length}/${ART_STUDENT_MAX} — click a picture to select or unselect it</div>`+pool.map(a=>{const on=selectedArt.includes(a);return `<button type="button" class="teacher-art-chip${on?' selected':''}" data-a="art" data-art="${esc(a)}" aria-pressed="${on}" title="${on?'Shown to students — click to unselect':'Click to show this picture to students'}">${esc(a)}</button>`}).join('');
    const commonness=commonnessOf(i),approvalNeeded=needsTeacherApproval(i),approvalBlock=approvalNeeded?`<div class="approval-box ${i.teacherApproved===true?'approved':'pending'}"><b>Commonness ${commonness}/10</b> — ${i.teacherApproved===true?'Approved for students':'Waiting for your approval'}<button data-a="approve" class="${i.teacherApproved===true?'ghost':'primary'}">${i.teacherApproved===true?'Remove Approval':'✓ Approve Word'}</button></div>`:(commonness?`<div class="mini-note">Commonness ${commonness}/10 • Automatically included</div>`:'');
    const duplicateKeeper=duplicateKeeperFor(i),duplicateBlock=duplicateKeeper?`<div class="approval-box pending"><b>Possible duplicate</b> — another ${esc(i.front)} with the same English meaning (${esc(i.english)}) is already in this list. <button data-a="merge-duplicate" class="danger">Merge Duplicate</button> <button data-a="dismiss-duplicate" class="ghost">Dismiss Suggestion</button></div>`:'';
    const artBlock=currentTrack==='shorashim'
      ? `<div class="teacher-art-preview">${art||'<span class="mini-note">No pictures yet</span>'}</div>`
      : '';

    return `<div class="catalog-teacher-row${i.hidden?' hidden-item':''}" data-id="${esc(i.id)}">
      <div class="mini-actions"><label class="bulk-pick" title="Select for bulk delete"><input type="checkbox" data-a="pick" ${bulkSelected.has(String(i.id))?'checked':''} aria-label="Select ${esc(i.front)}"></label><button data-a="up" ${idx===0?'disabled':''}>▲</button><button data-a="down" ${idx===list.length-1?'disabled':''}>▼</button></div>
      <div class="hebrew">${esc(i.front)}</div>
      <div>
        <b>${esc(i.english)}</b>
        <div class="mini-note">${currentTrack==='shorashim'?`<span class="unit-pill">${perekLabel(i)}</span> • `:''}${i.pasuk?`Pasuk ${esc(i.pasuk)} • `:''}${i.hidden?'Hidden from future learning':'Active'} • ${esc(chosen)}</div>
        ${approvalBlock}
        ${duplicateBlock}
        
        ${artBlock}
      </div>
      <div class="mini-actions">
        <button data-a="edit" class="ghost">Edit Word</button>
        <button data-a="hide" class="${i.hidden?'primary':'ghost'}">${i.hidden?'Restore':'Hide'}</button>
        <button data-a="delete" class="danger catalog-remove-btn">🗑 Delete</button>
      </div>
    </div>`;
  }).join('')||'<p class="mini-note">This list is empty.\nAdd an item or use Bulk Add.</p>';
  const visibleIds=new Set(list.map(i=>String(i.id)));
  [...bulkSelected].forEach(id=>{if(!visibleIds.has(id))bulkSelected.delete(id)});
  updateBulkBar(list);

  [...$('teacherCatalog').querySelectorAll('.catalog-teacher-row')].forEach(row=>{
    const id=row.dataset.id;
    row.querySelector('[data-a=up]').onclick=()=>moveNamed(id,-1);
    row.querySelector('[data-a=down]').onclick=()=>moveNamed(id,1);
    row.querySelector('[data-a=edit]').onclick=()=>openEdit(id);
    row.querySelector('[data-a=hide]').onclick=()=>toggleHide(id);
    row.querySelector('[data-a=delete]').onclick=()=>deleteCatalogItem(id);
    row.querySelector('[data-a=pick]').onchange=e=>{if(e.target.checked)bulkSelected.add(String(id));else bulkSelected.delete(String(id));updateBulkBar(list);};
    const approve=row.querySelector('[data-a=approve]');
    if(approve)approve.onclick=()=>toggleTeacherApproval(id);
    const mergeDuplicate=row.querySelector('[data-a=merge-duplicate]');
    if(mergeDuplicate)mergeDuplicate.onclick=()=>mergeDuplicateWord(id);
    const dismissDuplicate=row.querySelector('[data-a=dismiss-duplicate]');
    if(dismissDuplicate)dismissDuplicate.onclick=()=>dismissDuplicateSuggestion(id);
    row.querySelectorAll('[data-a=art]').forEach(btn=>{
      btn.onclick=()=>togglePictureChoice(id,btn.dataset.art);
    });
  });
}

function englishDuplicateKey(value){
  return String(value||'').toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
}
function duplicateKeeperFor(item){
  if(currentTrack!=='shorashim'||!item||item.duplicateSuggestionDismissed===true)return null;
  const list=state.catalog.shorashim||[], key=hebrewKey(item.front), englishKey=englishDuplicateKey(item.english);
  if(!key||!englishKey)return null;
  const itemIndex=list.findIndex(x=>x.id===item.id);
  if(itemIndex<=0)return null;
  // A suggestion is shown only on later appearances when BOTH the Hebrew and English match.
  for(let n=0;n<itemIndex;n++){
    const x=list[n];
    if(!x.hidden && listNameOf(x)===listNameOf(item) && hebrewKey(x.front)===key && englishDuplicateKey(x.english)===englishKey)return x;
  }
  return null;
}
async function dismissDuplicateSuggestion(id){
  const item=(state.catalog.shorashim||[]).find(x=>x.id===id);
  if(!item)return;
  item.duplicateSuggestionDismissed=true;
  renderCatalog();
  await saveCatalog();
  status(`☁️ Duplicate suggestion dismissed • ${item.front}`);
}

async function mergeDuplicateWord(duplicateId){
  const list=state.catalog.shorashim||[], duplicate=list.find(x=>x.id===duplicateId);
  if(!duplicate)return;
  const key=hebrewKey(duplicate.front), englishKey=englishDuplicateKey(duplicate.english);
  const duplicateIndex=list.findIndex(x=>x.id===duplicate.id);
  const keeper=list.slice(0,duplicateIndex).find(x=>!x.hidden && listNameOf(x)===listNameOf(duplicate) && hebrewKey(x.front)===key && englishDuplicateKey(x.english)===englishKey);
  if(!keeper)return alert('No matching duplicate was found.');
  if(!confirm(`Merge duplicate “${duplicate.front}” into the first copy?\n\nThe duplicate entry will be removed. Student learning history will be moved to the remaining copy.`))return;

  // Keep the strongest useful metadata from both copies.
  keeper.art=sanitizeClassArt([...(keeper.art||[]),...(duplicate.art||[])]);
  if(!keeper.english&&duplicate.english)keeper.english=duplicate.english;
  if(!keeper.hebrew&&duplicate.hebrew)keeper.hebrew=duplicate.hebrew;
  if(!keeper.pasuk&&duplicate.pasuk)keeper.pasuk=duplicate.pasuk;
  if(!keeper.perek&&duplicate.perek)keeper.perek=duplicate.perek;
  if(duplicate.teacherApproved===true)keeper.teacherApproved=true;
  if(Number(duplicate.commonness||0)>Number(keeper.commonness||0))keeper.commonness=duplicate.commonness;

  const oldKey=`shorashim:${duplicate.id}`, newKey=`shorashim:${keeper.id}`;
  const changedStudentIds=Object.entries(state.students||{}).filter(([,student])=>student?.cards?.[oldKey]).map(([studentId])=>studentId);
  state.catalog.shorashim=list.filter(x=>x.id!==duplicate.id);
  status('☁️ Merging duplicate…','syncing');
  const scopedChanges=legacyScoped()?changedStudentIds.filter(id=>scopedStudentIds.includes(id)):changedStudentIds;
  const studentWrites=scopedChanges.map(studentId=>db.ref(`${SPACE}/students/${studentId}`).transaction(student=>B3ShorashimProgressMerge.mergeStudentCards(student,oldKey,newKey,keeper.id)));
  await Promise.all([db.ref(`${SPACE}/catalog`).set(state.catalog),...studentWrites]);
  renderCatalog();
  status(`☁️ Duplicate merged • ${duplicate.front}`);
}

async function removePictureChoice(id,artValue){
  const item=(state.catalog[currentTrack]||[]).find(x=>x.id===id);
  if(!item)return;
  item.art=(Array.isArray(item.art)?item.art:[]).filter(x=>String(x)!==String(artValue));
  item.art=sanitizeClassArt(item.art);
  item.autoArt=false;
  renderCatalog();
  await saveCatalog();
}

async function moveNamed(id,dir){const all=state.catalog[currentTrack],chosen=$('teacherListName').value,pf=$('teacherPerekFilter')?.value||'all',list=all.filter(i=>listNameOf(i)===chosen).filter(i=>currentTrack!=='shorashim'||perekMatches(i,pf)),i=list.findIndex(x=>x.id===id),j=i+dir;if(i<0||j<0||j>=list.length)return;const ai=all.indexOf(list[i]),aj=all.indexOf(list[j]);[all[ai],all[aj]]=[all[aj],all[ai]];renderCatalog();await saveCatalog()}
async function saveCatalog(){status('☁️ Saving…','syncing');await db.ref(`${SPACE}/catalog`).set(state.catalog);status('☁️ Saved')}
async function move(id,dir){const l=state.catalog[currentTrack],i=l.findIndex(x=>x.id===id),j=i+dir;if(i<0||j<0||j>=l.length)return;[l[i],l[j]]=[l[j],l[i]];renderCatalog();await saveCatalog()}
async function toggleHide(id){const i=(state.catalog[currentTrack]||[]).find(x=>x.id===id);if(!i)return;if(!i.hidden&&!confirm(`Remove “${i.front}” from the student learning list?\n\nIt will no longer appear in future learning or review. Any existing student history will be kept, and you can Restore the item later.`))return;i.hidden=!i.hidden;renderCatalog();await saveCatalog()}
/* Bulk delete: tick words in the current list, then delete them all at once. */
const bulkSelected=new Set();
function updateBulkBar(list){
  const bar=$('teacherBulkBar');if(!bar)return;
  bar.classList.toggle('hidden',!list.length);
  const n=bulkSelected.size,all=$('teacherSelectAll'),del=$('teacherDeleteSelected');
  if(all){all.checked=list.length>0&&n===list.length;all.indeterminate=n>0&&n<list.length;all.onchange=()=>{bulkSelected.clear();if(all.checked)list.forEach(i=>bulkSelected.add(String(i.id)));renderCatalog();};}
  const lbl=$('teacherSelectAllLabel');if(lbl)lbl.textContent=`Select all (${list.length})`;
  if(del){del.disabled=!n;del.textContent=`🗑 Delete Selected (${n})`;del.onclick=deleteSelectedCatalogItems;}
  const clr=$('teacherClearSelected');if(clr){clr.classList.toggle('hidden',!n);clr.onclick=()=>{bulkSelected.clear();renderCatalog();};}
}
async function deleteSelectedCatalogItems(){
  const list=state.catalog[currentTrack]||[],picked=list.filter(x=>bulkSelected.has(String(x.id)));
  if(!picked.length)return;
  const preview=picked.slice(0,12).map(x=>`• ${x.front}${x.english?` — ${x.english}`:''}`).join('\n')+(picked.length>12?`\n…and ${picked.length-12} more`:'');
  if(!confirm(`Permanently delete ${picked.length} word${picked.length===1?'':'s'}?\n\n${preview}\n\nThis removes them from Firebase. This cannot be undone.`))return;
  const ids=new Set(picked.map(x=>String(x.id)));
  state.catalog[currentTrack]=list.filter(x=>!ids.has(String(x.id)));
  bulkSelected.clear();
  renderCatalog();
  await saveCatalog();
}
async function deleteCatalogItem(id){
  const list=state.catalog[currentTrack]||[],i=list.find(x=>x.id===id);
  if(!i)return;
  if(!confirm(`Permanently delete “${i.front}”?\n\nThis removes the word from Firebase. It will stay deleted after page reloads and future website-file updates. This cannot be undone.`))return;
  state.catalog[currentTrack]=list.filter(x=>x.id!==id);
  renderCatalog();
  await saveCatalog();
}
function openEdit(id=null){
  const i=id?(state.catalog[currentTrack]||[]).find(x=>x.id===id):null;
  $('tDialogTitle').textContent=i?'Edit Item':'Add Item';
  $('tEditId').value=i?.id||'';
  $('tListName').value=i?listNameOf(i):($('teacherListName')?.value||'Main List');
  const selectedPerek=$('teacherPerekFilter')?.value;
  $('tPerek').value=i?String(perekOf(i)??''):(/^\d+$/.test(selectedPerek||'')?selectedPerek:'');
  $('tFront').value=i?.front||'';
  $('tEnglish').value=i?.english||'';
  $('tPasuk').value=i?.pasuk||'';
  $('tWord').value=i?.hebrew||'';
  $('tExamples').value=(i?.examples||[]).map(x=>`${x.hebrew} | ${x.english}`).join('\n');
  $('tWordWrap').classList.toggle('hidden',currentTrack!=='shorashim');
  $('tExamplesWrap').classList.toggle('hidden',currentTrack==='shorashim');
  $('tPerekWrap').classList.toggle('hidden',currentTrack!=='shorashim');
  $('teacherCatalogDialog').showModal();
}
async function saveEdit(e){
  e.preventDefault();
  const l=state.catalog[currentTrack],id=$('tEditId').value;
  const perekInput=window.B3ShorashimUnits.parsePerekInput($('tPerek').value);
  if(currentTrack==='shorashim'&&!perekInput.ok){alert(`Perek must be a whole number from 1 to ${window.B3ShorashimUnits.MAX_PEREK}, or blank for no perek.`);return;}
  let i=id?l.find(x=>x.id===id):null;
  if(!i){
    i={id:`custom-${currentTrack}-${Date.now()}`,art:[],autoArt:currentTrack==='shorashim',hidden:false};
    l.push(i);
  }
  i.listName=$('tListName').value.trim()||'Main List';
  const proposedFront=$('tFront').value.trim();
  if(currentTrack==='shorashim'){
    const clash=l.find(x=>x.id!==i.id && listNameOf(x)===i.listName && hebrewKey(x.front)===hebrewKey(proposedFront));
    if(clash){alert(`“${proposedFront}” is already in this list. Edit the existing copy instead of creating a duplicate.`);return;}
  }
  i.front=proposedFront;
  i.english=$('tEnglish').value.trim();
  i.pasuk=$('tPasuk').value.trim();
  if(currentTrack==='shorashim'){
    if(perekInput.value===null)delete i.perek;else i.perek=perekInput.value;
    i.hebrew=$('tWord').value.trim();
    // Fill only missing artwork; editing a translation never replaces a teacher's existing choices.
    if(!sanitizeClassArt(i.art).length){
      i.autoArt=true;
      status('☁️ Creating picture choices…','syncing');
      await fillArtForShorashim([i]);
    }
  }else{
    if(!Array.isArray(i.art)||!i.art.length)i.art=['✨','⭐','🖍️'];
    i.examples=$('tExamples').value.split('\n').map(x=>x.trim()).filter(Boolean).map(line=>{const[a,...b]=line.split('|');return{hebrew:a.trim(),english:b.join('|').trim()}});
  }
  $('teacherCatalogDialog').close();
  renderCatalog();
  await saveCatalog();
}
function renderStudentSiteControl(){
  const btn=$('toggleStudentSite'), text=$('studentSiteStatusText');
  if(!btn||!text)return;
  const open=state.settings.studentSiteOpen!==false;
  text.textContent=open?'OPEN — students can use Shorashim right now.':'CLOSED — students cannot use Shorashim right now.';
  btn.textContent=open?'🔒 Close Student Website':'🔓 Open Student Website';
  btn.className=open?'danger':'primary';
  const wrap=btn.closest('.site-access-control');if(wrap)wrap.classList.toggle('closed',!open);
}
async function toggleStudentSite(){
  const currentlyOpen=state.settings.studentSiteOpen!==false;
  if(currentlyOpen&&!confirm('Close the Shorashim student website now? Students who are already using it will also be shown the closed screen.'))return;
  state.settings.studentSiteOpen=!currentlyOpen;
  renderStudentSiteControl();
  status('☁️ Saving…','syncing');
  await db.ref(`${teacherSettingsPath()}/studentSiteOpen`).set(state.settings.studentSiteOpen);
  status('☁️ Saved');
}
async function loadAccess(){const a=await db.ref('posukPractice/allowedStudents').once('value');renderRoster(a.val()||{})}
function renderRoster(v){const rows=Object.entries(v).map(([id,x])=>({id,name:x?.name||id})).sort((a,b)=>a.name.localeCompare(b.name));$('rosterList').innerHTML=rows.map(r=>`<div class="roster-row"><span>${esc(r.name)}</span><button class="danger small" data-remove="${esc(r.id)}">Remove</button></div>`).join('')||'<p>No approved students yet.</p>';[...$('rosterList').querySelectorAll('[data-remove]')].forEach(b=>b.onclick=async()=>{if(!confirm('Remove this student from approved access?'))return;await db.ref('posukPractice/allowedStudents/'+b.dataset.remove).remove();loadAccess()})}
function slug(n){return n.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')}
function renderLeaderboard(){const match=state.leaderboards.match||{};$('leaderboardTeacher').innerHTML=Object.keys(match).sort((a,b)=>Number(a)-Number(b)).map(k=>{const rows=Object.entries(match[k]||{}).map(([id,x])=>({id,...x})).filter(x=>Number.isFinite(Number(x.time))).sort((a,b)=>a.time-b.time);return`<h3>${esc(k)}-pair Match</h3>${rows.length?`<table class="teacher-table"><thead><tr><th>#</th><th>Student</th><th>Time</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td>${i+1}</td><td>${esc(r.name||r.id)}</td><td>${(r.time/1000).toFixed(2)}s</td></tr>`).join('')}</tbody></table>`:'<p class="mini-note">No scores yet.</p>'}`}).join('')||'<p>No leaderboard scores yet.</p>'}
function bindTabs(){document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.teacher-tab').forEach(x=>x.classList.add('hidden'));$('tab-'+b.dataset.tab).classList.remove('hidden');if(b.dataset.tab==='access'){loadAccess();renderStudentSiteControl()}if(b.dataset.tab==='recordings'){loadShorashimRecordings()}})}
function applyRequestedTeacherView(){
  const params=new URLSearchParams(window.location.search);
  const tab=params.get('tab');
  if(!['dashboard','lists','access','recordings','leaderboard'].includes(tab||''))return;
  const btn=document.querySelector('[data-tab="'+tab+'"]');
  if(btn)btn.click();
  if(tab==='lists'&&params.get('approval')==='pending'){
    const pending=(state.catalog.shorashim||[]).find(function(item){
      const n=commonnessOf(item);
      return item&&item.hidden!==true&&item.teacherApproved!==true&&n!==null&&n<=5;
    });
    if(pending){
      if($('teacherTrack'))$('teacherTrack').value='shorashim';
      currentTrack='shorashim';
      refreshNamedLists(listNameOf(pending));
      if($('teacherPerekFilter'))$('teacherPerekFilter').value='all';
      renderCatalog();
      setTimeout(function(){
        const approve=$('#teacherCatalog [data-a=approve]');
        if(approve){
          const box=approve.closest('.approval-box');
          if(box)box.scrollIntoView({behavior:'smooth',block:'center'});
        }
      },80);
    }
  }
}

$('teacherLogout').textContent='Sign out';
$('teacherLogout').onclick=()=>window.B3SiteSettings.signOut().then(()=>location.reload());
$('teacherTrack').onchange=()=>{refreshNamedLists();renderCatalog()};
$('teacherListName').onchange=renderCatalog;
$('teacherPerekFilter').onchange=renderCatalog;
$('teacherNewList').onclick=async()=>{
  const n=prompt('Name the new learning list:');if(!n?.trim())return;
  const name=n.trim();state.settings.namedLists=state.settings.namedLists||{};
  const lists=Array.isArray(state.settings.namedLists[currentTrack])?state.settings.namedLists[currentTrack]:[];
  if(namedLists().some(x=>x.toLowerCase()===name.toLowerCase())){alert('A list with that name already exists.');refreshNamedLists(name);return}
  state.settings.namedLists[currentTrack]=[...lists,name];
  status('☁️ Saving…','syncing');await db.ref(teacherSettingsPath()).set(state.settings);status('☁️ Saved');
  refreshNamedLists(name);renderCatalog();$('teacherListName').value=name;renderCatalog()
};
$('teacherBulkAdd').onclick=()=>{
  $('bulkListLabel').textContent=$('teacherListName').value||'Main List';
  // The perek must be chosen in the dialog every time (#571). It starts empty and is never
  // taken from the filter, so words cannot silently land in the wrong perek.
  $('bulkPerek').value='';
  $('bulkNoPerek').checked=false;
  $('bulkPerekWrap').classList.toggle('hidden',currentTrack!=='shorashim');
  $('bulkNoPerekWrap').classList.toggle('hidden',currentTrack!=='shorashim'||!CLASS_MODE);
  $('bulkPerekLabel').style.display='none';
  $('bulkItems').value='';
  $('teacherBulkDialog').showModal();
};
$('saveBulkItems').onclick=async e=>{
  e.preventDefault();
  const name=$('teacherListName').value||'Main List',
        lines=$('bulkItems').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),
        l=state.catalog[currentTrack],
        added=[],
        bulkPerek=window.B3ShorashimUnits.bulkPerekChoice($('bulkPerek').value,{noPerekAllowed:CLASS_MODE,noPerekChecked:$('bulkNoPerek').checked});
  if(currentTrack==='shorashim'&&!bulkPerek.ok){alert(bulkPerek.error);$('bulkPerek').focus();return;}
  for(const line of lines){
    const parts=line.split('|').map(x=>x.trim());
    if(parts.length<2||!parts[0]||!parts[1])continue;
    const isShoreshim=currentTrack==='shorashim';
    if(isShoreshim && l.some(x=>listNameOf(x)===name && hebrewKey(x.front)===hebrewKey(parts[0])))continue;
    const item={
      id:`bulk-${currentTrack}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
      listName:name,
      front:parts[0],
      english:parts[1],
      art:isShoreshim?[]:['✨','⭐','🖍️'],
      autoArt:isShoreshim,
      hidden:false
    };
    if(isShoreshim){
      if(bulkPerek.value!==null)item.perek=bulkPerek.value;
      item.hebrew=parts[2]||parts[0];
      item.pasuk=parts[3]||'';
    }
    l.push(item);
    if(isShoreshim)added.push(item);
  }
  $('teacherBulkDialog').close();
  renderCatalog();
  if(added.length){
    status(`☁️ Creating pictures for ${added.length} new word${added.length===1?'':'s'}…`,'syncing');
    await fillArtForShorashim(added);
  }
  await saveCatalog();
  const missing=added.filter(i=>!sanitizeClassArt(i.art).length).length;
  if(missing)status(`☁️ Saved • ${missing} new word(s) still need pictures; retry when picture service is available`);
};
$('toggleStudentSite').onclick=toggleStudentSite;
$('teacherMinReview').onchange=async()=>{state.settings.minReviewMs=+$('teacherMinReview').value;await db.ref(teacherSettingsPath()).set(state.settings)};
$('teacherAddItem').onclick=()=>openEdit();
$('teacherRenameUnit').onclick=renameUnitLabel;
$('teacherShowBooklet').onchange=e=>setShowBooklet(e.target.checked);
$('teacherLibraryFromClass').onclick=copyClassToLibrary;
$('teacherLibraryToClass').onclick=openLibraryDialog;
$('cancelLibraryCopy').onclick=()=>$('teacherLibraryDialog').close();
$('saveLibraryCopy').onclick=copyLibraryToClass;
$('tCancelItem').onclick=()=>$('teacherCatalogDialog').close();
$('cancelBulkItems').onclick=()=>$('teacherBulkDialog').close();
$('tSaveItem').onclick=saveEdit;
$('addAccessName').onclick=async()=>{const name=$('newAccessName').value.trim(),id=slug(name);if(!id)return;await db.ref('posukPractice/allowedStudents/'+id).set({name});$('newAccessName').value='';$('accessNameMsg').textContent='Added ✓';loadAccess()};
bindTabs();
let teacherAppOpened=false;
function openTeacherApp(){if(teacherAppOpened)return;teacherAppOpened=true;$('teacherGate').classList.add('hidden');$('teacherApp').classList.remove('hidden');loadAll().catch(err=>{console.error('Could not load this class',err);status('⚠️ Could not load everything for this class. Please reload.','error');}).finally(()=>loadTeacherLibrary())}
async function checkClassTeacher(user,access){
  if(!user||!access?.authorized){$('teacherGoogleSignIn').classList.remove('hidden');$('teacherGateMsg').textContent=user?'This Google account is not a Fun Torah Tools teacher.':'Sign in with your teacher Google account.';return}
  activeTeacherAccess=access;isSiteAdmin=access.role==='admin';
  if(!isSiteAdmin){$('tab-access').classList.add('hidden');document.querySelector('[data-tab="access"]').classList.add('hidden');}
  const admin=access.role==='admin';
  if(!admin&&!(access.classIds||[]).includes(CLASS_ID)){$('teacherGateMsg').textContent='This class is not assigned to your teacher account.';return}
  const cls=(await db.ref(`b3Games/workspaces/${window.B3_APP_CONTEXT?.workspaceId||'b3-2026'}/classes/${CLASS_ID}`).once('value')).val();
  if(!cls||cls.active===false||(!admin&&cls.toolGrants?.shorashim!==true)){$('teacherGateMsg').textContent='Shorashim is not turned on for this class. Ask the admin.';return}
  $('teacherGoogleSignIn').classList.add('hidden');
  document.querySelector('.topbar h1').textContent=`Shorashim Learning Lab · ${cls.name||CLASS_ID}`;
  openTeacherApp();
}
function openOwnClass(ids){
  const go=id=>{const u=new URL(location.href);u.searchParams.set('class',id);u.searchParams.delete('v');location.replace(u.href)};
  const own=(ids||[]).filter(id=>id&&id!=='*');
  if(own.length===1){$('teacherGateMsg').textContent='Opening your class…';go(own[0]);return}
  $('teacherGateMsg').textContent='Choose your class.';
  window.B3TeacherClassRosters.load().then(r=>{
    const rows=(r.classes||[]).filter(c=>own.includes(c.id));
    $('teacherGateMsg').innerHTML=rows.map(c=>`<button type="button" class="primary" style="margin:6px" data-pick-class="${esc(c.id)}">${esc(c.name||c.id)}</button>`).join('')||'You have no class assigned. Ask the admin.';
    $('teacherGateMsg').querySelectorAll('[data-pick-class]').forEach(b=>b.onclick=()=>go(b.dataset.pickClass));
  }).catch(()=>{$('teacherGateMsg').textContent='Could not load your classes. Open Shorashim from Teacher Home.'});
}
if(CLASS_MODE){
  // Class teachers and B3 teachers use the same verified Google sign-in flow.
  $('teacherGateMsg').textContent='Sign in with your teacher Google account.';
  if(!CLASS_ID_VALID){
    $('teacherGateMsg').textContent='This class link is not valid. Open Shorashim from your teacher home page.';
    $('teacherGoogleSignIn').disabled=true;
  }else{
    $('teacherGoogleSignIn').onclick=()=>window.B3SiteSettings.signInWithGoogle().catch(err=>{$('teacherGateMsg').textContent=err?.message||'Google sign-in did not complete.'});
    window.B3SiteSettings.onAuthStateChanged((user,authorized,access)=>checkClassTeacher(user,access).catch(err=>{console.error(err);$('teacherGateMsg').textContent='Could not check your teacher account.'}));
  }
}else{
  const B3_CLASSES=CLASS_ID?[CLASS_ID]:['et','wt'];
  $('teacherGateMsg').textContent='Sign in with your teacher Google account to open the dashboard.';
  $('teacherGoogleSignIn').onclick=()=>window.B3SiteSettings.signInWithGoogle().catch(err=>{$('teacherGateMsg').textContent=err?.message||'Google sign-in did not complete.'});
  window.B3SiteSettings.onAuthStateChanged((user,authorized,access)=>{
    if(!user||!access?.authorized){
      if(user)$('teacherGateMsg').textContent='This Google account is not authorized as a Fun Torah Tools teacher.';
      return;
    }
    const ids=access.classIds||[];
    if(!CLASS_ID){
      // Never start on a class quietly: ask, then reopen this page with that class.
      $('teacherGoogleSignIn').classList.add('hidden');
      $('teacherGateMsg').textContent='Choose your class.';
      window.B3ClassGate.requireInUrl(path=>db.ref(path).once('value').then(s=>s.val()),access,window.B3_APP_CONTEXT?.workspaceId)
        .catch(()=>{$('teacherGateMsg').textContent='Could not load your classes. Open Shorashim from Teacher Home.'});
      return;
    }
    activeTeacherAccess=access;isSiteAdmin=access.role==='admin';
    if(isSiteAdmin){
      document.querySelector('.topbar h1').textContent='Shorashim Learning Lab';
      openTeacherApp();
    }else if(CLASS_ID&&LEGACY_CLASS_IDS.includes(CLASS_ID)&&ids.includes(CLASS_ID)){
      activeLegacyClassScope=CLASS_ID;
      document.querySelector('.topbar h1').textContent=`Shorashim Learning Lab · ${CLASS_ID.toUpperCase()}`;
      $('tab-access').classList.add('hidden');document.querySelector('[data-tab="access"]').classList.add('hidden');
      openTeacherApp();
    }else if(!CLASS_ID){
      // Already signed in as a teacher but this link names no class: go to the teacher's class
      // instead of leaving the sign-in card on screen (issue 410).
      $('teacherGoogleSignIn').classList.add('hidden');
      openOwnClass(ids);
    }else{
      $('teacherGateMsg').textContent='This Google account is not assigned to the B3 Shorashim classes.';
    }
  });
}

/* ===== Shorashim recording approvals ===== */
const STUDENT_REWARDS_AUTO_AWARD_URL="https://us-central1-b3-games.cloudfunctions.net/studentRewardsAutoAward";
let shorashimRecordingRows=[];
{const a=$('shorashimMainPage');if(a&&CLASS_ID)a.href='revamp/teacher.html?class='+encodeURIComponent(CLASS_ID);}

function recordingTime(v){
  const n=Number(v||0); if(!n)return "";
  try{return new Date(n).toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});}catch(e){return "";}
}
function recordingModeLabel(r){
  return (r.noHints===true||r.mode==="no-hints") ? "🏆 No Hints Challenge" : "🎙️ Record Chazara";
}
function recordingPoints(r){return Number(r.points||((r.noHints===true||r.mode==="no-hints")?3:2));}
async function loadShorashimRecordings(){
  const box=$('shorashimRecordingsList'); if(!box)return;
  try{
    const rows=[];
    if(legacyScoped()){
      const snaps=await Promise.all(scopedStudentIds.map(id=>db.ref(`${ROOT}/recordingEvents/${id}`).once('value')));
      snaps.forEach((studentSnap,index)=>studentSnap.forEach(eventSnap=>{const r=eventSnap.val()||{};rows.push({studentId:scopedStudentIds[index],eventId:eventSnap.key,...r});}));
    }else{
      const snap=await db.ref(`${SPACE}/recordingEvents`).once('value');
      snap.forEach(studentSnap=>studentSnap.forEach(eventSnap=>{const r=eventSnap.val()||{};rows.push({studentId:studentSnap.key,eventId:eventSnap.key,...r});}));
    }
    rows.sort((a,b)=>Number(b.createdAt||0)-Number(a.createdAt||0));
    shorashimRecordingRows=rows;
    renderShorashimRecordings();
    await markShorashimWaiting();
  }catch(e){
    console.error(e); box.innerHTML='<p class="mini-note">Could not load recordings.</p>';
  }
}
// The recordings list keeps every recording ever sent, and its own "pending" mark can be old or from another class. The server's
// list for this class (also the red number on Teacher Home) decides what still waits, so both always show the same.
async function markShorashimWaiting(){
  try{
    const data=await shorashimTeacherPointsAction({action:'list-chazara-pending'});
    shorashimRecordingRows=B3WaitingRules.mergeShorashim(shorashimRecordingRows,data.requests);
    renderShorashimRecordings();
  }catch(e){console.warn('Could not check which Shorashim recordings still wait',e);}
}
function renderShorashimRecordings(){
  const box=$('shorashimRecordingsList'); if(!box)return;
  const pending=shorashimRecordingRows.filter(B3WaitingRules.isShorashimWaiting);
  const badge=$('recordingsBadge');
  if(badge){badge.textContent=String(pending.length);badge.classList.toggle('hidden',pending.length===0);}
  if(!shorashimRecordingRows.length){box.innerHTML='<p class="mini-note">No Shorashim recordings have been submitted yet.</p>';return;}
  box.innerHTML=shorashimRecordingRows.map(r=>{
    const st=String(r.pointRequestStatus||r.status||"pending");
    const pendingReady=st==="pending"&&!!r.pointRequestId;
    const statusLabel=st==="approved"?"✅ Approved":st==="rejected"?"❌ Rejected":st==="elsewhere"?"✔️ Not waiting here (already handled, or in another class)":r.pointRequestId?"⏳ Waiting for approval":"⚠️ Points request not connected";
    return `<div class="teacher-panel" style="margin:12px 0;padding:16px">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap">
        <div><div style="font-size:1.25rem;font-weight:900">${esc(r.studentName||r.studentId)}</div>
        <div class="mini-note">${recordingModeLabel(r)} • <b>${recordingPoints(r)} points</b> • ${esc(recordingTime(r.createdAt))}</div></div>
        <b>${statusLabel}</b>
      </div>
      ${r.audioURL?`<audio controls preload="none" src="${esc(r.audioURL)}" style="width:100%;margin:12px 0"></audio>`:'<p class="mini-note">Audio file unavailable.</p>'}
      ${pendingReady?`<div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="primary" onclick="reviewShorashimRecording('${esc(r.pointRequestId)}','approve')">✓ Approve ${recordingPoints(r)} Points</button>
        <button class="ghost" style="border-color:#dc2626;color:#b91c1c" onclick="reviewShorashimRecording('${esc(r.pointRequestId)}','reject')">✕ Reject</button>
      </div>`:''}
    </div>`;
  }).join('');
}
async function teacherRewardsToken(){
  let user=firebase.auth().currentUser;
  if(!user){
    user=(await window.B3SiteSettings.signInWithGoogle())||firebase.auth().currentUser;
  }
  if(String(user?.email||"").toLowerCase()!=="simcha5770@gmail.com")throw new Error("Please sign in with simcha5770@gmail.com.");
  return user.getIdToken(true);
}
async function reviewShorashimRecording(requestId,action){
  try{
    const token=await teacherRewardsToken();
    const resp=await fetch(STUDENT_REWARDS_AUTO_AWARD_URL,{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},body:JSON.stringify({action:action==="approve"?"approve-point-request":"reject-point-request",requestId})});
    const data=await resp.json().catch(()=>({}));
    if(!resp.ok)throw new Error(data.error||"Could not update this recording.");
    const row=shorashimRecordingRows.find(x=>x.pointRequestId===requestId);
    if(row)row.pointRequestStatus=action==="approve"?"approved":"rejected";
    renderShorashimRecordings();
  }catch(e){alert(e.message||"Could not update this recording.");}
}
window.reviewShorashimRecording=reviewShorashimRecording;
window.addEventListener("DOMContentLoaded",()=>{
  const sign=$('recordingsGoogleSignIn');
  if(sign)sign.onclick=async()=>{try{const token=await teacherRewardsToken();$('recordingsAuthStatus').textContent="✓ Signed in — approvals are ready.";sign.textContent="✓ Google Signed In";}catch(e){$('recordingsAuthStatus').textContent=e.message||"Sign-in failed.";}};
  firebase.auth().onAuthStateChanged(u=>{
    const s=$('recordingsAuthStatus');
    if(s)s.textContent=u&&String(u.email||"").toLowerCase()==="simcha5770@gmail.com"?"✓ Signed in — approvals are ready.":"Sign in when you are ready to approve or reject.";
  });
});


/* Shorashim recordings: keep recovered submissions and use the teacher session
   that was authenticated by the dashboard gate. */
function shorashimRecordingDuration(record){
 const ms=Number(record.durationMs);
 if(!Number.isFinite(ms)||ms<=0)return 'Length unavailable';
 const sec=Math.max(1,Math.round(ms/1000));
 return 'Length '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
}
function missingShorashimRequest(record){
 return !record.pointRequestId&&!!record.eventId&&!['approved','rejected'].includes(String(record.pointRequestStatus||''));
}
teacherRewardsToken=async function(){
 const user=firebase.auth().currentUser;
 if(!user)throw new Error('Your teacher sign-in expired. Sign in from Teacher Center again.');
 return user.getIdToken();
};
async function shorashimTeacherPointsAction(payload){
 const token=await teacherRewardsToken();
 const response=await fetch(STUDENT_REWARDS_AUTO_AWARD_URL,{
   method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
   body:JSON.stringify({classId:CLASS_ID||undefined,...payload})
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'Could not update Student Rewards.');
 return result;
}
async function repairShorashimRecording(record){
 const result=await shorashimTeacherPointsAction({action:'repair-shorashim-recording',studentId:record.studentId,eventId:record.eventId});
 record.pointRequestId=result.requestId||'';
 record.pointRequestStatus=result.status||'pending';
 return result;
}
const priorShorashimRecordingsRender=renderShorashimRecordings;
renderShorashimRecordings=function(){
 priorShorashimRecordingsRender();
 const box=$('shorashimRecordingsList');
 if(!box)return;
 const panels=Array.from(box.children);
 shorashimRecordingRows.forEach((record,index)=>{
   const panel=panels[index];
   if(!panel)return;
   const details=panel.querySelector('.mini-note');
   if(details){
     const len=document.createElement('span');
     len.textContent=' • '+shorashimRecordingDuration(record);
     details.appendChild(len);
   }
   if(!missingShorashimRequest(record))return;
   const connect=document.createElement('button');
   connect.type='button';connect.className='ghost';
   connect.textContent='🔧 Connect Points Request';
   connect.addEventListener('click',async()=>{
     connect.disabled=true;connect.textContent='Connecting…';
     try{
       await repairShorashimRecording(record);
       renderShorashimRecordings();
     }catch(error){
       connect.disabled=false;connect.textContent='🔧 Retry Connecting';
       alert(error.message||'Could not connect points.');
     }
   });
   panel.appendChild(connect);
 });
 const missing=shorashimRecordingRows.filter(missingShorashimRequest).length;
 const all=$('repairShorashimRecordingRequests');
 if(all){all.disabled=missing===0;all.textContent=missing?'🔧 Connect '+missing+' Missing Points Request'+(missing===1?'':'s'):'✓ All Points Requests Connected';}
};
reviewShorashimRecording=async function(requestId,action){
 try{
   const data=await shorashimTeacherPointsAction({action:action==='approve'?'approve-point-request':'reject-point-request',requestId});
   const row=shorashimRecordingRows.find(r=>r.pointRequestId===requestId);
   if(row)row.pointRequestStatus=data.status||(action==='approve'?'approved':'rejected');
   await loadShorashimRecordings();
 }catch(error){alert(error.message||'Could not update recording.');}
};
window.reviewShorashimRecording=reviewShorashimRecording;
window.addEventListener('DOMContentLoaded',()=>{
 const sign=$('recordingsGoogleSignIn');
 if(sign)sign.hidden=true;
 const bulk=$('repairShorashimRecordingRequests');
 if(bulk)bulk.onclick=async()=>{
   bulk.disabled=true;
   const rows=shorashimRecordingRows.filter(missingShorashimRequest);
   let repaired=0;const errors=[];
   for(const record of rows){
     try{await repairShorashimRecording(record);repaired++;}
     catch(error){errors.push((record.studentName||record.studentId)+': '+(error.message||'Could not connect'));}
   }
   await loadShorashimRecordings();
   const message=$('recordingsAuthStatus');
   if(message)message.textContent=repaired+' connected'+(errors.length?' · '+errors.length+' need attention: '+errors.slice(0,2).join('; '):' · Ready for approval');
 };
});

// ---- 20-suggestion picture picker ----
async function togglePictureChoice(id,artValue){
  const item=(state.catalog[currentTrack]||[]).find(x=>x.id===id);
  if(!item)return;
  const v=String(artValue);
  const selected=sanitizeClassArt(item.art||[]);
  item.artPool=suggestionPoolOf(item); // an unselected picture stays as a suggestion
  if(selected.includes(v)){
    item.art=selected.filter(x=>x!==v);
  }else if(selected.length>=ART_STUDENT_MAX){
    alert(`Students can see up to ${ART_STUDENT_MAX} pictures. Unselect one first.`);
    return;
  }else{
    item.art=[...selected,v];
  }
  item.autoArt=false;delete item.pendingArt;
  renderCatalog();
  await saveCatalog();
}
(function addPicturePickerStyles(){
  const s=document.createElement('style');
  s.textContent='.teacher-art-chip.selected{outline:3px solid #2e7d32;outline-offset:-1px;background:#e8f5e9}'
    +'.teacher-art-preview .teacher-art-chip:not(.selected){opacity:.55}'
    +'.teacher-art-preview .teacher-art-chip:not(.selected):hover{opacity:1}'
    +'.teacher-art-count{width:100%;font-size:12px;color:#555;margin:0 0 2px}';
  document.head.appendChild(s);
})();
