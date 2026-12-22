import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfPageSnapshot, TableSummary, TemplateDocument, TextUnit, VisualAsset } from '../types/workspace';
import { countWords, detectScriptHint, extractQuickEntities } from './docxXml';
import { buildSectionsFromUnits } from './sectionBuilder';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  fontSize: number;
  fontName: string;
  width: number;
}

function groupIntoLines(items: PositionedTextItem[]): Array<{ y: number; items: PositionedTextItem[]; text: string; avgFontSize: number }> {
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(a.y - b.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  const lines: Array<{ y: number; items: PositionedTextItem[]; text: string; avgFontSize: number }> = [];
  for (const item of sorted) {
    if (!item.str.trim()) continue;
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(prev.y - item.y) <= 4) {
      prev.items.push(item);
    } else {
      lines.push({ y: item.y, items: [item], text: '', avgFontSize: item.fontSize });
    }
  }

  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let combined = '';
    for (let i = 0; i < line.items.length; i++) {
      const curr = line.items[i];
      if (i > 0) {
        const prev = line.items[i - 1];
        const gap = curr.x - (prev.x + prev.width);
        if (gap > curr.fontSize * 1.4) {
          combined += '  |  ';
        } else if (gap > 1.5 && !combined.endsWith(' ')) {
          combined += ' ';
        }
      }
      combined += curr.str;
    }
    line.text = combined.trim();
    line.avgFontSize =
      line.items.reduce((sum, it) => sum + it.fontSize, 0) / Math.max(1, line.items.length);
  }

  return lines.filter((l) => l.text.length > 0);
}

