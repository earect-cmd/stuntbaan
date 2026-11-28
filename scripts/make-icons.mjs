// Generates the app icons (PNG) procedurally: no image editor needed.
// Usage: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const S = 3; // supersampling for smooth edges
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const c = pixel((x + (sx + 0.5) / S) / size, (y + (sy + 0.5) / S) / size);
          r += c[0]; g += c[1]; b += c[2]; a += c[3];
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r / (S * S); raw[o + 1] = g / (S * S); raw[o + 2] = b / (S * S); raw[o + 3] = a / (S * S);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const SKY_T = hex('#7fb9e6'), SKY_B = hex('#fde4d2'), GRASS = hex('#9bd08e'), ROAD = hex('#6a7184'), CORAL = hex('#f4845f'), WHITE = hex('#fffcf7'), INK = hex('#2d3047');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// scene: sky gradient, grass, a loop with a car
function scene(u, v, pad) {
  // pad shrinks the artwork for maskable icons (safe zone)
  const x = (u - 0.5) / (1 - pad * 2) + 0.5, y = (v - 0.5) / (1 - pad * 2) + 0.5;
  let c = mix(SKY_T, SKY_B, Math.min(1, Math.max(0, y / 0.7)));
  if (y > 0.72) c = GRASS;
  // loop ring
  const cx = 0.5, cy = 0.47, R = 0.25, w = 0.065;
  const d = Math.hypot(x - cx, (y - cy) * 1.0);
  if (Math.abs(d - R) < w / 2 && y < 0.73) c = ROAD;
  if (Math.abs(d - R) < w / 2 && Math.abs(d - R) > w / 2 - 0.012 && y < 0.73) c = WHITE;
  // road
  if (y > 0.7 && y < 0.79) c = ROAD;
  if (y > 0.744 && y < 0.752 && Math.floor(x * 10) % 2 === 0) c = WHITE;
  // car driving on the inside of the loop (upper left)
  const carA = -2.3;
  let da = Math.atan2(y - cy, x - cx) - carA;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const tang = da * R;
  if (Math.abs(tang) < 0.085 && d > 0.165 && d < 0.217) c = CORAL;
  if (Math.abs(tang + 0.012) < 0.045 && d > 0.128 && d < 0.17) c = INK;
  return c;
}

mkdirSync('public/icons', { recursive: true });
const rounded = (u, v, r) => {
  const qx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0), qy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0);
  return Math.hypot(qx, qy) <= r;
};
writeFileSync('public/icons/icon-192.png', png(192, (u, v) => (rounded(u, v, 0.18) ? scene(u, v, 0) : [0, 0, 0, 0])));
writeFileSync('public/icons/icon-512.png', png(512, (u, v) => (rounded(u, v, 0.18) ? scene(u, v, 0) : [0, 0, 0, 0])));
writeFileSync('public/icons/icon-maskable-512.png', png(512, (u, v) => scene(u, v, 0.12)));
console.log('icons written to public/icons');
