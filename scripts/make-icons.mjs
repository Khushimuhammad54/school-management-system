// Generates simple app icons (navy background + white "S") as PNGs, no deps.
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// 5x7 bitmap font for "S"
const S = ['01110', '10001', '10000', '01110', '00001', '10001', '01110'];
function makePng(size, outPath) {
  const bg = [29, 78, 216]; // #1d4ed8
  const fg = [255, 255, 255];
  const scale = Math.floor(size / 9);
  const off = Math.floor((size - 5 * scale) / 2);
  const offY = Math.floor((size - 7 * scale) / 2);
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 3 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let col = bg;
      const gx = Math.floor((x - off) / scale);
      const gy = Math.floor((y - offY) / scale);
      if (gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && S[gy][gx] === '1') col = fg;
      const p = rowStart + 1 + x * 3;
      raw[p] = col[0]; raw[p + 1] = col[1]; raw[p + 2] = col[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(outPath, png);
  console.log('wrote', outPath, png.length, 'bytes');
}
const dir = path.join(process.cwd(), 'public', 'icons');
fs.mkdirSync(dir, { recursive: true });
makePng(192, path.join(dir, 'icon-192.png'));
makePng(512, path.join(dir, 'icon-512.png'));
