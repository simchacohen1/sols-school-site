/* Emoji picture rules the student Art Lab uses to suggest pictures from a word's meaning.
   Shared by the student page (review-categories.js) and the teacher Block list (teacher.js),
   so the teacher list can show every picture a student can see. */
(function(){
  const GENERIC_ART = new Set(['✨','⭐','🖍️']);
  const ART_RULES = [
    // Places / objects
    [/entrance|opening|door|gate/,['🚪','🏠','🚧','↔️'],{src:'assets/illustrations/entrance.svg',label:'A doorway entrance'}],
    [/\btent\b|ohel/,['⛺','🏕️','🏠','🌵'],{src:'assets/illustrations/tent.svg',label:'A tent'}],
    [/grove|tree|wood|forest/,['🌳','🌲','🌿','🪵'],{src:'assets/illustrations/grove.svg',label:'A grove of trees'}],
    [/\bland\b|\bearth\b|ground|soil/,['🌍','🏞️','🌱','🗺️']],
    [/\bhouse\b|\bhome\b/,['🏠','🏡','🚪','🛏️']],
    [/\bcity\b|town/,['🏙️','🏘️','🛣️','🏢']],
    [/\bfield\b/,['🌾','🌱','🚜','🏞️']],
    [/\bmountain\b|\bhill\b/,['⛰️','🏔️','🥾','🌄']],
    [/\briver\b|stream/,['🌊','🏞️','💧','🚣']],
    [/\bwell\b|\bspring\b/,['🪣','💧','🌊','🏞️']],
    [/\broad\b|\bway\b|\bpath\b/,['🛣️','➡️','👣','🗺️']],
    [/\bplace\b|\bthere\b|\bhere\b/,['📍','🗺️','➡️','🏠']],

    // Seeing / speaking / thinking
    [/\bsee\b|\bsaw\b|\bseen\b|\blook\b|\bappear\b|\bappeared\b/,['👀','👁️','🔎','✨'],{src:'assets/illustrations/seeing-binoculars.svg',label:'Looking'}],
    [/behold|look!|notice/,['👀','❗','🔎','✨']],
    [/\beye\b|\beyes\b/,['👁️','👀','🙂','🔎'],{src:'assets/illustrations/eye.svg',label:'An eye'}],
    [/\bhear\b|\bheard\b|\blisten\b/,['👂','🔊','🎧','🎶']],
    [/\bcall\b|\bcalled\b|\bsay\b|\bsaid\b|\bspeak\b|\bspoke\b|tell|told/,['🗣️','💬','📣','👄']],
    [/ask|asked|question/,['❓','🗣️','💬','🙋']],
    [/answer|answered|reply/,['💬','✅','🗣️','↩️']],
    [/know|knew|understand|think|thought|remember/,['🧠','💡','📖','🤔']],
    [/find|found|search|seek|sought/,['🔎','🎯','👀','✅']],

    // Movement / actions
    [/\bsit\b|\bsat\b|sitting/,['🪑','🧎','🛋️','🏕️'],{src:'assets/illustrations/sitting.svg',label:'A person sitting'}],
    [/\bstand\b|\bstood\b|standing|firm/,['🧍','📍','⬆️','🚶']],
    [/\brun\b|\bran\b|running|hurr(y|ied)|quick/,['🏃','💨','👟','⚡']],
    [/\bwalk\b|\bgo\b|\bwent\b|\btravel\b|\bjourney\b/,['🚶','👣','➡️','🛣️']],
    [/\bcome\b|\bcame\b|\barrive\b/,['➡️','🚶','👋','🏠']],
    [/\blift\b|\blifted\b|\bcarry\b|\bcarried\b|\braise\b/,['⬆️','🙌','📦','💪'],{src:'assets/illustrations/carrying.svg',label:'Carrying'}],
    [/\btake\b|\btook\b|\btaken\b|\bgrab\b/,['✋','🤲','📦','⬅️']],
    [/\bgive\b|\bgave\b|\bgiven\b/,['🎁','🤲','➡️','💝']],
    [/\bbring\b|\bbrought\b/,['📦','➡️','🤲','🚶']],
    [/return|returned|back again/,['↩️','🔙','🏠','🔄']],
    [/cross|passed|pass over|across/,['➡️','🌉','🚶','🛣️']],
    [/greet|meet|toward|towards/,['🤝','👋','👥','➡️']],
    [/\bbow\b|bowed|prostrate/,['🙇','🙏','🧎','⬇️']],
    [/serve|served|work|worked|labor/,['🛠️','🤲','💼','⚙️']],
    [/\bmake\b|\bmade\b|\bdo\b|\bdid\b|prepare|prepared/,['🛠️','✅','🧱','🔧']],
    [/open|opened/,['🚪','🔓','📖','↔️']],
    [/close|closed|shut/,['🚪','🔒','📕','⛔']],
    [/send|sent/,['📨','➡️','✉️','🕊️']],
    [/leave|left|depart/,['🚶','➡️','👋','🛣️']],
    [/stay|remain|remained/,['📍','🛑','🏠','🧍']],

    // Food / household
    [/\bbread\b|\bloaf\b/,['🍞','🥖','🥯','🌾']],
    [/\bwater\b/,['💧','🚰','🌊','🫗']],
    [/\bflour\b/,['🌾','🥣','🍞','🫙']],
    [/knead|kneaded/,['🤲','🍞','🥣','👨‍🍳']],
    [/\bcake\b|\bcakes\b/,['🍰','🧁','🥮','🎂']],
    [/\bbutter\b/,['🧈','🥛','🍞','🐄']],
    [/\bmilk\b/,['🥛','🐄','🍼','🤍']],
    [/\beat\b|\bate\b|\beaten\b|food|meal/,['🍽️','🥘','😋','🍴']],
    [/\bdrink\b|\bdrank\b/,['🥤','💧','🫗','🥛']],
    [/\bwash\b|washed|washing/,['🧼','💦','🫧','🚿']],

    // People / family
    [/\bman\b|\bmen\b|\bperson\b|\bpeople\b/,['👨','🧍','👥','🙂']],
    [/\bwoman\b|\bwomen\b/,['👩','👩‍🦱','👥','🙂']],
    [/\bson\b|\bboy\b|\byouth\b|\blad\b/,['👦','🧒','👨‍👦','🏃']],
    [/\bdaughter\b|\bgirl\b/,['👧','🧒','👨‍👧','🏠']],
    [/\bchild\b|\bchildren\b/,['🧒','👦','👧','🏠']],
    [/\bmother\b/,['👩','👩‍👦','🏠','❤️']],
    [/\bfather\b/,['👨','👨‍👦','🏠','❤️']],
    [/\bbrother\b/,['👦','👬','🏠','🤝']],
    [/\bsister\b/,['👧','👭','🏠','🤝']],
    [/\bwife\b/,['👩','💍','🏠','❤️']],
    [/\bhusband\b/,['👨','💍','🏠','❤️']],
    [/\bmaster\b|\blord\b|\bking\b/,['👑','🏛️','⭐','🫅']],

    // Body
    [/\bface\b/,['🙂','👤','👀','😊']],
    [/\bhand\b|\bhands\b/,['✋','🤲','🖐️','👋']],
    [/\bhead\b/,['👤','🧠','🙂','🧢']],
    [/\bmouth\b/,['👄','🗣️','💬','😮']],
    [/\bheart\b|\bhearts\b/,['❤️','💗','🫶','💓']],
    [/\bfoot\b|\bfeet\b|\bleg\b|\blegs\b/,['🦶','👣','🧦','👟']],
    [/\bear\b|\bears\b/,['👂','🎧','🔊','🙂']],

    // Animals / nature
    [/cattle|cow|ox|bull/,['🐄','🐂','🐮','🌾']],
    [/\banimal\b|\bbeast\b/,['🐄','🐑','🐐','🐎']],
    [/\bsheep\b|\blamb\b/,['🐑','🌾','🐏','🧶']],
    [/\bdonkey\b/,['🫏','🐴','🛤️','📦']],
    [/\bhorse\b/,['🐎','🏇','🌾','🛣️']],
    [/\bbird\b/,['🐦','🪶','🪺','🌳']],
    [/\bseed\b|plant/,['🌱','🌾','🫘','🌻']],
    [/\bfire\b|burn/,['🔥','🪵','☀️','🚒']],
    [/\bheat\b|\bhot\b|warm/,['☀️','🔥','🌡️','🥵'],{src:'assets/illustrations/heat.svg',label:'Heat'}],
    [/\bcold\b/,['🥶','❄️','🧊','🌨️']],

    // Time / quantity / qualities
    [/\bday\b|daytime/,['☀️','🌤️','📅','🌅'],{src:'assets/illustrations/day.svg',label:'Daytime'}],
    [/\bnight\b/,['🌙','⭐','🌌','🛏️']],
    [/\bmorning\b/,['🌅','☀️','⏰','🌄']],
    [/\bevening\b/,['🌇','🌙','🌆','🕯️']],
    [/\btime\b/,['⏰','⌛','🕰️','📅']],
    [/\bfirst\b|beginning|start/,['1️⃣','▶️','🌅','🏁']],
    [/\blast\b|end|ending/,['🔚','🏁','⏹️','📅']],
    [/\bthree\b|\b3\b/,['3️⃣','🔺','👨‍👨‍👦','3'],{src:'assets/illustrations/three-people.svg',label:'Three people'}],
    [/\btwo\b|\b2\b/,['2️⃣','👥','✌️','⚖️']],
    [/\bone\b|\b1\b/,['1️⃣','☝️','👤','🎯']],
    [/\bfour\b|\b4\b/,['4️⃣','🟦','🧩','👥']],
    [/\bfive\b|\b5\b/,['5️⃣','🖐️','⭐','👥']],
    [/\bmany\b|much|numerous/,['👥','🔢','📚','🌾']],
    [/\ball\b|every|whole/,['🌐','👥','✅','💯']],
    [/\blittle\b|\bfew\b|small amount|morsel/,['🤏','1️⃣','🔹','🐜']],
    [/\bbig\b|\bgreat\b|\blarge\b/,['🐘','⬆️','🔷','💪']],
    [/\bsmall\b|\blittle\b/,['🐜','🤏','🔹','🐭']],
    [/\bold\b|elder|elderly|aged/,['🦯','⌛','🕰️','📜']],
    [/\bnew\b/,['🆕','🌱','🎁','✨']],
    [/soft|tender/,['🧸','☁️','🪶','🤲']],
    [/\bgood\b|fine|excellent/,['👍','⭐','😊','✅']],
    [/\bbad\b|evil/,['👎','⚠️','❌','🌩️']],
    [/\blight\b|bright/,['💡','☀️','🔦','✨']],
    [/\bdark\b|darkness/,['🌑','🌙','🌌','🕶️']],
    [/\blive\b|\blived\b|\blife\b/,['❤️','🌱','🙂','🌿']],
    [/\bdie\b|\bdied\b|death/,['🪦','🥀','⌛','🕯️']],

    // Money / possession
    [/\bbuy\b|\bbought\b/,['🛒','💰','🧾','🛍️']],
    [/\bsell\b|\bsold\b/,['💵','🏷️','🤝','🛍️']],
    [/\bmoney\b|silver|gold/,['💰','💵','🪙','🏦']],
    [/own|belong|possess/,['🔑','🏠','✋','📦']],

    // Pronouns / grammar words — symbolic, but directly tied to the meaning
    [/\bhe\b|\bhim\b|\bhis\b/,['👦','👨','👉','👤']],
    [/\bshe\b|\bher\b|\bhers\b/,['👧','👩','👉','👤']],
    [/\bthey\b|\bthem\b|\btheir\b/,['👥','👨‍👩‍👧‍👦','👉','🤝']],
    [/\byou\b|\byour\b|\byours\b/,['👉','🙂','👤','🫵']],
    [/\bi\b|\bme\b|\bmy\b|\bmine\b/,['🙋','👤','🫵','❤️']],
    [/\bwe\b|\bus\b|\bour\b/,['👥','🤝','🙌','🏠']],
    [/\bwho\b/,['❓','👤','🕵️','🙋']],
    [/\bwhat\b/,['❓','📦','🤔','🔎']],
    [/\bwhere\b/,['📍','🗺️','❓','🏠']],
    [/\bwhen\b/,['⏰','📅','❓','⌛']],
    [/\bthis\b/,['👉','📍','1️⃣','🫵']],
    [/\bthat\b/,['👉','➡️','📍','👀']],
    [/\bthese\b|\bthose\b/,['👥','👉','📍','➡️']],
    [/\bto\b|\btoward\b|\btowards\b/,['➡️','👉','🛣️','🏠']],
    [/\bfrom\b|\bout of\b/,['⬅️','📤','🚪','🏠']],
    [/\bin\b|\binside\b|\binto\b/,['📥','🏠','📦','⬇️']],
    [/\bon\b|\bupon\b|\bover\b|\babove\b/,['⬆️','📍','🔝','🧱']],
    [/\bunder\b|\bbelow\b/,['⬇️','👇','🪜','📉']],
    [/\bbetween\b/,['↔️','👥','⚖️','📍']],
    [/\bwith\b|\btogether\b/,['🤝','👥','➕','🫶']],
    [/\bwithout\b/,['🚫','➖','🙅','❌']],
    [/\bbefore\b|\bfront\b/,['⏩','👀','➡️','1️⃣']],
    [/\bafter\b|\bbehind\b/,['⬅️','👣','🚶','🔙']],
    [/\bnear\b|\bclose\b/,['📍','🤝','🏠','👥']],
    [/\bfar\b/,['↔️','🗺️','🔭','🛣️']],
    [/\bup\b|\babove\b/,['⬆️','🪜','☝️','🚀']],
    [/\bdown\b|\bbelow\b/,['⬇️','👇','🪜','📉']],
    [/\bright\b/,['➡️','👉','✅','🖐️']],
    [/\bleft\b/,['⬅️','👈','🖐️','↩️']],
    [/\bagain\b|also|more/,['🔁','➕','🔄','2️⃣']],
    [/\bnot\b|\bno\b/,['🚫','❌','🙅','⛔']],
    [/\byes\b/,['✅','👍','✔️','🙂']],
    [/because|therefore|so that/,['🔗','➡️','💭','📖']],
    [/if|perhaps|maybe/,['❓','🤔','🔀','💭']],
    [/then|now/,['⏰','➡️','📅','▶️']],
    [/very|greatly/,['⬆️','💯','⭐','❗']],

    // Torah-story words often appearing in Vayeira
    [/grace|favor|favour|kindness/,['❤️','🤲','😊','✨']],
    [/angel|messenger/,['🕊️','📨','✨','👤']],
    [/promise|swear|oath/,['🤝','✅','📜','✋']],
    [/laugh|laughed|laughter/,['😂','😊','😄','🤣']],
    [/fear|afraid/,['😨','⚠️','🙈','💓']],
    [/pray|prayed|prayer/,['🙏','📖','🕯️','🤲']],
    [/destroy|destroyed/,['💥','🔥','🏚️','❌']],
    [/save|saved|rescue/,['🛟','✅','🤲','🏠']]
  ];

  function genericArt(art) {
    return !Array.isArray(art) || !art.length || art.every(x => GENERIC_ART.has(x));
  }

  function smartArt(item) {
    const text = `${item?.english || ''} ${item?.front || ''}`.toLowerCase();
    const out = [];
    const add = v => { if (v && !out.includes(v)) out.push(v); };
    ART_RULES.forEach(([re, choices]) => {
      if (re.test(text)) choices.forEach(add);
    });
    // Last-resort phrase classifiers. These are still tied to the actual meaning,
    // and are intentionally conservative: no random brain/lightbulb/search icons.
    if (!out.length) {
      if (/^and\s+/.test(text)) {
        const stripped = text.replace(/^and\s+/, '');
        if (/\bhe\b|\bhim\b|\bhis\b/.test(stripped)) ['👦','👨','👤'].forEach(add);
        else if (/\bshe\b|\bher\b/.test(stripped)) ['👧','👩','👤'].forEach(add);
        else if (/\bthey\b|\bthem\b/.test(stripped)) ['👥','👨‍👩‍👧‍👦'].forEach(add);
      }
    }
    return out.slice(0, 4);
  }
  window.FTT_STUDENT_ART={ART_RULES,genericArt,smartArt};
})();
