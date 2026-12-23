'use strict';
// Photos and files a boy sends with one homework (for example "send pictures of your workbook").
// The bytes live in Cloud Storage, written and read only through the homework service with the
// Admin SDK (no client Storage or database rules cover them), at
//   homeworkFiles/<classId>/<studentId>/<assignmentId>/<fileId>
// The homework record keeps only a short list: { id, name, type, size, createdAt }.
// Allowed: JPG, PNG, WebP photos and PDF files, up to 4 MB each, 12 per boy per homework.
// A file for a workbook page also keeps { itemId, pages } (checked by homework-items-core.cjs fileSlot). Those are
// counted per page instead (3 for each page), so a long workbook homework never runs into the 12.
// This file is copied unchanged into homework-staging/ (a test keeps them equal).

const FILE_MAX_BYTES = 4 * 1000 * 1000;
const FILES_MAX = 12, PAGE_FILES_MAX = 3;
const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

const storagePath = (classId, sid, aid, fileId) => 'homeworkFiles/' + classId + '/' + sid + '/' + aid + '/' + fileId;

// The file really is what it says it is (checked from its first bytes, not its name).
function looksLike(mime, data) {
  if (mime === 'image/jpeg') return data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mime === 'image/png') return data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (mime === 'image/webp') return data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP';
  if (mime === 'application/pdf') return data.subarray(0, 5).toString('ascii') === '%PDF-';
  return false;
}

function decodeFile(dataURL) {
  if (typeof dataURL !== 'string' || !dataURL) fail(400, 'Choose a photo or file first.');
  const match = dataURL.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) fail(400, 'Only photos (JPG, PNG) and PDF files can be sent.');
  const mime = match[1].toLowerCase();
  if (!FILE_TYPES.includes(mime)) fail(400, 'Only photos (JPG, PNG) and PDF files can be sent.');
  if (match[2].length > Math.ceil(FILE_MAX_BYTES / 3) * 4 + 4) fail(413, 'That file is too big. Each file can be up to 4 MB.');
  const data = Buffer.from(match[2], 'base64');
  if (!data.length) fail(400, 'That file is empty.');
  if (data.length > FILE_MAX_BYTES) fail(413, 'That file is too big. Each file can be up to 4 MB.');
  if (data.toString('base64') !== match[2] || !looksLike(mime, data)) fail(400, 'That file could not be read. Please choose it again.');
  return { data, mime };
}

