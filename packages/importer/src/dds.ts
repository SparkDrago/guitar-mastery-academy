/**
 * Pure TypeScript DirectDraw Surface (.dds) decoder for Rocksmith 2014 album art.
 * Decodes DXT1, DXT3, DXT5, and uncompressed 24/32-bit DDS textures to RGBA,
 * then encodes to WebP/PNG (via OffscreenCanvas) or 24-bit BMP fallback.
 */

function rgb565(c: number): [number, number, number] {
  const r = ((c >> 11) & 31);
  const g = ((c >> 5) & 63);
  const b = (c & 31);
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

function decodeDxtColorBlock(
  src: Uint8Array,
  off: number,
  fourColorOnly: boolean,
): Uint8Array {
  const c0 = src[off] | (src[off + 1] << 8);
  const c1 = src[off + 2] | (src[off + 3] << 8);
  const [r0, g0, b0] = rgb565(c0);
  const [r1, g1, b1] = rgb565(c1);

  const pal = new Uint8Array(16);
  pal[0] = r0; pal[1] = g0; pal[2] = b0; pal[3] = 255;
  pal[4] = r1; pal[5] = g1; pal[6] = b1; pal[7] = 255;

  if (fourColorOnly || c0 > c1) {
    pal[8] = (2 * r0 + r1 + 1) / 3;
    pal[9] = (2 * g0 + g1 + 1) / 3;
    pal[10] = (2 * b0 + b1 + 1) / 3;
    pal[11] = 255;
    pal[12] = (r0 + 2 * r1 + 1) / 3;
    pal[13] = (g0 + 2 * g1 + 1) / 3;
    pal[14] = (b0 + 2 * b1 + 1) / 3;
    pal[15] = 255;
  } else {
    pal[8] = (r0 + r1) >> 1;
    pal[9] = (g0 + g1) >> 1;
    pal[10] = (b0 + b1) >> 1;
    pal[11] = 255;
    pal[12] = 0; pal[13] = 0; pal[14] = 0; pal[15] = 0;
  }
  return pal;
}

function decodeDxt5Alpha(src: Uint8Array, off: number): Uint8Array {
  const a0 = src[off];
  const a1 = src[off + 1];
  const lut = new Uint8Array(8);
  lut[0] = a0;
  lut[1] = a1;
  if (a0 > a1) {
    lut[2] = (6 * a0 + 1 * a1 + 3) / 7;
    lut[3] = (5 * a0 + 2 * a1 + 3) / 7;
    lut[4] = (4 * a0 + 3 * a1 + 3) / 7;
    lut[5] = (3 * a0 + 4 * a1 + 3) / 7;
    lut[6] = (2 * a0 + 5 * a1 + 3) / 7;
    lut[7] = (1 * a0 + 6 * a1 + 3) / 7;
  } else {
    lut[2] = (4 * a0 + 1 * a1 + 2) / 5;
    lut[3] = (3 * a0 + 2 * a1 + 2) / 5;
    lut[4] = (2 * a0 + 3 * a1 + 2) / 5;
    lut[5] = (1 * a0 + 4 * a1 + 2) / 5;
    lut[6] = 0;
    lut[7] = 255;
  }
  const out = new Uint8Array(16);
  // 48-bit little-endian stream of 16 x 3-bit indices across bytes off+2..off+7
  const lo = src[off + 2] | (src[off + 3] << 8) | (src[off + 4] << 16);
  const hi = src[off + 5] | (src[off + 6] << 8) | (src[off + 7] << 16);
  for (let i = 0; i < 8; i++) out[i] = lut[(lo >>> (i * 3)) & 7];
  for (let i = 0; i < 8; i++) out[8 + i] = lut[(hi >>> (i * 3)) & 7];
  return out;
}

export function decodeDdsToRgba(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  if (bytes.byteLength < 128) return null;
  if (bytes[0] !== 0x44 || bytes[1] !== 0x44 || bytes[2] !== 0x53 || bytes[3] !== 0x20) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const height = dv.getUint32(12, true);
  const width = dv.getUint32(16, true);
  if (!width || !height || width > 4096 || height > 4096) return null;

  const pfFlags = dv.getUint32(80, true);
  const fourCC = String.fromCharCode(bytes[84], bytes[85], bytes[86], bytes[87]);
  const rgba = new Uint8Array(width * height * 4);
  const dataOff = 128;

  // FourCC compressed formats (DXT1, DXT3, DXT5)
  if ((pfFlags & 0x04) !== 0 && (fourCC === 'DXT1' || fourCC === 'DXT3' || fourCC === 'DXT5')) {
    const blockBytes = fourCC === 'DXT1' ? 8 : 16;
    const bw = Math.max(1, (width + 3) >> 2);
    const bh = Math.max(1, (height + 3) >> 2);
    if (dataOff + bw * bh * blockBytes > bytes.byteLength) return null;

    let p = dataOff;
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let alphas: Uint8Array | null = null;
        let colorOff = p;
        if (fourCC === 'DXT3') {
          alphas = new Uint8Array(16);
          for (let i = 0; i < 8; i++) {
            const b = bytes[p + i];
            alphas[i * 2] = (b & 0x0f) * 17;
            alphas[i * 2 + 1] = (b >>> 4) * 17;
          }
          colorOff = p + 8;
        } else if (fourCC === 'DXT5') {
          alphas = decodeDxt5Alpha(bytes, p);
          colorOff = p + 8;
        }

        const pal = decodeDxtColorBlock(bytes, colorOff, fourCC !== 'DXT1');
        const bits =
          bytes[colorOff + 4] |
          (bytes[colorOff + 5] << 8) |
          (bytes[colorOff + 6] << 16) |
          (bytes[colorOff + 7] << 24);

        for (let py = 0; py < 4; py++) {
          const y = by * 4 + py;
          if (y >= height) continue;
          for (let px = 0; px < 4; px++) {
            const x = bx * 4 + px;
            if (x >= width) continue;
            const idx = py * 4 + px;
            const ci = ((bits >>> (idx * 2)) & 3) * 4;
            const dst = (y * width + x) * 4;
            rgba[dst] = pal[ci];
            rgba[dst + 1] = pal[ci + 1];
            rgba[dst + 2] = pal[ci + 2];
            rgba[dst + 3] = alphas ? alphas[idx] : pal[ci + 3];
          }
        }
        p += blockBytes;
      }
    }
    return { width, height, rgba };
  }

  // Uncompressed RGB / RGBA / BGRA
  if ((pfFlags & 0x40) !== 0) {
    const bpp = dv.getUint32(88, true);
    const rMask = dv.getUint32(92, true);
    const bppBytes = bpp >> 3;
    if ((bpp === 24 || bpp === 32) && dataOff + width * height * bppBytes <= bytes.byteLength) {
      const isBgr = rMask === 0x00ff0000;
      for (let i = 0, s = dataOff, d = 0; i < width * height; i++, s += bppBytes, d += 4) {
        if (isBgr) {
          rgba[d] = bytes[s + 2];
          rgba[d + 1] = bytes[s + 1];
          rgba[d + 2] = bytes[s];
        } else {
          rgba[d] = bytes[s];
          rgba[d + 1] = bytes[s + 1];
          rgba[d + 2] = bytes[s + 2];
        }
        rgba[d + 3] = bpp === 32 ? bytes[s + 3] : 255;
      }
      return { width, height, rgba };
    }
  }

  return null;
}

