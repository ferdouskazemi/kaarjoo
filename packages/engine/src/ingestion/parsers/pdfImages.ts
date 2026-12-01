import fs from 'node:fs';
import zlib from 'node:zlib';

/**
 * The page images inside a scanned PDF, at the resolution they were scanned at. OCR reads these
 * directly instead of a screenshot of a PDF viewer, which shrank the page and added the viewer's
 * own toolbar text ("aboutblank 1/1 — 100%") to the résumé.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** pdf.js image kinds. */
export const IMAGE_KIND = { GRAYSCALE_1BPP: 1, RGB_24BPP: 2, RGBA_32BPP: 3 } as const;

/** Encodes pdf.js image data (1-bit gray, RGB or RGBA) as a PNG file. */
export function encodePng(width: number, height: number, data: Uint8Array | Uint8ClampedArray, kind: number): Buffer {
  const channels = kind === IMAGE_KIND.RGBA_32BPP ? 4 : 3;
  const colorType = channels === 4 ? 6 : 2;
  const row = width * channels;
  const raw = Buffer.alloc((row + 1) * height);
  if (kind === IMAGE_KIND.GRAYSCALE_1BPP) {
    // Packed bits, one row padded to a whole byte; a set bit is white (pdf.js convention).
    const srcRow = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (data[y * srcRow + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const o = y * (row + 1) + 1 + x * 3;
        raw[o] = v;
        raw[o + 1] = v;
        raw[o + 2] = v;
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      raw[y * (row + 1)] = 0; // no filter
      raw.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = colorType;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface PdfImage {
  width: number;
  height: number;
  kind: number;
  data?: Uint8Array | Uint8ClampedArray;
}

/** The largest image on each page (up to maxPages), as PNG files. Empty when there are none. */
export async function extractPdfPageImages(filePath: string, maxPages = 3): Promise<Buffer[]> {
  // @ts-ignore pdf.js legacy build has no bundled types for this path
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(filePath)), useSystemFonts: true, disableFontFace: true }).promise;
  const out: Buffer[] = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      const page = await doc.getPage(n);
      const ops = await page.getOperatorList();
      let best: PdfImage | null = null;
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
        const name = String(ops.argsArray[i][0]);
        const store = name.startsWith('g_') ? page.commonObjs : page.objs;
        const img = await new Promise<PdfImage | null>((resolve) => {
          try {
            store.get(name, (v: PdfImage) => resolve(v ?? null));
          } catch {
            resolve(null);
          }
        });
        if (img?.data && img.width * img.height > (best ? best.width * best.height : 0)) best = img;
      }
      // Too small to be a scanned page (a logo or an icon).
      if (best?.data && best.width >= 400 && best.height >= 400) out.push(encodePng(best.width, best.height, best.data, best.kind));
    }
  } finally {
    await doc.destroy().catch(() => {});
  }
  return out;
}
