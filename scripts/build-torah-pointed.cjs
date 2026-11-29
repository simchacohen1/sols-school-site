'use strict';
// Builds weekly-quiz/torah-pointed.json: the Chumash with nekudos, one string per pasuk, from Sefaria
// ("Miqra according to the Masorah", public domain). Trop is removed; nekudos, dagesh and shin/sin dots stay.
// The Weekly Quiz teacher page uses it to give unpointed Hebrew in a quiz its nekudos for read-aloud.
//   node scripts/build-torah-pointed.cjs
const fs = require('node:fs');
const path = require('node:path');

const BOOKS = [['Genesis', 50], ['Exodus', 40], ['Leviticus', 27], ['Numbers', 36], ['Deuteronomy', 34]];
const strip = s => String(s || '')
  .replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ')
  .replace(/[֑-ֽ֯׀׃-ׅ]/g, '')   // trop, meteg, paseq, sof pasuk
  .replace(/\s+/g, ' ').trim();

async function chapter(book, n) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(`https://www.sefaria.org/api/texts/${book}.${n}?context=0&commentary=0&pad=0&wrapLinks=0&stripItags=1&lang=he`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const verses = (Array.isArray(data.he) ? data.he : []).flat().map(strip);
      if (!verses.length) throw new Error('no text');
      return verses;
    } catch (e) { if (attempt === 5) throw new Error(`${book} ${n}: ${e.message}`); await new Promise(r => setTimeout(r, 4000 * (attempt + 1))); }
  }
}

(async () => {
  const out = { source: 'Sefaria — Miqra according to the Masorah (public domain); trop removed', books: {} };
  for (const [book, count] of BOOKS) {
    out.books[book] = [];
    for (let n = 1; n <= count; n++) { out.books[book].push(await chapter(book, n)); await new Promise(r => setTimeout(r, 450)); }
    console.log(book, out.books[book].reduce((a, c) => a + c.length, 0), 'pesukim');
  }
  const file = path.join(__dirname, '..', 'weekly-quiz', 'torah-pointed.json');
  fs.writeFileSync(file, JSON.stringify(out));
  console.log('wrote', file, (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
})().catch(e => { console.error(e); process.exit(1); });
