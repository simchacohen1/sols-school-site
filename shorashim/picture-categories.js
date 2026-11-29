/* Picture categories for the Shorashim teacher "Pictures used for words" panel.
   Every picture goes into exactly one group. The teacher can move a picture to another group
   (settings.pictureGroups, a list of {v,g}); the move wins over the automatic group.
   Shared by the teacher page and the tests. */
(function(root){
'use strict';
const GROUPS=['People','Animals','Food','Nature','Body','Home and objects','Actions','Places','Time','Feelings','Holy things','Numbers and signs','Uploaded or drawn','Other'];
const WORDS={
 'People':'👨 👩 👩‍🦱 👦 🧒 👨‍👦 👧 👨‍👧 👩‍👦 👬 👭 👨‍👨‍👦 👨‍👩‍👧‍👦 👴 🧔 👫 🧑‍🤝‍🧑 👵 👶 🤰 🤱 👥 👤 👑 🫅 🕵️ 🦸 💇 👨‍🍳 🧕 👰 👸 💑',
 'Animals':'🐄 🐂 🐮 🐑 🐐 🐎 🐏 🫏 🐴 🏇 🐦 🪶 🪺 🐘 🐭 🐜 🐪 🦌 🐸 🦗 🦁 🐥 🐟 🐺 🐕 🐍 🦅 🕊️ 🐝 🐛 🐢 🐇',
 'Food':'🍞 🥖 🥯 🥣 🍰 🧁 🥮 🎂 🧈 🥛 🍼 🍽️ 🥘 🍴 🥤 🫗 🚰 🫙 🍎 🍇 🫒 🍷 🧂 🫘 🥚 🍯 🍲 🍖',
 'Nature':'🌳 🌲 🌿 🪵 🌍 🏞️ 🌱 🌾 ⛰️ 🏔️ 🌄 🌊 💧 🌻 🔥 ☀️ ❄️ 🧊 🌨️ 🌤️ ☁️ 🌩️ 🌧️ 🌬️ 🌑 🌙 ⭐ 🌟 🌠 🌌 🌵 🏜️ 🪨 🥀 💦 🫧 💨 ⚡ 🌈 🌺 🌷 🍃 🍂 🍁 ♨️',
 'Body':'👁️ 👀 👂 👃 👄 🦶 ✋ 🖐️ 🤲 💪 🧠 🫀 🦴 🩸 🦷 🤏 ✌️ ☝️ 👉 👈 👇 🫵 👣 🙌 👋 🫱 🫲',
 'Home and objects':'🛏️ 🪑 🛋️ 🪣 🧱 🛠️ 🔧 🔨 ⚙️ 📦 💼 🎁 📕 📖 📚 ✉️ 📨 🧼 🚿 🔦 💡 🔑 🔒 🔓 🛒 🛍️ 🧾 🏷️ 💰 💵 🪙 🧶 🧸 🧥 👕 👔 🧢 🧦 🥾 👟 🎒 🧺 🏺 🪜 🧩 🧵 🛟 🎧 🔊 🎺 🕶️ 🦯 🏹 ⚔️ 🛡️ 🎣 📏 🔭 🔎 🔗 🩹 💊 💍 🏅 🎶 📣 📤 📥 📉 🌡️ 🔔 ⚖️',
 'Actions':'🚶 🏃 🧍 🧎 🙇 🙋 🙅 🤝 🗣️ 💬 🚣 ↩️ 🔙 🔄 🔁 🔀 🎯 💥 ⏩ 🛑',
 'Places':'🚪 🏠 🏡 🏙️ 🏘️ 🏢 🏛️ ⛺ 🏕️ 🏚️ 🛣️ 🛤️ 🌉 🗺️ 📍 🧭 🏦 ⛵ 🚢 🚀 🚜 🚧 🪦 🏰 ⛲ 🌐',
 'Time':'⏰ ⌛ 🕰️ 📅 🗓️ 🕐 🌅 🌇 🌆 🌃 🏁',
 'Feelings':'🙂 😊 😮 😋 😂 😄 🤣 😨 🙈 😠 😰 😓 😟 😢 😭 🤫 🤩 😴 🤒 🥵 🥶 ❤️ 💗 💓 💖 💝 🫶 🤍 👍 👎 🤔 💭 😀 😁 😆 😍 😎 🙁 😡',
 'Holy things':'🕎 ✡️ 🙏 📜 🕯️ 👼 😇',
 'Numbers and signs':'1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 3 🔢 ➕ ➖ ❌ ✅ ✔️ 🚫 ⛔ ⚠️ ❗ ❓ ➡️ ⬅️ ⬆️ ⬇️ ↔️ ▶️ ⏹️ 🔚 🔝 🔺 🔹 🔷 🟦 🔴 ⚪ 💯 ✨ 🖍️'
};
const norm=s=>String(s==null?'':s).replace(/️/g,'').trim();
const MAP=new Map();
for(const g of Object.keys(WORDS))for(const e of WORDS[g].split(/\s+/)){const k=norm(e);if(k&&!MAP.has(k))MAP.set(k,g);}
const FILE_GROUP={'seeing-binoculars':'Actions','grove':'Nature','sitting':'Actions','entrance':'Places','tent':'Places','heat':'Nature','day':'Time','carrying':'Actions','eye':'Body','three-people':'People'};
const SVG_GROUP={cane:'Home and objects',door:'Places',eye:'Body',tree:'Nature',water:'Nature',sun:'Nature',book:'Holy things',arrow:'Numbers and signs',clock:'Time',home:'Places',speech:'Actions','default':'Numbers and signs'};
function range(v){
  const has=re=>re.test(v);
  if(has(/[\u{1F600}-\u{1F64F}\u{1F910}-\u{1F92F}\u{1F970}-\u{1F97A}]/u))return 'Feelings';
  if(has(/[\u{1F466}-\u{1F478}\u{1F481}-\u{1F487}\u{1F9D1}-\u{1F9DD}\u{1F9B8}\u{1F9B9}]/u))return 'People';
  if(has(/[\u{1F400}-\u{1F43F}\u{1F980}-\u{1F9AE}\u{1F54A}\u{1F577}\u{1F578}\u{1FAB0}-\u{1FABF}]/u))return 'Animals';
  if(has(/[\u{1F345}-\u{1F37F}\u{1F32D}-\u{1F32F}\u{1F950}-\u{1F96F}\u{1F9C0}-\u{1F9CB}\u{1FAD0}-\u{1FADF}☕]/u))return 'Food';
  if(has(/[\u{1F440}-\u{1F465}\u{1F4AA}\u{1FAC0}-\u{1FAC5}✊-✍☝]/u))return 'Body';
  if(has(/[\u{1F3D4}-\u{1F3F0}\u{1F5FA}-\u{1F5FF}\u{1F680}-\u{1F6C5}⛪⛲⛺\u{1F3A0}-\u{1F3A2}\u{1F3E0}-\u{1F3F0}]/u))return 'Places';
  if(has(/[\u{1F550}-\u{1F567}⏰-⏳⌚⌛]/u))return 'Time';
  if(has(/[\u{1F300}-\u{1F344}\u{1F490}☀-☄☔☘❄⚡⛄⛅\u{1F33A}-\u{1F33F}\u{1F319}-\u{1F31F}]/u))return 'Nature';
  if(has(/[\u{1F493}-\u{1F49F}❤]/u))return 'Feelings';
  if(has(/[←-⇿■-◿⤀-⯿\u{1F500}-\u{1F53D}\u{1F7E0}-\u{1F7EB}\u{1F170}-\u{1F251}⃣➕-➗✅❌❎❓-❕‼⁉]/u))return 'Numbers and signs';
  if(has(/[\u{1F3A3}-\u{1F3FF}\u{1F4A0}-\u{1F4FF}\u{1F500}-\u{1F5FF}\u{1F6D0}-\u{1F6FF}\u{1F9E0}-\u{1F9FF}\u{1FA70}-\u{1FAFF}⚒-⚟✀-➿⌀-⏿]/u))return 'Home and objects';
  return 'Other';
}
function autoGroup(value){
  const v=String(value==null?'':value).trim();
  if(!v)return 'Other';
  let m=/^builtin:file:.*\/([^/]+)\.svg$/.exec(v);
  if(m)return FILE_GROUP[m[1]]||'Home and objects';
  m=/^builtin:svg:(.+)$/.exec(v);
  if(m)return SVG_GROUP[m[1]]||'Home and objects';
  if(/^(data:|https?:|builtin:)/.test(v))return 'Uploaded or drawn';
  return MAP.get(norm(v))||range(v);
}
/* overrides: list of {v,g} (or the Firebase object form of it). The teacher's move wins. */
function overrideMap(list){
  const arr=Array.isArray(list)?list:list&&typeof list==='object'?Object.values(list):[];
  const m=new Map();
  for(const o of arr)if(o&&o.v&&GROUPS.includes(o.g))m.set(String(o.v),o.g);
  return m;
}
function groupOf(value,overrides){
  const o=overrides instanceof Map?overrides:overrideMap(overrides);
  return o.get(String(value))||autoGroup(value);
}
function groupAll(values,overrides){
  const o=overrideMap(overrides),out=new Map(GROUPS.map(g=>[g,[]]));
  for(const v of values)out.get(groupOf(v,o)).push(v);
  return out;
}
const api={GROUPS,autoGroup,groupOf,groupAll,overrideMap};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.FTT_PICTURE_GROUPS=api;
})(typeof window!=='undefined'?window:globalThis);