/** Extracts visual assets from a PDF page by rendering a high-DPI snapshot when images/drawings are present */
async function extractPageVisualSnapshot(
  page: pdfjsLib.PDFPageProxy,
  pageNumber: number
): Promise<VisualAsset | null> {
  const ops = await page.getOperatorList();
  const imageOpCodes = new Set<number>([
    pdfjsLib.OPS.paintImageXObject,
    pdfjsLib.OPS.paintInlineImageXObject,
    pdfjsLib.OPS.paintImageMaskXObject,
  ]);
  const hasImageOps = ops.fnArray.some((fn) => imageOpCodes.has(fn));
  if (!hasImageOps) return null;

  // Render header/top emblem region for page 1, or full visual snapshot for chart/certificate pages
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(1240, Math.round(viewport.width));
  canvas.height = Math.min(1754, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;

  // Crop top emblem band on page 1 if tall, otherwise preserve full page visual reference
  const isFirstPage = pageNumber === 1;
  let outCanvas = canvas;
  if (isFirstPage) {
    const crop = document.createElement('canvas');
    crop.width = canvas.width;
    crop.height = Math.round(canvas.height * 0.24);
    const cropCtx = crop.getContext('2d');
    if (cropCtx) {
      cropCtx.drawImage(canvas, 0, 0, canvas.width, crop.height, 0, 0, crop.width, crop.height);
      outCanvas = crop;
    }
  }

  const dataUrl = outCanvas.toDataURL('image/png');
  return {
    id: `pdf-asset-p${pageNumber}`,
    path: `pdf-page-${pageNumber}.png`,
    name: isFirstPage ? `page-1-emblem-header.png` : `page-${pageNumber}-visual.png`,
    mimeType: 'image/png',
    sizeBytes: Math.round((dataUrl.length * 3) / 4),
    dataUrl,
    pageNumber,
    kind: isFirstPage ? 'emblem_or_logo' : 'chart_or_infographic',
    category: isFirstPage ? 'LOGO_SEAL' : 'TOPIC_VISUAL',
    locked: isFirstPage,
    action: 'keep_original',
    widthPx: outCanvas.width,
    heightPx: outCanvas.height,
    aspectRatio: isFirstPage ? '16:9' : '3:4',
    description: isFirstPage
      ? 'Extracted top visual header / institutional emblem band from page 1 (hard-locked).'
      : `Extracted original visual snapshot from page ${pageNumber}.`,
  };
}

/** Renders a full PDF page snapshot as a crisp PNG for the Snip tool and Keep Whole Original Page mode */
async function renderPdfPageSnapshot(
  page: pdfjsLib.PDFPageProxy,
  pageNumber: number
): Promise<PdfPageSnapshot | null> {
  const viewport = page.getViewport({ scale: 1.35 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(1150, Math.round(viewport.width));
  canvas.height = Math.min(1620, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return {
    pageNumber,
    dataUrl: canvas.toDataURL('image/png'),
    widthPx: canvas.width,
    heightPx: canvas.height,
    keepOriginalPage: false,
  };
}

export async function parsePdfTemplateFile(file: File): Promise<TemplateDocument> {
  const buffer = await file.arrayBuffer();
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/password/i.test(msg)) {
      throw new Error('This PDF is password-protected. Please remove the password and upload it again.');
    }
    throw new Error('Unable to parse PDF file. It may be corrupted or unsupported.');
  }

  const units: TextUnit[] = [];
  const tables: TableSummary[] = [];
  const assets: VisualAsset[] = [];
  const pdfPages: PdfPageSnapshot[] = [];
  const headerSet = new Set<string>();
  const footerSet = new Set<string>();
  let unitCounter = 1;
  let tableCounter = 1;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const items: PositionedTextItem[] = [];
    for (const raw of textContent.items) {
      if (!('str' in raw)) continue;
      const fontSize = Math.max(6, Math.hypot(raw.transform[0], raw.transform[1]) || raw.height || 11);
      items.push({
        str: raw.str,
        x: raw.transform[4],
        y: raw.transform[5],
        fontSize,
        fontName: raw.fontName || '',
        width: raw.width || 0,
      });
    }

    const lines = groupIntoLines(items);
    const pageHeight = viewport.height;

    const avgBodyFont =
      lines.reduce((sum, l) => sum + l.avgFontSize, 0) / Math.max(1, lines.length);

    let activeTableId: string | undefined;
    let activeTableRow = 0;
    let activeTableCols = 0;

    for (const line of lines) {
      const isTopMargin = line.y > pageHeight * 0.93;
      const isBottomMargin = line.y < pageHeight * 0.06;

      if (isTopMargin && pageNum > 1 && line.text.length <= 120) {
        headerSet.add(line.text);
        continue;
      }
      if (isBottomMargin && line.text.length <= 120) {
        if (!/^\d+$/.test(line.text.trim())) footerSet.add(line.text);
        continue;
      }

      if (line.text.includes('  |  ')) {
        const cols = line.text.split('  |  ').map((c) => c.trim()).filter(Boolean);
        if (!activeTableId) {
          activeTableId = `pdf-tbl-${tableCounter++}`;
          activeTableRow = 0;
          activeTableCols = cols.length;
        } else {
          activeTableCols = Math.max(activeTableCols, cols.length);
        }
        cols.forEach((cellText, colIndex) => {
          units.push({
            id: `pdf-u${unitCounter++}`,
            sourceFile: `pdf-page-${pageNum}`,
            pageNumber: pageNum,
            sectionId: 'sec-pending',
            kind: 'table_cell',
            text: cellText,
            wordCount: countWords(cellText),
            scriptHint: detectScriptHint(cellText),
            tableId: activeTableId,
            rowIndex: activeTableRow,
            colIndex,
            style: { fontSizePt: Math.round(line.avgFontSize), bold: activeTableRow === 0 },
          });
        });
        activeTableRow += 1;
        continue;
      } else if (activeTableId) {
        tables.push({
          id: activeTableId,
          sourceFile: `pdf-page-${pageNum}`,
          pageNumber: pageNum,
          rows: activeTableRow,
          cols: activeTableCols,
        });
        activeTableId = undefined;
      }

      const isHeading =
        line.avgFontSize >= avgBodyFont * 1.18 ||
        /^(CHAPTER|SECTION|APPENDIX|ABSTRACT|REFERENCES|CERTIFICATE|DECLARATION|ACKNOWLEDGEMENT)\b/i.test(
          line.text
        );

      units.push({
        id: `pdf-u${unitCounter++}`,
        sourceFile: `pdf-page-${pageNum}`,
        pageNumber: pageNum,
        sectionId: 'sec-pending',
        kind: isHeading ? 'heading' : /^(Figure|Fig\.|Table|Chart)\s+\d+/i.test(line.text) ? 'caption' : 'paragraph',
        headingLevel: isHeading ? (line.avgFontSize >= avgBodyFont * 1.38 ? 1 : 2) : undefined,
        text: line.text,
        wordCount: countWords(line.text),
        scriptHint: detectScriptHint(line.text),
        style: {
          fontSizePt: Math.round(line.avgFontSize),
          bold: isHeading,
        },
      });
    }

    if (activeTableId) {
      tables.push({
        id: activeTableId,
        sourceFile: `pdf-page-${pageNum}`,
        pageNumber: pageNum,
        rows: activeTableRow,
        cols: activeTableCols,
      });
    }

    // Extract visual assets from up to first 12 pages to avoid exhausting browser memory
    if (assets.length < 10 && pageNum <= 12) {
      const visual = await extractPageVisualSnapshot(page, pageNum);
      if (visual) assets.push(visual);
    }

    // Store crisp PNG page snapshots (up to 16 pages) so users can snip emblems or keep whole pages verbatim
    if (pageNum <= 16) {
      const snapshot = await renderPdfPageSnapshot(page, pageNum);
      if (snapshot) pdfPages.push(snapshot);
    }
  }

  // Add parsed headers/footers as locked-capable units
  Array.from(headerSet).slice(0, 4).forEach((hdr, idx) => {
    units.push({
      id: `pdf-hdr-${idx + 1}`,
      sourceFile: 'pdf-header',
      pageNumber: 1,
      sectionId: 'sec-header-footer',
      kind: 'header',
      text: hdr,
      wordCount: countWords(hdr),
      scriptHint: detectScriptHint(hdr),
    });
  });

  Array.from(footerSet).slice(0, 4).forEach((ftr, idx) => {
    units.push({
      id: `pdf-ftr-${idx + 1}`,
      sourceFile: 'pdf-footer',
      pageNumber: 1,
      sectionId: 'sec-header-footer',
      kind: 'footer',
      text: ftr,
      wordCount: countWords(ftr),
      scriptHint: detectScriptHint(ftr),
    });
  });

  if (units.length === 0) {
    throw new Error(
      'No selectable text was found in this PDF. It may be a scanned image-only PDF. Please upload the original .docx file for lossless editing.'
    );
  }

  const sections = buildSectionsFromUnits(units);

  return {
    id: `tpl-${Date.now()}`,
    fileName: file.name,
    format: 'pdf',
    fileSizeBytes: file.size,
    pageCount: pdf.numPages,
    units,
    sections,
    tables,
    assets,
    pdfPages,
    quickDetectedNames: extractQuickEntities(units),
    headerPreview: Array.from(headerSet).slice(0, 6),
    footerPreview: Array.from(footerSet).slice(0, 6),
    uploadedAt: new Date().toISOString(),
  };
}
