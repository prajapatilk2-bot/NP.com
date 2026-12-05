#!/usr/bin/env node
/**
 * Writes placeholder brand images (orange #FF6B00) used by the PWA manifest and the Organization schema:
 *   public/icons/icon-192.png, public/icons/icon-512.png (square, white "N") and public/logo.png (200x60, "NutroPact").
 * Dependency-free (zlib only). Existing files are never overwritten, so real artwork dropped into public/ survives the prebuild.
 * This must NEVER fail the build: every error is logged and swallowed.
 * TODO: replace these placeholders with the real brand artwork.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ORANGE = [0xff, 0x6b, 0x00];
const WHITE = [0xff, 0xff, 0xff];
const pub = path.join(__dirname, "..", "public");

// 5x7 bitmap glyphs for the letters we need.
const GLYPHS = {
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  u: ["00000", "00000", "10001", "10001", "10001", "10011", "01101"],
  t: ["01000", "01000", "11110", "01000", "01000", "01001", "00110"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  c: ["00000", "00000", "01110", "10000", "10000", "10001", "01110"],
};

const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < w; x++) { const [r, g, b] = pixel(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Returns a pixel function drawing `text` (white, scaled) centred on an orange background. */
function textImage(w, h, text, scale) {
  const cols = text.length * 5 + (text.length - 1);
  const x0 = Math.floor((w - cols * scale) / 2), y0 = Math.floor((h - 7 * scale) / 2);
  return (x, y) => {
    const gx = Math.floor((x - x0) / scale), gy = Math.floor((y - y0) / scale);
    if (x < x0 || y < y0 || gy < 0 || gy > 6 || gx < 0 || gx >= cols) return ORANGE;
    const i = Math.floor(gx / 6), cx = gx % 6;
    if (cx === 5 || !text[i]) return ORANGE;
    return GLYPHS[text[i]]?.[gy]?.[cx] === "1" ? WHITE : ORANGE;
  };
}

const jobs = [
  ["icons/icon-192.png", 192, 192, "N", 192 / 10], ["icons/icon-512.png", 512, 512, "N", 512 / 10], ["logo.png", 200, 60, "NutroPact", 3],
];
for (const [rel, w, h, text, scale] of jobs) {
  try {
    const file = path.join(pub, rel);
    if (fs.existsSync(file)) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, png(w, h, textImage(w, h, text, Math.max(1, Math.round(scale)))));
    console.log(`[generate-icons] wrote public/${rel}`);
  } catch (e) { console.warn(`[generate-icons] could not write ${rel}: ${e.message}`); }
}