/** Pure-TS 24-bit BMP encoder fallback (no DOM/Canvas required). */
function rgbaToBmpBlob(width: number, height: number, rgba: Uint8Array): Blob {
  const rowStride = (width * 3 + 3) & ~3;
  const pixelBytes = rowStride * height;
  const out = new Uint8Array(54 + pixelBytes);
  const dv = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d; // "BM"
  dv.setUint32(2, out.byteLength, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, -height, true); // top-down
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, pixelBytes, true);

  for (let y = 0; y < height; y++) {
    let dst = 54 + y * rowStride;
    let src = y * width * 4;
    for (let x = 0; x < width; x++) {
      out[dst++] = rgba[src + 2];
      out[dst++] = rgba[src + 1];
      out[dst++] = rgba[src];
      src += 4;
    }
  }
  return new Blob([out], { type: 'image/bmp' });
}

export async function ddsToImageBlob(bytes: Uint8Array): Promise<Blob | null> {
  const decoded = decodeDdsToRgba(bytes);
  if (!decoded) return null;
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const canvas = new OffscreenCanvas(decoded.width, decoded.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(decoded.width, decoded.height);
        img.data.set(decoded.rgba);
        ctx.putImageData(img, 0, 0);
        try {
          return await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
        } catch {
          return await canvas.convertToBlob({ type: 'image/png' });
        }
      }
    } catch {
      // Fall back to BMP below.
    }
  }
  return rgbaToBmpBlob(decoded.width, decoded.height, decoded.rgba);
}
