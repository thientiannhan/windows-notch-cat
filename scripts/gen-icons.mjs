import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(__dirname, "..", "src-tauri", "icons");
fs.mkdirSync(iconsDir, { recursive: true });

// Precompute CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function blendPixel(buf, idx, r, g, b, a) {
  const srcA = a / 255;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function renderCatIcon(size) {
  const rgba = Buffer.alloc(size * size * 4, 0);
  const samples = 2; // 2x2 supersampling for crisp edges
  const invS = 1 / samples;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) * invS) / size;
          const v = (y + (sy + 0.5) * invS) / size;

          let pr = 0;
          let pg = 0;
          let pb = 0;
          let pa = 0;

          // Dark rounded square badge background
          const bx = Math.abs(u - 0.5) - 0.28;
          const by = Math.abs(v - 0.5) - 0.28;
          const badgeDist = Math.hypot(Math.max(bx, 0), Math.max(by, 0)) + Math.min(Math.max(bx, by), 0) - 0.19;
          if (badgeDist <= 0) {
            const grad = Math.max(0, Math.min(1, 1 - v * 0.65));
            pr = Math.round(20 + grad * 18);
            pg = Math.round(22 + grad * 18);
            pb = Math.round(30 + grad * 24);
            pa = 255;

            // Subtle glass rim
            if (badgeDist > -0.028) {
              pr = Math.round(pr * 0.55 + 255 * 0.45);
              pg = Math.round(pg * 0.55 + 220 * 0.45);
              pb = Math.round(pb * 0.55 + 170 * 0.45);
            }
          }

          // Cat ears (outer amber)
          const leftEar = pointInTriangle(u, v, 0.21, 0.44, 0.24, 0.18, 0.45, 0.34);
          const rightEar = pointInTriangle(u, v, 0.79, 0.44, 0.76, 0.18, 0.55, 0.34);
          // Inner ears (soft coral)
          const leftInner = pointInTriangle(u, v, 0.26, 0.41, 0.275, 0.24, 0.40, 0.35);
          const rightInner = pointInTriangle(u, v, 0.74, 0.41, 0.725, 0.24, 0.60, 0.35);

          // Head ellipse
          const hx = (u - 0.5) / 0.31;
          const hy = (v - 0.55) / 0.255;
          const inHead = hx * hx + hy * hy <= 1.0;

          if (leftEar || rightEar || inHead) {
            // Warm amber tabby gradient
            const shine = Math.max(0, Math.min(1, 1 - Math.hypot(u - 0.44, v - 0.44) * 1.4));
            pr = Math.round(226 + shine * 28);
            pg = Math.round(138 + shine * 40);
            pb = Math.round(52 + shine * 28);
            pa = 255;

            if (leftInner || rightInner) {
              pr = 246;
              pg = 178;
              pb = 162;
            }
          }

          // Cream muzzle area
          if (inHead) {
            const mx = (u - 0.5) / 0.16;
            const my = (v - 0.635) / 0.115;
            if (mx * mx + my * my <= 1.0) {
              pr = 253;
              pg = 241;
              pb = 224;
            }

            // Tabby forehead stripes
            if (
              distToSegment(u, v, 0.5, 0.32, 0.5, 0.42) < 0.022 ||
              distToSegment(u, v, 0.43, 0.335, 0.45, 0.415) < 0.017 ||
              distToSegment(u, v, 0.57, 0.335, 0.55, 0.415) < 0.017
            ) {
              pr = 186;
              pg = 95;
              pb = 30;
            }

            // Eyes
            const leftEye = Math.hypot((u - 0.385) / 0.055, (v - 0.53) / 0.062) <= 1.0;
            const rightEye = Math.hypot((u - 0.615) / 0.055, (v - 0.53) / 0.062) <= 1.0;
            if (leftEye || rightEye) {
              pr = 30;
              pg = 34;
              pb = 38;
              // Specular glint
              if (
                Math.hypot(u - 0.372, v - 0.512) < 0.019 ||
                Math.hypot(u - 0.602, v - 0.512) < 0.019
              ) {
                pr = 255;
                pg = 255;
                pb = 255;
              }
            }

            // Little pink triangle nose
            if (pointInTriangle(u, v, 0.465, 0.605, 0.535, 0.605, 0.5, 0.648)) {
              pr = 238;
              pg = 128;
              pb = 132;
            }
          }

          if (pa > 0) {
            rSum += pr;
            gSum += pg;
            bSum += pb;
            aSum += pa;
          }
        }
      }

      const n = samples * samples;
      const idx = (y * size + x) * 4;
      const alpha = aSum / n;
      if (alpha > 0) {
        const weight = aSum / 255;
        blendPixel(
          rgba,
          idx,
          Math.round(rSum / (weight * 255)),
          Math.round(gSum / (weight * 255)),
          Math.round(bSum / (weight * 255)),
          Math.round(alpha)
        );
      }
    }
  }
  return rgba;
}

// Write uncompressed 32-bit BGRA BMP-DIB ICO for universal compatibility with rc.exe & ico crate
function encodeIco(size, rgba) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(1, 4); // count = 1

  const xorSize = size * size * 4;
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andSize = andRowBytes * size;
  const dibHeaderSize = 40;
  const imageSize = dibHeaderSize + xorSize + andSize;

  const entry = Buffer.alloc(16);
  entry[0] = size === 256 ? 0 : size;
  entry[1] = size === 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bit count
  entry.writeUInt32LE(imageSize, 8);
  entry.writeUInt32LE(6 + 16, 12); // offset

  const dib = Buffer.alloc(dibHeaderSize);
  dib.writeUInt32LE(dibHeaderSize, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8); // doubled height for XOR + AND mask
  dib.writeUInt16LE(1, 12); // planes
  dib.writeUInt16LE(32, 14); // bpp
  dib.writeUInt32LE(0, 16); // BI_RGB
  dib.writeUInt32LE(xorSize + andSize, 20);

  const xor = Buffer.alloc(xorSize);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y; // bottom-up DIB
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const d = (y * size + x) * 4;
      xor[d] = rgba[s + 2];     // B
      xor[d + 1] = rgba[s + 1]; // G
      xor[d + 2] = rgba[s];     // R
      xor[d + 3] = rgba[s + 3]; // A
    }
  }

  const andMask = Buffer.alloc(andSize, 0);
  return Buffer.concat([header, entry, dib, xor, andMask]);
}

const icon32 = renderCatIcon(32);
const icon128 = renderCatIcon(128);
const icon256 = renderCatIcon(256);

fs.writeFileSync(path.join(iconsDir, "32x32.png"), encodePng(32, 32, icon32));
fs.writeFileSync(path.join(iconsDir, "128x128.png"), encodePng(128, 128, icon128));
fs.writeFileSync(path.join(iconsDir, "icon.png"), encodePng(256, 256, icon256));
fs.writeFileSync(path.join(iconsDir, "icon.ico"), encodeIco(32, icon32));

console.log("Generated Tauri icons in", iconsDir);
