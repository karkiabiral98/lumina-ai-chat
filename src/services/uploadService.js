// P6 upload handling — magic-byte sniffing, size/type limits, text/PDF
// extraction. Zero new packages: PDFs are decoded best-effort with node:zlib
// (FlateDecode streams) and regex operators. Scanned or heavily compressed
// PDFs may yield little or no text — callers surface a clear message instead
// of silently sending an empty prompt.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const config = require('../config');

const TEXT_TYPES = new Set([
  'text/plain', 'text/markdown', 'text/csv', 'text/html', 'text/css',
  'application/json', 'text/javascript', 'application/javascript', 'application/xml',
  'text/xml', 'application/yaml', 'application/x-yaml',
]);
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

const MAGIC = [
  { mime: 'image/png', bytes: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] },
  { mime: 'image/jpeg', bytes: [0xFF, 0xD8, 0xFF] },
  { mime: 'image/gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { mime: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
];
class UploadError extends Error {
  constructor(message, code = 'UPLOAD_REJECTED') { super(message); this.code = code; }
}

function sniffMagic(buf) {
  for (const { mime, bytes } of MAGIC) {
    if (buf.length >= bytes.length && bytes.every((b, i) => buf[i] === b)) return mime;
  }
  if (buf.length >= 12 &&
      buf.slice(0, 4).toString('ascii') === 'RIFF' &&
      buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function decodeBase64Strict(b64) {
  if (typeof b64 !== 'string' || !b64) throw new UploadError('Missing file data.');
  const clean = b64.replace(/^data:[^;]{0,80};base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new UploadError('File data is not valid base64.');
  if (clean.length % 4 !== 0) throw new UploadError('File data is not valid base64.');
  return Buffer.from(clean, 'base64');
}

function extFor(mime) {
  switch (mime) {
    case 'image/png': return '.png';
    case 'image/jpeg': return '.jpg';
    case 'image/gif': return '.gif';
    case 'image/webp': return '.webp';
    case 'application/pdf': return '.pdf';
    default: {
      if (mime.startsWith('text/') || mime === 'application/json' || mime.startsWith('application/xml') || mime.includes('yaml')) return '.txt';
      return '';
    }
  }
}

function safeOriginalName(name) {
  const base = path.basename(String(name || 'file')).replace(/[^\w.\- ]+/g, '_').trim().slice(0, 80);
  return base || 'file';
}

// Validate declared+sniffed type and size. Returns { buf, kind, mime }.
function validateUpload({ name, mimeType, data }) {
  const buf = decodeBase64Strict(data);
  if (buf.length === 0) throw new UploadError('The file is empty.');
  if (buf.length > config.uploadMaxBytes) {
    throw new UploadError(`File exceeds the ${Math.round(config.uploadMaxBytes / 1048576)} MB limit.`);
  }
  const declared = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const sniffed = sniffMagic(buf);

  let kind = null;
  let mime = null;
  if (sniffed === 'application/pdf') {
    if (declared && declared !== 'application/pdf' && declared !== 'application/octet-stream') {
      throw new UploadError('File looks like a PDF but the declared type does not match.');
    }
    kind = 'pdf'; mime = 'application/pdf';
  } else if (sniffed && IMAGE_TYPES.has(sniffed)) {
    if (declared && declared !== sniffed && declared !== 'application/octet-stream') {
      throw new UploadError('Image data does not match the declared type.');
    }
    kind = 'image'; mime = sniffed;
  } else if (!sniffed && TEXT_TYPES.has(declared)) {
    // Text-like payloads have no reliable magic bytes — validate as UTF-8 text.
    const sample = buf.slice(0, 8192);
    let printable = 0;
    for (const b of sample) {
      if (b === 0x09 || b === 0x0A || b === 0x0D || (b >= 0x20 && b < 0x7F) || b >= 0xC2) printable++;
    }
    if (printable / sample.length < 0.9) {
      throw new UploadError('The file claims to be text but looks binary.');
    }
    kind = 'text'; mime = declared;
  } else if (!sniffed && IMAGE_TYPES.has(declared)) {
    throw new UploadError('The file claims to be an image but its contents do not match.');
  } else if (sniffed) {
    kind = null; // known binary magic we don't support
    throw new UploadError('This file type is not supported. Upload text, PDF, or PNG/JPEG/GIF/WebP images.');
  } else {
    throw new UploadError('Unsupported file type. Upload text, PDF, or PNG/JPEG/GIF/WebP images.');
  }

  return { buf, kind, mime, name: safeOriginalName(name) };
}

// Persist to UPLOAD_DIR with a random stored name. Returns stored_name.
function storeFile(buf, mime) {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const stored = crypto.randomBytes(16).toString('hex') + extFor(mime);
  const dest = path.join(config.uploadDir, stored);
  fs.writeFileSync(dest, buf, { mode: 0o600 });
  return stored;
}

function readStored(storedName) {
  // Defense in depth: never trust the stored_name from a DB row to be a bare filename.
  const safe = path.basename(String(storedName));
  if (!/^[a-f0-9]{32}\.[a-z0-9]+$/.test(safe)) return null;
  const full = path.join(path.resolve(config.uploadDir), safe);
  try { return fs.readFileSync(full); } catch { return null; }
}

function deleteStored(storedName) {
  const safe = path.basename(String(storedName));
  try { fs.unlinkSync(path.join(config.uploadDir, safe)); } catch { /* already gone */ }
}

// --- Text extraction ------------------------------------------------------
function extractText(buf, kind) {
  if (kind === 'text') {
    return buf.toString('utf8').slice(0, config.uploadMaxTextChars);
  }
  if (kind === 'pdf') {
    const out = extractPdfText(buf);
    return out.slice(0, config.uploadMaxTextChars);
  }
  return '';
}

// Best-effort PDF text extraction with zero dependencies.
function extractPdfText(buf) {
  const raw = buf.toString('latin1');
  const chunks = [];
  // Find stream ... endstream blocks; try FlateDecode, else raw text.
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end === -1) continue;
    const body = buf.slice(start, end);
    const dictStart = Math.max(0, raw.lastIndexOf('<<', m.index));
    const dict = raw.slice(dictStart, m.index);
    const isFlate = /FlateDecode/.test(dict);
    let decoded = null;
    if (isFlate) {
      try { decoded = zlib.inflateSync(body); } catch {
        try { decoded = zlib.inflateRawSync(body); } catch { decoded = null; }
      }
    } else if (/Subtype\s*\/?\s*(Image|XObject)/.test(dict)) {
      continue; // skip image streams
    } else {
      decoded = body;
    }
    if (!decoded) continue;
    const text = extractPdfOperators(decoded.toString('latin1'));
    if (text.trim()) chunks.push(text);
  }
  const joined = chunks.join('\n').replace(/\s+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
  // Rough sanity check: real extracted text has letters, not just operator noise.
  const letters = (joined.match(/[A-Za-z]{3,}/g) || []).length;
  return letters >= 2 ? joined : '';
}

function extractPdfOperators(content) {
  const out = [];
  // Pull text inside ( ... ) Tj / TJ arrays and ' and " operators.
  const tj = /\((?:\\.|[^()\\])*\)\s*Tj|\[(?:[^\]]|\\[^\]])*\]\s*TJ|'\s*T\*|\((?:\\.|[^()\\])*\)\s*'/g;
  let m;
  while ((m = tj.exec(content))) {
    const piece = m[0];
    const strings = piece.match(/\((?:\\.|[^()\\])*\)/g) || [];
    const decoded = strings.map(s => decodePdfString(s.slice(1, -1))).join('');
    if (decoded) out.push(decoded);
  }
  return out.join(' ');
}

function decodePdfString(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) {
      const n = s[++i];
      if (n >= '0' && n <= '7') {
        let oct = n;
        for (let j = 0; j < 2 && i + 1 < s.length && s[i + 1] >= '0' && s[i + 1] <= '7'; j++) oct += s[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else if (n === 'n') out += '\n';
      else if (n === 'r') out += '\r';
      else if (n === 't') out += '\t';
      else if (n === 'b') out += '\b';
      else if (n === 'f') out += '\f';
      else out += n; // \( \) \\ etc.
    } else {
      out += c;
    }
  }
  return out;
}

module.exports = {
  UploadError,
  validateUpload,
  storeFile,
  readStored,
  deleteStored,
  extractText,
  TEXT_TYPES,
  IMAGE_TYPES,
};
