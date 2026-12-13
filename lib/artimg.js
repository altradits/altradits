// Work photos: raster only, metadata stripped, size capped. Pure bytes in,
// clean bytes out; the store and API wrap this. No image library: the
// three formats are parsed by hand, and anything unparsable is refused.
export const IMG_MAX_BYTES = 2 * 1024 * 1024;

const fail = (why, status = 400) => {
  const e = new Error(why);
  e.status = status;
  throw e;
};
const TOO_BIG = "That photo is too big. Keep it under 2 MB.";
const NOT_PHOTO = "That file is not a photo. Photos only: PNG, JPEG or WebP.";
const REEXPORT = "That photo carries extra data. Re-export it plainly and try again.";

const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
const isJpeg = (b) => b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isRiffWebp = (b) => b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF"
  && String.fromCharCode(...b.slice(8, 12)) === "WEBP";

// PNG: keep image chunks only (IHDR, PLTE, IDAT, IEND); text, EXIF and
// color profiles go. Anything malformed is refused, not repaired.
function stripPng(b) {
  const out = [b.slice(0, 8)];
  let i = 8;
  const KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);
  let seenIhdr = false, seenIend = false;
  while (i + 8 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = String.fromCharCode(...b.slice(i + 4, i + 8));
    if (!/^[A-Za-z]{4}$/.test(type) || len > b.length || i + 12 + len > b.length) fail(NOT_PHOTO);
    if (type === "IHDR") {
      if (seenIhdr || i !== 8) fail(NOT_PHOTO);
      seenIhdr = true;
    }
    if (KEEP.has(type)) out.push(b.slice(i, i + 12 + len));
    i += 12 + len;
    if (type === "IEND") { seenIend = true; break; }
  }
  if (!seenIhdr || !seenIend) fail(NOT_PHOTO);
  return Buffer.concat(out);
}

// JPEG: drop APPn and COM segments (EXIF location data lives in APP1);
// keep quantization, Huffman, scan info and the entropy data untouched.
function stripJpeg(b) {
  const out = [b.slice(0, 2)];
  let i = 2;
  let sos = false;
  while (i + 1 < b.length && !sos) {
    if (b[i] !== 0xff) fail(NOT_PHOTO);
    const m = b[i + 1];
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; } // restart markers
    if (m === 0xd9) { out.push(b.slice(i, i + 2)); i += 2; break; } // EOI
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { out.push(b.slice(i, i + 2)); i += 2; continue; }
    if (i + 3 >= b.length) fail(NOT_PHOTO);
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) fail(NOT_PHOTO);
    const drop = (m >= 0xe0 && m <= 0xef) || m === 0xfe; // APPn, COM
    if (!drop) out.push(b.slice(i, i + 2 + len));
    i += 2 + len;
    if (m === 0xda) sos = true; // SOS: entropy data runs to the end
  }
  if (sos) out.push(b.slice(i));
  else if (i < b.length) fail(NOT_PHOTO);
  return Buffer.concat(out);
}

// WebP: plain VP8/VP8L only. Extended (VP8X) may carry EXIF and ICC:
// refused, with instructions, rather than parsed.
function checkWebp(b) {
  const fourcc = String.fromCharCode(...b.slice(12, 16));
  if (fourcc !== "VP8 " && fourcc !== "VP8L") fail(REEXPORT);
  return b;
}

// Clean bytes plus serving facts, or a plain-words refusal.
export function cleanImage(input) {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  if (!b.length || b.length > IMG_MAX_BYTES) fail(b.length ? TOO_BIG : NOT_PHOTO);
  if (isPng(b)) return { data: stripPng(b), mime: "image/png", ext: "png" };
  if (isJpeg(b)) return { data: stripJpeg(b), mime: "image/jpeg", ext: "jpg" };
  if (isRiffWebp(b)) return { data: checkWebp(b), mime: "image/webp", ext: "webp" };
  fail(NOT_PHOTO);
}
