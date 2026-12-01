import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng, extractPdfPageImages, IMAGE_KIND } from '../pdfImages.js';
import { stripBidiControls } from '../ocr.js';

const SCANNED_PDF = path.resolve(__dirname, '../../../../../../eval/resumes/resume_30_en_scanned_pdf.pdf');

function pngSize(buf: Buffer) {
  return { signature: buf.subarray(1, 4).toString('ascii'), width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('scanned PDF page images', () => {
  it('reads the scanned page at its own resolution instead of a viewer screenshot', async () => {
    // Regression for 2026-12-01: OCR read a shrunken screenshot of Chrome's PDF viewer, which
    // added the toolbar text ("aboutblank 1/1 — 100%") and lost the job dates.
    const images = await extractPdfPageImages(SCANNED_PDF);
    expect(images).toHaveLength(1);
    expect(pngSize(images[0])).toEqual({ signature: 'PNG', width: 1100, height: 1400 });
  });

  it('encodes RGB and 1-bit images as valid PNG data', () => {
    const rgb = encodePng(2, 1, Uint8Array.from([255, 0, 0, 0, 0, 255]), IMAGE_KIND.RGB_24BPP);
    expect(pngSize(rgb)).toEqual({ signature: 'PNG', width: 2, height: 1 });
    const idat = rgb.subarray(rgb.indexOf('IDAT') + 4, rgb.indexOf('IEND') - 8);
    expect([...zlib.inflateSync(idat)]).toEqual([0, 255, 0, 0, 0, 0, 255]);
    const bits = encodePng(8, 1, Uint8Array.from([0b10000001]), IMAGE_KIND.GRAYSCALE_1BPP);
    const raw = zlib.inflateSync(bits.subarray(bits.indexOf('IDAT') + 4, bits.indexOf('IEND') - 8));
    expect(raw[1]).toBe(255); // set bit = white
    expect(raw[4]).toBe(0);
  });
});

describe('stripBidiControls', () => {
  it('removes the invisible direction marks OCR puts around mixed Persian and English', () => {
    const lrm = String.fromCharCode(0x200e);
    const rlm = String.fromCharCode(0x200f);
    expect(stripBidiControls(`${lrm}Location${rlm} تهران`)).toBe('Location تهران');
    expect(stripBidiControls('برنامه‌نویس')).toBe('برنامه‌نویس'); // the Persian half-space stays
  });
});
