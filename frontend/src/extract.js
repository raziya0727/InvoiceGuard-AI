import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import langFile from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';

GlobalWorkerOptions.workerSrc = pdfWorker;

function rows(content, page) {
  const groups = [];
  for (const segment of content.items) {
    if (!segment.str?.trim()) continue;
    const [, , , , x, y] = segment.transform;
    let row = groups.find(group => Math.abs(group.y - y) < 3);
    if (!row) {
      row = { y, pieces: [] };
      groups.push(row);
    }
    row.pieces.push({ x, text: segment.str });
  }
  return groups.sort((a, b) => b.y - a.y).map(row => ({
    page, method: 'PDF text', text: row.pieces.sort((a, b) => a.x - b.x).map(part => part.text).join(' ')
  }));
}

export async function extract(file, progress) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (!['pdf', 'png', 'jpg', 'jpeg'].includes(extension)) throw new Error('Choose a PDF, PNG or JPEG.');
  if (!file.size || file.size > 15 * 1024 * 1024) throw new Error('Choose a nonempty file up to 15 MB.');
  let worker;
  let pdf;
  const lines = [];
  const pages = [];
  async function ocr(canvas, page) {
    worker ??= await createWorker('eng', 1, {
      workerPath, corePath, langPath: langFile.slice(0, langFile.lastIndexOf('/')),
      logger: message => progress('Page ' + page + ' · ' + message.status + ' ' + Math.round(message.progress * 100) + '%')
    });
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    return (data.blocks ?? []).flatMap(block => block.paragraphs)
      .flatMap(paragraph => paragraph.lines)
      .map(line => ({ page, method: 'OCR', confidence: Math.round(line.confidence), text: line.text.trim() }));
  }

  try {
    if (extension === 'pdf') {
      pdf = getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: true, stopAtErrors: true });
      const document = await pdf.promise;
      if (document.numPages > 5) throw new Error('This demo accepts PDFs with up to five pages.');
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2, 2000 / Math.max(base.width, base.height)) });
        const canvas = makeCanvas(viewport.width, viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        pages.push(canvas);
        const text = rows(await page.getTextContent(), pageNumber);
        const hasInvoiceText = text.reduce((sum, line) => sum + line.text.length, 0) >= 80;
        lines.push(...(hasInvoiceText ? text : await ocr(canvas, pageNumber)));
      }
    } else {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
        const canvas = makeCanvas(bitmap.width * scale, bitmap.height * scale);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        pages.push(canvas);
        lines.push(...await ocr(canvas, 1));
      } finally {
        bitmap.close();
      }
    }
    return { lines, pages };
  } finally {
    await Promise.allSettled([worker?.terminate(), pdf?.destroy()]);
  }
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.setAttribute('aria-label', 'Invoice source page');
  return canvas;
}
