/* Teacher Labs: open a tool's ZIP in the teacher's browser, so it can go through the same joiner as separate files (bundle.js).
 * Nothing is run, saved or sent here: the ZIP is read in memory and turned into the same list bundle.js already takes.
 * The server never sees the ZIP, only the finished page, exactly as before.
 *
 * What a ZIP may hold: one tool (one main page) and the file types the upload page already accepts. Everything else is refused as
 * a whole, never half opened:
 *   - names: no absolute paths, drive letters, "..", empty or hidden-direction parts; no two names that are the same apart from
 *     capitals; no name that is both a file and a folder
 *   - structure: the list at the end must finish exactly where the file does, each entry must agree with its own header, entries may not
 *     share or overlap bytes; no passwords, no links, no split or 64-bit archives
 *   - size: entries, packed bytes, and unpacked bytes are limited. The unpacked size is COUNTED while unpacking, never trusted.
 * Works in the browser (window.B3LabZip) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3LabZip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MB = 1024 * 1024;
  var LIMITS = { zipBytes: 7 * MB, entries: 300, fileBytes: 5 * MB, totalBytes: 7 * MB, nameLength: 200, depth: 10 };
  var TEXT = /\.(html?|m?js|css|json|txt)$/i;
  var TYPES = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf'
  };
  // Left behind by Windows and Mac, and instructions: not part of the tool, so skipped (after the same name and structure checks).
  var JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|\._[^/]*$|Thumbs\.db$|desktop\.ini$)/i;
  var DOCS = /\.md$/i;
  // Chrome unpacks a whole piece of input before anyone can stop it (up to about 1000 times its size), so feed small pieces.
  var SLICE = 4096;

  function bad(message) { var e = new Error(message); e.zip = true; return e; }
  function damaged() { return bad('This ZIP is damaged or was made in a way we do not accept. Make a new ZIP of your tool\'s folder and try again.'); }

  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function decodeName(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { throw bad('A file name in this ZIP cannot be read. Use English letters and digits in file names, and make the ZIP again.'); }
  }
  // Returns the clean name, or throws. Windows sometimes writes \ between folders: read as /, before every check.
  function checkName(raw, limits) {
    var name = raw.replace(/\\/g, '/');
    var show = name.replace(/[^\x20-\x7E\u05D0-\u05EA]/g, '?').slice(0, 80);
    if (!name || name.length > limits.nameLength) throw bad('A file name in this ZIP is empty or too long.');
    if (/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/.test(name)) throw bad('A file name in this ZIP has hidden characters: ' + show);
    if (name[0] === '/' || name.indexOf(':') >= 0) throw bad('This ZIP has a file with a full computer path: ' + show + '. Make the ZIP from your tool\'s folder.');
    var parts = name.replace(/\/$/, '').split('/');
    if (parts.some(function (p) { return p === '..' || p === '.' || p === ''; })) throw bad('This ZIP has a file that points outside its folder: ' + show);
    if (parts.length > limits.depth) throw bad('This ZIP has too many folders inside folders.');
    return name;
  }

  // Reads the ZIP's list of files and checks all of it before a single byte is unpacked.
  function list(bytes, limits) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var size = bytes.length, end = -1;
    // The end record must finish exactly at the end of the file (a short comment is allowed).
    for (var i = size - 22; i >= 0 && i >= size - 22 - 65535; i--) {
      if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === size) { end = i; break; }
    }
    if (end < 0) throw bad('This is not a ZIP file we can open.');
    var count = view.getUint16(end + 10, true), listSize = view.getUint32(end + 12, true), listStart = view.getUint32(end + 16, true);
    if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0 || view.getUint16(end + 8, true) !== count) throw damaged();
    if (count === 0xFFFF || listSize === 0xFFFFFFFF || listStart === 0xFFFFFFFF) throw damaged();
    if (count > limits.entries) throw bad('This ZIP has too many files (more than ' + limits.entries + ').');
    if (!count) throw bad('This ZIP is empty.');
    if (listStart + listSize !== end) throw damaged();

    var entries = [], names = Object.create(null), folders = Object.create(null), total = 0, at = listStart;
    for (var n = 0; n < count; n++) {
      if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw damaged();
      var flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true);
      var nameLen = view.getUint16(at + 28, true), extraLen = view.getUint16(at + 30, true), noteLen = view.getUint16(at + 32, true);
      var next = at + 46 + nameLen + extraLen + noteLen;
      if (next > end) throw damaged();
      var rawName = bytes.subarray(at + 46, at + 46 + nameLen);
      var e = {
        crc: view.getUint32(at + 16, true), packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true),
        method: method, header: view.getUint32(at + 42, true)
      };
      if (flags & 0x2041) throw bad('This ZIP is locked with a password. Make it again without one.');
      if (flags & 0x20 || view.getUint16(at + 34, true) !== 0) throw damaged();
      e.name = checkName(decodeName(rawName), limits);
      e.folder = e.name.slice(-1) === '/';
      var kind = (view.getUint32(at + 38, true) >>> 28);           // Unix file type; 10 = a link, 4 = folder, 8 = file
      if (kind !== 0 && kind !== 8 && kind !== 4) throw bad('This ZIP has a link or special file, not a real file: ' + e.name);
      if (method !== 0 && method !== 8) throw bad('This ZIP was packed in an unusual way. Make a normal ZIP and try again.');
      if (e.packed === 0xFFFFFFFF || e.size === 0xFFFFFFFF || e.header === 0xFFFFFFFF) throw damaged();
      if (e.folder && e.size) throw damaged();
      if (method === 0 && e.packed !== e.size) throw damaged();
      if (e.size > limits.fileBytes) throw bad('A file in this ZIP is too big: ' + e.name + '.');
      total += e.size;
      if (total > limits.totalBytes) throw bad('This ZIP is too big when opened. Use smaller pictures and sounds.');

      // The entry's own header must say the same thing (two different stories = one program would see another file).
      var h = e.header;
      if (h + 30 > listStart || view.getUint32(h, true) !== 0x04034b50) throw damaged();
      var hNameLen = view.getUint16(h + 26, true), later = view.getUint16(h + 6, true) & 8;
      e.start = h + 30 + hNameLen + view.getUint16(h + 28, true);
      e.stop = e.start + e.packed;
      if (e.stop > listStart || hNameLen !== nameLen || view.getUint16(h + 8, true) !== method || view.getUint16(h + 6, true) & 0x2061) throw damaged();
      for (var b = 0; b < nameLen; b++) if (bytes[h + 30 + b] !== rawName[b]) throw damaged();
      if (!later && (view.getUint32(h + 14, true) !== e.crc || view.getUint32(h + 18, true) !== e.packed || view.getUint32(h + 22, true) !== e.size)) throw damaged();

      // One name, one file: capitals and accents do not make a different name, and a file cannot also be a folder.
      var key = e.name.replace(/\/$/, '').normalize('NFC').toLowerCase();
      if (names[key]) throw bad('This ZIP has the same file name twice: ' + e.name);
      names[key] = e.folder ? 'folder' : 'file';
      var parts = key.split('/');
      for (var p = 1; p < parts.length; p++) folders[parts.slice(0, p).join('/')] = true;
      entries.push(e);
      at = next;
    }
    if (at !== end) throw damaged();
    Object.keys(names).forEach(function (k) { if (names[k] === 'file' && folders[k]) throw bad('This ZIP uses one name for a file and a folder: ' + k); });
    var order = entries.slice().sort(function (x, y) { return x.header - y.header; });
    for (var o = 1; o < order.length; o++) if (order[o].header < order[o - 1].stop) throw damaged();
    return entries;
  }

  async function inflate(packed, size) {
    var stream = new DecompressionStream('deflate-raw');
    var writer = stream.writable.getWriter(), reader = stream.readable.getReader();
    var out = new Uint8Array(size), got = 0, stopped = false;
    var feeding = (async function () {
      for (var i = 0; i < packed.length && !stopped; i += SLICE) await writer.write(packed.slice(i, i + SLICE));
      if (!stopped) await writer.close();
    })();
    feeding.catch(function () { /* the reader below reports it */ });
    try {
      for (;;) {
        var r = await reader.read();
        if (r.done) break;
        if (got + r.value.length > size) throw bad('This ZIP lies about its size, so it was not opened.');
        out.set(r.value, got); got += r.value.length;
      }
      await feeding;
    } catch (e) {
      stopped = true;
      reader.cancel().catch(function () {}); writer.abort().catch(function () {});
      throw e && e.zip ? e : damaged();
    }
    if (got !== size) throw damaged();
    return out;
  }

  function dataUrl(name, bytes) {
    var text = '';
    for (var i = 0; i < bytes.length; i += 8192) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return 'data:' + TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] + ';base64,' + btoa(text);
  }
  function isProgram(b) {
    var four = b.length >= 4 ? ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0 : 0;
    return (b[0] === 0x4D && b[1] === 0x5A) || [0x7F454C46, 0x504B0304, 0xCAFEBABE, 0xFEEDFACE, 0xFEEDFACF, 0xCEFAEDFE, 0xCFFAEDFE].indexOf(four) >= 0;
  }

  // The one main page: index.html at the top of the tool's folder, or the only page there is. Never a guess.
  function mainPage(names) {
    var pages = names.filter(function (n) { return /\.html?$/i.test(n); });
    if (!pages.length) throw bad('This ZIP has no .html page.');
    var top = names[0].split('/').slice(0, -1);
    names.forEach(function (n) { var p = n.split('/').slice(0, -1), i = 0; while (i < top.length && top[i] === p[i]) i++; top = top.slice(0, i); });
    var want = top.concat('index.html').join('/').toLowerCase();
    var index = pages.filter(function (n) { return n.toLowerCase() === want; });
    if (index.length === 1) return index[0];
    if (pages.length === 1) return pages[0];
    throw bad('This ZIP has more than one .html page. Name the main one index.html and keep it at the top of the folder.');
  }

  /* data: ArrayBuffer or Uint8Array -> { files: [{name, text} or {name, dataUrl}], main, skipped: [names] } or throws a plain message. */
  async function open(data, opts) {
    var limits = Object.assign({}, LIMITS, opts || {});
    var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.length > limits.zipBytes) throw bad('This ZIP is too big. Use smaller pictures and sounds.');
    if (typeof DecompressionStream !== 'function') throw bad('This browser is too old to open a ZIP. Choose the tool\'s files themselves instead.');
    var skipped = [];
    var keep = list(bytes, limits).filter(function (e) {
      if (e.folder) return false;
      if (JUNK.test(e.name)) return false;
      if (DOCS.test(e.name)) { skipped.push(e.name); return false; }
      if (!TEXT.test(e.name) && !Object.prototype.hasOwnProperty.call(TYPES, (e.name.split('/').pop().split('.').slice(1).pop() || '').toLowerCase())) {
        throw bad('This ZIP has a file a tool cannot use: ' + e.name + '. Take it out and make the ZIP again.');
      }
      return true;
    });
    if (!keep.length) throw bad('This ZIP has no tool files in it.');
    var main = mainPage(keep.map(function (e) { return e.name; }));
    var files = [];
    for (var i = 0; i < keep.length; i++) {
      var e = keep[i], packed = bytes.subarray(e.start, e.stop);
      var raw = e.method === 0 ? packed : await inflate(packed, e.size);
      if (crc32(raw) !== e.crc) throw damaged();
      if (TEXT.test(e.name)) files.push({ name: e.name, text: new TextDecoder('utf-8').decode(raw) });
      else {
        if (isProgram(raw)) throw bad('This ZIP has a program or another ZIP that is named like a picture or sound: ' + e.name);
        files.push({ name: e.name, dataUrl: dataUrl(e.name, raw) });
      }
    }
    return { files: files, main: main, skipped: skipped };
  }

  function isZipName(name) { return /\.zip$/i.test(String(name || '')); }
  return { open: open, isZipName: isZipName, LIMITS: LIMITS };
});
