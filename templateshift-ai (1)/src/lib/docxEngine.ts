import JSZip from 'jszip';
import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  TemplateDocument,
  TextUnit,
  VisualAsset,
} from '../types/workspace';
import {
  extractQuickEntities,
  parseWordXmlPart,
  patchWordXmlInPlace,
} from './docxXml';
import { buildSectionsFromUnits } from './sectionBuilder';
import { buildSvgMarkupString } from './svgChartRenderer';
import {
  classifyVisualAsset,
  ensurePngDataUrl,
  getImageNaturalSize,
  pickClosestAspectRatio,
  rasterizeSvgToPngDataUrl,
} from './visualUtils';

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  return uint8ArrayToBase64(new Uint8Array(buffer));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  return { mime: match[1], bytes: base64ToUint8Array(match[2]) };
}

function inferMimeType(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'svg':
      return 'image/svg+xml';
    case 'bmp':
      return 'image/bmp';
    case 'webp':
      return 'image/webp';
    case 'emf':
      return 'image/x-emf';
    case 'wmf':
      return 'image/x-wmf';
    default:
      return 'application/octet-stream';
  }
}

export async function parseDocxTemplateFile(file: File | Blob, fileName: string): Promise<TemplateDocument> {
  const buffer = await file.arrayBuffer();
  return parseDocxArrayBuffer(buffer, fileName);
}

export async function parseDocxArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  isSample = false
): Promise<TemplateDocument> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('This .docx file appears corrupted or password-protected and cannot be opened.');
  }

  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('Invalid .docx archive: missing word/document.xml.');
  }

  const rawXmlEntries: Record<string, string> = {};
  const documentXml = await docEntry.async('string');
  rawXmlEntries['word/document.xml'] = documentXml;

  const docParsed = parseWordXmlPart(documentXml, 'word/document.xml', 'document', 'doc');

  // Parse headers and footers for optional topic title updates (never alter locked institution names)
  const headerFooterPaths = Object.keys(zip.files)
    .filter((p) => /^word\/(header|footer)\d*\.xml$/i.test(p))
    .sort();

  const headerUnits: TextUnit[] = [];
  const footerUnits: TextUnit[] = [];
  const headerPreview: string[] = [];
  const footerPreview: string[] = [];

  for (let i = 0; i < headerFooterPaths.length; i++) {
    const path = headerFooterPaths[i];
    const xml = await zip.file(path)!.async('string');
    rawXmlEntries[path] = xml;
    const isHeader = /\/header/i.test(path);
    const parsed = parseWordXmlPart(
      xml,
      path,
      isHeader ? 'header' : 'footer',
      isHeader ? `hdr${i + 1}` : `ftr${i + 1}`
    );
    if (isHeader) {
      headerUnits.push(...parsed.units);
      for (const u of parsed.units) headerPreview.push(u.text);
    } else {
      footerUnits.push(...parsed.units);
      for (const u of parsed.units) footerPreview.push(u.text);
    }
  }

  const allUnits = [...docParsed.units, ...headerUnits, ...footerUnits];
  const sections = buildSectionsFromUnits(allUnits);

  // Extract media inventory (never modified during export unless user explicitly replaces an asset)
  const mediaPaths = Object.keys(zip.files)
    .filter((p) => p.startsWith('word/media/') && !zip.files[p].dir)
    .sort();

  const assets: VisualAsset[] = [];
  for (let i = 0; i < mediaPaths.length; i++) {
    const path = mediaPaths[i];
    const entry = zip.file(path)!;
    const bytes = await entry.async('uint8array');
    const mimeType = inferMimeType(path);
    const canPreview = mimeType.startsWith('image/') && !mimeType.includes('emf') && !mimeType.includes('wmf');
    const base64 = canPreview ? uint8ArrayToBase64(bytes) : '';
    const dataUrl = canPreview ? `data:${mimeType};base64,${base64}` : '';
    const classified = classifyVisualAsset(path, i, 1);
    const dims = dataUrl ? await getImageNaturalSize(dataUrl) : null;
    const aspectRatio = pickClosestAspectRatio(dims?.width, dims?.height);

    assets.push({
      id: `asset-${i + 1}`,
      path,
      name: path.split('/').pop() || path,
      mimeType,
      sizeBytes: bytes.byteLength,
      dataUrl,
      pageNumber: classified.category === 'LOGO_SEAL' ? 1 : 2,
      kind: classified.kind,
      category: classified.category,
      locked: classified.locked,
      action: 'keep_original',
      widthPx: dims?.width,
      heightPx: dims?.height,
      aspectRatio,
      description:
        classified.category === 'LOGO_SEAL'
          ? 'Institutional emblem / crest (preserved untouched byte-for-byte).'
          : classified.category === 'OFFICIAL_SCAN'
          ? 'Official signature / certificate scan (preserved untouched unless replaced by you).'
          : `Original image from ${path.split('/').pop() || path} (preserved untouched byte-for-byte).`,
    });
  }

  return {
    id: `tpl-${Date.now()}`,
    fileName,
    format: 'docx',
    fileSizeBytes: buffer.byteLength,
    pageCount: docParsed.estimatedPages,
    units: allUnits,
    sections,
    tables: docParsed.tables,
    assets,
    rawXmlEntries,
    originalDocxBase64: arrayBufferToBase64(buffer),
    quickDetectedNames: extractQuickEntities(allUnits),
    headerPreview: headerPreview.slice(0, 6),
    footerPreview: footerPreview.slice(0, 6),
    isSample,
    uploadedAt: new Date().toISOString(),
  };
}

