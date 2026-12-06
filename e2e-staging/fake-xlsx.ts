import zlib from 'node:zlib';

// Builds a tiny .xlsx in memory from made-up rows, so browser tests never need (or touch) a real Nigri export.
function crc32(buf: Buffer) { let c: number, crc = ~0; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function zip(files: Record<string, string>) {
  const parts: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8'), data = zlib.deflateRawSync(raw), nameB = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nameB.length, 26);
    parts.push(lh, nameB, data);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, nameB); offset += 30 + nameB.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export function fakeXlsx(rows: (string | number)[][]): Buffer {
  const strings: string[] = [], idx = new Map<string, number>();
  const sidx = (s: string) => { if (!idx.has(s)) { idx.set(s, strings.length); strings.push(s); } return idx.get(s)!; };
  const col = (i: number) => String.fromCharCode(65 + i);
  const sheet = '<?xml version="1.0"?><worksheet><sheetData>' + rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => v === '' ? '' :
    '<c r="' + col(ci) + (ri + 1) + '" t="s"><v>' + sidx(String(v)) + '</v></c>').join('') + '</row>').join('') + '</sheetData></worksheet>';
  const sst = '<?xml version="1.0"?><sst>' + strings.map(s => '<si><t xml:space="preserve">' + esc(s) + '</t></si>').join('') + '</sst>';
  return zip({ '[Content_Types].xml': '<x/>', 'xl/workbook.xml': '<workbook/>', 'xl/sharedStrings.xml': sst, 'xl/worksheets/sheet1.xml': sheet });
}