// A short, safe display name that ends with the right extension.
function cleanName(name, mime, n) {
  const ext = EXT[mime];
  let base = String(name == null ? '' : name).replace(/[\x00-\x1f<>\\/:*?"|]/g, '').trim();
  base = base.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 60).trim();
  return (base || (mime === 'application/pdf' ? 'File ' : 'Photo ') + n) + '.' + ext;
}

const listOf = rec => (Array.isArray(rec && rec.files) ? rec.files.filter(f => f && ID.test(String(f.id))) : []);
// What either side sees: the list only, never the bytes.
const publicFiles = rec => listOf(rec).map(f => ({ id: f.id, name: f.name || '', type: f.type || '', size: Number(f.size) || 0, createdAt: f.createdAt || null,
  ...(f.itemId && Array.isArray(f.pages) ? { itemId: f.itemId, pages: f.pages } : {}) }));

// When the homework was last checked or finished, and whether he sent a photo or file after that.
const checkedAt = rec => Math.max(...['reviewedAt', 'completedAt', 'checkedAt'].map(k => Number(rec && rec[k]) || 0), Number(rec && rec.teacherDone && rec.teacherDone.at) || 0);
const newFilesSinceDone = rec => !!rec && rec.status === 'approved' && checkedAt(rec) > 0 && listOf(rec).some(f => Number(f.createdAt) > checkedAt(rec));

// A boy adds one file, also to a homework that is already finished: it stays finished, and his teacher sees that
// something new came (newFilesSinceDone). The record path is his own record for this homework.
// newRecord(): the empty record used when he has none yet.
// where.earlier(rec): ids of files from a hand-in the teacher sent back. They stay for the teacher to compare: they do
// not count toward this round's limit and cannot be removed.
const thisRound = (where, rec) => { const old = where.earlier ? where.earlier(rec) : new Set(); return listOf(rec).filter(f => !old.has(f.id)); };
// Why one more file cannot be added now ('' when it can).
function fullMessage(files, slot) {
  if (!slot) return files.filter(f => !f.itemId).length >= FILES_MAX ? 'You already sent ' + FILES_MAX + ' files for this homework. Remove one to send another.' : '';
  const full = slot.pages.find(p => files.filter(f => f.itemId === slot.itemId && Array.isArray(f.pages) && f.pages.includes(p)).length >= PAGE_FILES_MAX);
  return full === undefined ? '' : 'You already sent ' + PAGE_FILES_MAX + ' files for page ' + full + '. Remove one to send another.';
}
// where.slot: { itemId, pages } when the file is for a workbook page.
async function addFile(store, where, body, now, newId, newRecord) {
  if (!store.putFile) fail(503, 'Sending photos is not available yet.');
  const { data, mime } = decodeFile(body.dataURL);
  const before = thisRound(where, await store.get(where.path));
  const slot = where.slot || null, full = fullMessage(before, slot);
  if (full) fail(429, full);
  const id = 'f' + String(newId()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30);
  if (!ID.test(id)) fail(500, 'Could not send the file.');
  const file = { id, name: cleanName(body.name, mime, before.length + 1), type: mime, size: data.length, createdAt: now, ...(slot || {}) };
  const fp = storagePath(where.classId, where.sid, where.aid, id);
  await store.putFile(fp, data, mime);
  let problem = null;
  const tx = await store.tx(where.path, cur => {
    const rec = cur || newRecord();
    const files = listOf(rec);
    const fullNow = fullMessage(thisRound(where, rec), slot);
    if (fullNow) { problem = [429, fullNow]; return undefined; }
    const next = { ...rec, files: [...files, file], updatedAt: now };
    if (next.status === 'assigned') next.status = 'in_progress';
    return next;
  });
  if (problem || !tx || tx.committed === false) {
    if (store.deleteFile) await store.deleteFile(fp).catch(() => {});
    if (problem) fail(problem[0], problem[1]);
    fail(409, 'The file could not be saved. Please try again.');
  }
  return { ok: true, file: { id: file.id, name: file.name, type: file.type, size: file.size, createdAt: file.createdAt, ...(slot || {}) } };
}

// A boy removes one of his own files (not once the homework is finished).
async function removeFile(store, where, body, now) {
  const fileId = body.fileId;
  if (typeof fileId !== 'string' || !ID.test(fileId)) fail(404, 'That file is no longer there.');
  let problem = null, found = false;
  const tx = await store.tx(where.path, cur => {
    if (!cur) { problem = [404, 'That file is no longer there.']; return undefined; }
    if (cur.status === 'approved') { problem = [409, 'This homework is finished, so its files stay as they are.']; return undefined; }
    const files = listOf(cur);
    found = files.some(f => f.id === fileId);
    if (!found) { problem = [404, 'That file is no longer there.']; return undefined; }
    if (!thisRound(where, cur).some(f => f.id === fileId)) { problem = [409, 'Your teacher already checked this one, so it stays. You can send a new one.']; return undefined; }
    return { ...cur, files: files.filter(f => f.id !== fileId), updatedAt: now };
  });
  if (problem) fail(problem[0], problem[1]);
  if (!tx || tx.committed === false) fail(409, 'The file could not be removed. Please try again.');
  if (store.deleteFile) await store.deleteFile(storagePath(where.classId, where.sid, where.aid, fileId)).catch(() => {});
  return { ok: true };
}

// The boy himself or his teacher opens one file.
async function readFile(store, where, body) {
  const fileId = body.fileId;
  if (typeof fileId !== 'string' || !ID.test(fileId)) fail(404, 'That file is no longer there.');
  const meta = listOf(await store.get(where.path)).find(f => f.id === fileId);
  if (!meta || !store.getFile) fail(404, 'That file is no longer there.');
  const file = await store.getFile(storagePath(where.classId, where.sid, where.aid, fileId));
  if (!file) fail(404, 'That file is no longer there.');
  const type = FILE_TYPES.includes(file.contentType) ? file.contentType : meta.type;
  return { ok: true, name: meta.name, type, dataURL: 'data:' + type + ';base64,' + Buffer.from(file.data).toString('base64') };
}

// Used when a teacher deletes a homework permanently: the boy's stored files go too.
async function deleteAllFiles(store, rec, classId, sid, aid) {
  if (!store.deleteFile) return;
  for (const f of listOf(rec)) await store.deleteFile(storagePath(classId, sid, aid, f.id)).catch(() => {});
}

module.exports = { FILE_MAX_BYTES, FILES_MAX, PAGE_FILES_MAX, FILE_TYPES, storagePath, decodeFile, cleanName, publicFiles, newFilesSinceDone, addFile, removeFile, readFile, deleteAllFiles };