/**
 * Lossless in-place DOCX exporter:
 * Loads the original ZIP archive untouched, patches ONLY the XML `<w:t>` nodes inside
 * `word/document.xml` (and header/footer XML only if units changed), and copies every
 * other entry (`word/media/*`, `styles.xml`, `theme/*`, `settings.xml`, `fontTable.xml`,
 * `numbering.xml`, margins, page sizes, borders, drawings) byte-for-byte intact.
 */
export async function exportLosslessDocxBlob(
  template: TemplateDocument,
  rewrittenTexts: Record<string, string>,
  options?: { replaceHeaderFooter?: boolean }
): Promise<Blob> {
  if (!template.originalDocxBase64 || !template.rawXmlEntries) {
    throw new Error('Original DOCX binary data is unavailable for lossless export.');
  }

  const originalBytes = base64ToUint8Array(template.originalDocxBase64);
  const zip = await JSZip.loadAsync(originalBytes);

  const unitsByFile = new Map<string, TextUnit[]>();
  for (const unit of template.units) {
    if (!unit.sourceFile.endsWith('.xml')) continue;
    const isHeaderFooter = unit.kind === 'header' || unit.kind === 'footer';
    if (isHeaderFooter && options?.replaceHeaderFooter === false) continue;
    const list = unitsByFile.get(unit.sourceFile) ?? [];
    list.push(unit);
    unitsByFile.set(unit.sourceFile, list);
  }

  for (const [xmlPath, fileUnits] of unitsByFile.entries()) {
    const rawXml = template.rawXmlEntries[xmlPath];
    if (!rawXml) continue;
    const patchedXml = patchWordXmlInPlace(rawXml, fileUnits, rewrittenTexts);
    if (patchedXml !== rawXml) {
      zip.file(xmlPath, patchedXml);
    }
  }

  // Strict original-asset preservation:
  // Every word/media/* emblem, logo, image, and scan stays untouched byte-for-byte
  // unless the user manually uploads their own replacement file.
  for (const asset of template.assets) {
    if (!asset.path.startsWith('word/media/')) continue;
    if (asset.category === 'LOGO_SEAL') continue;

    if (asset.action === 'upload_replacement' && asset.replacementDataUrl) {
      try {
        const safeUrl = await ensurePngDataUrl(asset.replacementDataUrl);
        const { bytes } = dataUrlToUint8Array(safeUrl);
        zip.file(asset.path, bytes);
      } catch {
        // Keep original asset untouched rather than aborting export
      }
    }
  }

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

/**
 * Rebuilt DOCX exporter for PDF templates using the `docx` npm library.
 * Re-embeds extracted emblems, logos, headers, footers, tables, and preserved names/blocks.
 */
export async function exportRebuiltDocxFromPdfBlob(
  template: TemplateDocument,
  rewrittenTexts: Record<string, string>,
  newTopicTitle: string
): Promise<Blob> {
  const children: Array<Paragraph | Table> = [];

  // Re-embed primary emblem/logo assets at top if available
  const emblemAssets = template.assets.filter(
    (a) => (a.kind === 'emblem_or_logo' || a.pageNumber === 1) && (a.replacementDataUrl || a.dataUrl)
  );
  for (const asset of emblemAssets.slice(0, 2)) {
    try {
      const url = asset.replacementDataUrl || asset.dataUrl;
      const { bytes, mime } = dataUrlToUint8Array(url);
      if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/gif') {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 180 },
            children: [
              new ImageRun({
                data: bytes,
                transformation: { width: 92, height: 92 },
                type: mime === 'image/jpeg' ? 'jpg' : mime === 'image/gif' ? 'gif' : 'png',
              }),
            ],
          })
        );
      }
    } catch {
      // Skip non-embeddable image gracefully
    }
  }

  // Group units in document order, respecting PDF pages marked "Keep Whole Original Page"
  const keptPagesMap = new Map(
    (template.pdfPages ?? [])
      .filter((p) => p.keepOriginalPage && p.dataUrl)
      .map((p) => [p.pageNumber, p])
  );
  const embeddedKeptPages = new Set<number>();

  const bodyUnits = template.units.filter((u) => u.kind !== 'header' && u.kind !== 'footer');
  let i = 0;

  while (i < bodyUnits.length) {
    const unit = bodyUnits[i];

    // If this PDF page is frozen as "Keep Whole Original Page", embed the verbatim original PNG once and skip rewriting its text
    const keptSnapshot = keptPagesMap.get(unit.pageNumber);
    if (keptSnapshot) {
      if (!embeddedKeptPages.has(unit.pageNumber)) {
        embeddedKeptPages.add(unit.pageNumber);
        try {
          const safeUrl = await ensurePngDataUrl(keptSnapshot.dataUrl, keptSnapshot.widthPx, keptSnapshot.heightPx);
          const { bytes, mime } = dataUrlToUint8Array(safeUrl);
          const maxW = 500;
          const ratio = keptSnapshot.widthPx > 0 ? keptSnapshot.heightPx / keptSnapshot.widthPx : 1.414;
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 120 },
              children: [
                new ImageRun({
                  data: bytes,
                  transformation: { width: maxW, height: Math.min(720, Math.round(maxW * ratio)) },
                  type: mime === 'image/jpeg' ? 'jpg' : 'png',
                }),
              ],
            })
          );
        } catch {
          // Fallback to original text if image embedding fails
        }
      }
      i += 1;
      continue;
    }

    if (unit.kind === 'table_cell' && unit.tableId) {
      const tableId = unit.tableId;
      const tableCells: TextUnit[] = [];
      while (i < bodyUnits.length && bodyUnits[i].tableId === tableId) {
        tableCells.push(bodyUnits[i]);
        i += 1;
      }

      const rowMap = new Map<number, TextUnit[]>();
      for (const cell of tableCells) {
        const r = cell.rowIndex ?? 0;
        const arr = rowMap.get(r) ?? [];
        arr.push(cell);
        rowMap.set(r, arr);
      }

      const rows = Array.from(rowMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, cells]) => {
          const sortedCells = cells.sort((a, b) => (a.colIndex ?? 0) - (b.colIndex ?? 0));
          return new TableRow({
            children: sortedCells.map((c) => {
              const value = !c.locked && rewrittenTexts[c.id] ? rewrittenTexts[c.id] : c.text;
              return new TableCell({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: value,
                        bold: Boolean(c.style?.bold || c.rowIndex === 0),
                        font: 'Noto Sans',
                        size: 20,
                      }),
                    ],
                  }),
                ],
              });
            }),
          });
        });

      if (rows.length > 0) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          })
        );
        children.push(new Paragraph({ text: '', spacing: { after: 140 } }));
      }
      continue;
    }

    const value = !unit.locked && rewrittenTexts[unit.id] ? rewrittenTexts[unit.id] : unit.text;
    const alignMap = {
      left: AlignmentType.LEFT,
      center: AlignmentType.CENTER,
      right: AlignmentType.RIGHT,
      justify: AlignmentType.JUSTIFIED,
    } as const;

    children.push(
      new Paragraph({
        heading:
          unit.kind === 'heading'
            ? unit.headingLevel === 1
              ? HeadingLevel.HEADING_1
              : unit.headingLevel === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3
            : undefined,
        alignment: unit.style?.alignment ? alignMap[unit.style.alignment] : AlignmentType.LEFT,
        spacing: {
          before: unit.kind === 'heading' ? 220 : 80,
          after: unit.kind === 'heading' ? 100 : 120,
        },
        children: [
          new TextRun({
            text: value,
            bold: Boolean(unit.style?.bold || unit.kind === 'heading'),
            italics: Boolean(unit.style?.italic || unit.kind === 'caption'),
            font: 'Noto Sans',
            size: unit.kind === 'heading' ? 28 : Math.round((unit.style?.fontSizePt ?? 11) * 2),
          }),
        ],
      })
    );
    i += 1;
  }

  // Embed any snipped PDF graphics or user-uploaded replacement images
  const extraOriginalVisuals = template.assets.filter(
    (a) =>
      (a.isSnippedFromPdf && a.dataUrl && !embeddedKeptPages.has(a.pageNumber)) ||
      (a.action === 'upload_replacement' && a.replacementDataUrl)
  );
  for (const asset of extraOriginalVisuals) {
    try {
      const rawUrl = asset.replacementDataUrl || asset.dataUrl;
      if (!rawUrl) continue;
      const dataUrl = await ensurePngDataUrl(rawUrl, asset.widthPx || 900, asset.heightPx || 600);
      const { bytes, mime } = dataUrlToUint8Array(dataUrl);
      const maxW = Math.min(460, asset.widthPx || 420);
      const ratio = asset.widthPx && asset.heightPx ? asset.heightPx / asset.widthPx : 0.65;
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 160, after: 60 },
          children: [
            new ImageRun({
              data: bytes,
              transformation: { width: maxW, height: Math.round(maxW * ratio) },
              type: mime === 'image/jpeg' ? 'jpg' : 'png',
            }),
          ],
        })
      );
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 140 },
          children: [
            new TextRun({
              text: asset.name,
              italics: true,
              font: 'Noto Sans',
              size: 18,
              color: '475569',
            }),
          ],
        })
      );
    } catch {
      // Skip non-embeddable asset gracefully
    }
  }

  // Embed lightweight local SVG flowcharts attached to sections (rasterized locally via canvas — zero API calls)
  for (const sec of template.sections) {
    if (!sec.chartSpec) continue;
    try {
      const svgMarkup = buildSvgMarkupString(sec.chartSpec);
      const pngUrl = await rasterizeSvgToPngDataUrl(svgMarkup, 1020, 460);
      const { bytes } = dataUrlToUint8Array(pngUrl);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 180, after: 60 },
          children: [
            new ImageRun({
              data: bytes,
              transformation: { width: 480, height: 220 },
              type: 'png',
            }),
          ],
        })
      );
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 160 },
          children: [
            new TextRun({
              text: sec.chartSpec.title,
              italics: true,
              font: 'Noto Sans',
              size: 18,
              color: '475569',
            }),
          ],
        })
      );
    } catch {
      // Skip if canvas unavailable (e.g., Node test runner)
    }
  }

  const headerText = template.headerPreview[0] || newTopicTitle;
  const footerText = template.footerPreview[0] || 'TemplateShift AI · Rebuilt A4 Document';

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4 twips
            margin: { top: 1440, right: 1200, bottom: 1440, left: 1200 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: headerText, size: 18, color: '64748B', font: 'Noto Sans' })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: footerText, size: 18, color: '64748B', font: 'Noto Sans' })],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}
