// ── Tiny covers ───────────────────────────────────────────────────────────────
// The app takes a page's colour from a 24×24 PNG of the cover, which Apple's
// image CDN makes on request. The covers of albums Listend carries itself live
// elsewhere, so this makes the same thing for those.
const zlib = require('zlib');
const jpeg = require('jpeg-js');

const SIZE = 24;
const MAX_BYTES = 6 * 1024 * 1024;

/** The image to fetch for a cover url, or null for hosts we don't serve. */
function tinyCoverSource(raw, ownBase) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username) return null;
  if (url.hostname === 'coverartarchive.org' && /^\/release(-group)?\/[0-9a-f-]{36}\/front(-\d+)?$/.test(url.pathname)) {
    return `https://coverartarchive.org${url.pathname.replace(/\/front(-\d+)?$/, '/front-250')}`;
  }
  if (url.origin === new URL(ownBase).origin && /^\/static\/[\w/-]+\.jpe?g$/i.test(url.pathname)) return url.origin + url.pathname;
  if (url.hostname === 'i.scdn.co' && /^\/image\/[0-9a-f]+$/.test(url.pathname)) return url.origin + url.pathname;
  return null;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  let crc = 0xffffffff;
  for (const b of body) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

/** JPEG bytes → 24×24 PNG, each pixel the average of the area it covers. */
function shrinkToPng(bytes) {
  const { width, height, data } = jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 128, maxResolutionInMP: 16 });
  const rows = Buffer.alloc((SIZE * 3 + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const x0 = Math.floor(x * width / SIZE), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / SIZE));
    const y0 = Math.floor(y * height / SIZE), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / SIZE));
    const sum = [0, 0, 0];
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) for (let c = 0; c < 3; c++) sum[c] += data[(j * width + i) * 4 + c];
    const n = (x1 - x0) * (y1 - y0);
    for (let c = 0; c < 3; c++) rows[y * (SIZE * 3 + 1) + 1 + x * 3 + c] = Math.round(sum[c] / n);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(SIZE, 0); head.writeUInt32BE(SIZE, 4);
  head[8] = 8; head[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function makeTinyCover(source) {
  const resp = await fetch(source, { signal: AbortSignal.timeout(12000) });
  if (!resp.ok) throw new Error(`cover → ${resp.status}`);
  if (Number(resp.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('cover too large');
  const bytes = Buffer.from(await resp.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error('cover too large');
  return shrinkToPng(bytes);
}

module.exports = { tinyCoverSource, makeTinyCover };
