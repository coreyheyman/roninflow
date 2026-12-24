// Takes the hidden details out of a picture before it is shared: where and when a photo was taken, the camera, the
// file's title and author, and text that programs add. The picture itself isn't touched or compressed again.
const u32 = (b, i) => b.readUInt32BE(i);

function jpeg(b) {
  const out = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1];
    if (m === 0xff) { i += 1; continue; }
    if (m === 0xda) { out.push(b.subarray(i)); return Buffer.concat(out); }
    const n = 2 + b.readUInt16BE(i + 2);
    if (i + n > b.length) return null;
    // APP1 (Exif, XMP), APP13 (Photoshop / IPTC) and comments. APP2 keeps the color profile, APP0 and APP14 the format.
    if (!((m >= 0xe1 && m <= 0xef && m !== 0xe2 && m !== 0xee) || m === 0xfe)) out.push(b.subarray(i, i + n));
    i += n;
  }
  return null;
}
function png(b) {
  const out = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const n = 12 + u32(b, i), type = b.toString('latin1', i + 4, i + 8);
    if (i + n > b.length) return null;
    if (!['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(type)) out.push(b.subarray(i, i + n));
    i += n;
    if (type === 'IEND') return Buffer.concat(out);
  }
  return null;
}
function webp(b) {
  const out = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = b.toString('latin1', i, i + 4), n = b.readUInt32LE(i + 4), end = i + 8 + n + (n % 2);
    if (i + 8 + n > b.length) return null;
    if (type !== 'EXIF' && type !== 'XMP ') {
      const c = Buffer.from(b.subarray(i, Math.min(end, b.length)));
      if (type === 'VP8X') c[8] &= ~0x0c; // no longer says that it carries Exif or XMP
      out.push(c);
    }
    i = end;
  }
  const body = Buffer.concat(out), head = Buffer.from(b.subarray(0, 12));
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}
/** The picture without its hidden details. null when the file can't be read safely: then it isn't shared. */
export function cleanImage(buf) {
  try {
    if (buf[0] === 0xff && buf[1] === 0xd8) return jpeg(buf);
    if (buf.length > 8 && u32(buf, 0) === 0x89504e47) return png(buf);
    if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return webp(buf);
    if (/^GIF8/.test(buf.toString('latin1', 0, 4)) || buf.toString('latin1', 0, 2) === 'BM') return buf; // no place for camera details
  } catch { /* cut short */ }
  return null;
}
