// Generates a 1024x1024 app icon for BEAM without any image dependencies.
// Two bone nodes joined by a tangerine beam on ink. Supersampled 4x for clean edges.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const SIZE = 1024;
const SS = 4; // supersample factor
const S = SIZE * SS;

const INK = [8, 8, 10];
const BONE = [241, 236, 227];
const TANGERINE = [240, 130, 63];

const buf = new Uint8Array(S * S * 4);
for (let i = 0; i < S * S; i++) {
  buf[i * 4] = INK[0];
  buf[i * 4 + 1] = INK[1];
  buf[i * 4 + 2] = INK[2];
  buf[i * 4 + 3] = 255;
}

function blend(x, y, [r, g, b], alpha) {
  if (x < 0 || y < 0 || x >= S || y >= S || alpha <= 0) return;
  const i = (y * S + x) * 4;
  buf[i] = Math.round(buf[i] * (1 - alpha) + r * alpha);
  buf[i + 1] = Math.round(buf[i + 1] * (1 - alpha) + g * alpha);
  buf[i + 2] = Math.round(buf[i + 2] * (1 - alpha) + b * alpha);
}

const k = SS; // 1024 -> supersampled units
const cy = 512 * k;
const leftX = 300 * k;
const rightX = 724 * k;
const nodeR = 116 * k;
const beamHalf = 46 * k;

// Beam: rounded bar between the two node centres.
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const px = x + 0.5;
    const py = y + 0.5;
    let inside = false;
    if (py >= cy - beamHalf && py <= cy + beamHalf) {
      if (px >= leftX && px <= rightX) inside = true;
      else {
        const cx = px < leftX ? leftX : rightX;
        const dx = px - cx;
        const dy = py - cy;
        inside = dx * dx + dy * dy <= beamHalf * beamHalf;
      }
    }
    if (inside) blend(x, y, TANGERINE, 1);
  }
}

// Two bone nodes with a small ink core, sitting on the beam ends.
for (const cx of [leftX, rightX]) {
  for (let y = Math.floor(cy - nodeR - 2); y < cy + nodeR + 2; y++) {
    for (let x = Math.floor(cx - nodeR - 2); x < cx + nodeR + 2; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= nodeR * nodeR) blend(x, y, BONE, 1);
    }
  }
}

// Box-downsample to SIZE.
const out = Buffer.alloc(SIZE * SIZE * 4);
const area = SS * SS;
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const i = ((y * SS + sy) * S + (x * SS + sx)) * 4;
        r += buf[i];
        g += buf[i + 1];
        b += buf[i + 2];
      }
    }
    const o = (y * SIZE + x) * 4;
    out[o] = Math.round(r / area);
    out[o + 1] = Math.round(g / area);
    out[o + 2] = Math.round(b / area);
    out[o + 3] = 255;
  }
}

// --- minimal PNG encoder (8-bit RGBA, no interlace) ---
const table = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0; // filter: none
  out.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const target = process.argv[2] ?? "apps/beam-desktop/src-tauri/icons/source-1024.png";
writeFileSync(target, png);
console.log(`wrote ${target} (${png.length} bytes, ${SIZE}x${SIZE})`);
