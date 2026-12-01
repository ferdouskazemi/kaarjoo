import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createWorker, type Worker } from 'tesseract.js';
import { chromium } from 'playwright-core';
import { discoverSystemBrowsers } from '../../utils/discovery.js';
import type { ParsedBlock, ParsedDocument, ParsedPage } from './types.js';
import { extractPdfPageImages } from './pdfImages.js';

/** Invisible direction marks (LRM, RLM, embeddings, isolates) that OCR puts around mixed text. */
export function stripBidiControls(text: string): string {
  return text.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');
}

const ARABIC_SCRIPT = /[\u0600-\u06FF]/g;
const LATIN = /[A-Za-z]/g;

const require = createRequire(import.meta.url);

export function resolveTrainedDataDir(): string {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, 'traineddata'),
    process.env.KAARJOO_RESOURCES_DIR ? path.resolve(process.env.KAARJOO_RESOURCES_DIR, 'engine', 'traineddata') : '',
    process.env.KAARJOO_RESOURCES_DIR ? path.resolve(process.env.KAARJOO_RESOURCES_DIR, 'traineddata') : '',
    path.resolve(__dirname, '../../../resources/traineddata'),
    path.resolve(process.cwd(), 'packages/engine/resources/traineddata'),
    path.resolve(process.cwd(), 'apps/desktop/src-tauri/resources/engine/traineddata'),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'eng.traineddata.gz'))) {
      return dir;
    }
  }
  return path.resolve(process.cwd(), 'packages/engine/resources/traineddata');
}

function resolveTesseractPaths(): { workerPath?: string; corePath?: string } {
  try {
    const tessEntry = require.resolve('tesseract.js');
    const tessRoot = path.dirname(path.dirname(tessEntry));
    const workerCandidate = path.join(tessRoot, 'src', 'worker-script', 'node', 'index.js');
    const distWorker = path.join(tessRoot, 'dist', 'worker.min.js');
    const workerPath = fs.existsSync(workerCandidate)
      ? workerCandidate
      : fs.existsSync(distWorker)
        ? distWorker
        : undefined;

    let corePath: string | undefined;
    try {
      const corePkg = require.resolve('tesseract.js-core/package.json');
      corePath = path.dirname(corePkg);
    } catch {
      corePath = undefined;
    }
    return { workerPath, corePath };
  } catch {
    return {};
  }
}

async function createOfflineOcrWorker(languages = ['eng', 'fas']): Promise<Worker> {
  const langPath = resolveTrainedDataDir();
  const { workerPath, corePath } = resolveTesseractPaths();

  const availableLangs = languages.filter((l) => fs.existsSync(path.join(langPath, `${l}.traineddata.gz`)));
  const selectedLangs = availableLangs.length > 0 ? availableLangs : ['eng'];

  return createWorker(selectedLangs, 1, {
    langPath,
    gzip: true,
    cacheMethod: 'none',
    ...(workerPath ? { workerPath } : {}),
    ...(corePath ? { corePath } : {}),
  });
}

export async function ocrImageBuffer(
  imageInput: Buffer | string,
  pageNumber = 1
): Promise<{ text: string; confidence: number; blocks: ParsedBlock[] }> {
  const recognize = async (langs: string[]) => {
    const worker = await createOfflineOcrWorker(langs);
    try {
      const result = await worker.recognize(imageInput);
      return { text: stripBidiControls(result.data.text || '').trim(), confidence: result.data.confidence || 0 };
    } finally {
      await worker.terminate();
    }
  };
  // English and Persian together first; a page with (almost) no Persian is read again in English
  // only, where the Persian model otherwise turns bullets and letters into Persian digits.
  let { text, confidence } = await recognize(['eng', 'fas']);
  const persian = (text.match(ARABIC_SCRIPT) ?? []).length;
  const latin = (text.match(LATIN) ?? []).length;
  if (latin > 0 && persian / (persian + latin) < 0.03) {
    ({ text, confidence } = await recognize(['eng']));
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const blocks: ParsedBlock[] = lines.map((line, idx) => ({
    text: line.trim(),
    page: pageNumber,
    bbox: {
      x: 0,
      y: idx * 20,
      width: Math.max(40, line.length * 8),
      height: 18,
    },
  }));

  return { text, confidence, blocks };
}

export async function parseImageFile(filePath: string): Promise<ParsedDocument> {
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.tiff': 'image/tiff',
  };

  const { text, blocks } = await ocrImageBuffer(filePath, 1);

  return {
    filePath,
    fileName: path.basename(filePath),
    mimeType: mimeMap[ext] || 'image/png',
    pageCount: 1,
    isScanned: true,
    pages: [
      {
        pageNumber: 1,
        text,
        blocks,
      },
    ],
    rawText: text,
  };
}

/**
 * Renders a scanned PDF using headless Chromium PDF viewer to a screenshot buffer, then runs eng+fas OCR.
 */
export async function ocrScannedPdfPages(filePath: string, maxPages = 3): Promise<ParsedPage[]> {
  // The scanned page images themselves, at full resolution, when the PDF has them.
  try {
    const images = await extractPdfPageImages(filePath, maxPages);
    if (images.length > 0) {
      const pages: ParsedPage[] = [];
      for (let i = 0; i < images.length; i++) {
        const { text, blocks } = await ocrImageBuffer(images[i], i + 1);
        pages.push({ pageNumber: i + 1, text, blocks });
      }
      if (pages.some((p) => p.text.trim().length > 10)) return pages;
    }
  } catch (err) {
    console.warn(`[ocr] Reading the page images failed; using a rendered page instead: ${err instanceof Error ? err.message : String(err)}`);
  }
  const browsers = discoverSystemBrowsers();
  const browserExe = browsers[0]?.executablePath;
  if (!browserExe) {
    return [];
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaarjoo-pdf-ocr-'));
  const context = await chromium.launchPersistentContext(tempDir, {
    executablePath: browserExe,
    headless: true,
    viewport: { width: 1240, height: 1754 },
  });

  try {
    const page = await context.newPage();
    const fileUrl = pathToFileURL(path.resolve(filePath)).href;
    await page.goto(fileUrl, { waitUntil: 'load', timeout: 20000 });
    await page.waitForTimeout(800);

    const pngBuffer = await page.screenshot({ fullPage: true, type: 'png' });
    const { text, blocks } = await ocrImageBuffer(pngBuffer, 1);

    return [
      {
        pageNumber: 1,
        text,
        blocks,
      },
    ].slice(0, maxPages);
  } catch {
    return [];
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
