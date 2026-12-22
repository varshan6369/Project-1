import type { TableSummary, TextUnit, UnitKind } from '../types/workspace';

export function escapeXmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function unescapeXmlText(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#xA;', '\n')
    .replaceAll('&#10;', '\n')
    .replaceAll('&#x9;', '\t')
    .replaceAll('&#9;', '\t')
    .replaceAll('&amp;', '&');
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

/** Detect non-Latin script hints so multilingual rewriting preserves original language */
export function detectScriptHint(text: string): string | undefined {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'Tamil';
  if (/[\u0900-\u097F]/.test(text)) return 'Hindi/Devanagari';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'Telugu';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'Malayalam';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'Kannada';
  if (/[\u0600-\u06FF]/.test(text)) return 'Arabic';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'Chinese';
  return undefined;
}

interface RawRunSpan {
  tOpenStart: number;
  tOpenEnd: number;
  tCloseStart: number;
  tCloseEnd: number;
  originalText: string;
  hasXmlSpacePreserve: boolean;
}

interface ParagraphScanResult {
  start: number;
  end: number;
  inner: string;
  runs: RawRunSpan[];
  fullText: string;
  isHeading: boolean;
  headingLevel?: number;
  isListItem: boolean;
  isBold: boolean;
  isItalic: boolean;
  fontSizePt?: number;
  fontFamily?: string;
  alignment?: 'left' | 'center' | 'right' | 'justify';
}

function findMatchingTagEnd(xml: string, startIndex: number, tagName: string): number {
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  let depth = 0;
  let pos = startIndex;

  while (pos < xml.length) {
    const nextOpen = xml.indexOf(openToken, pos);
    const nextClose = xml.indexOf(closeToken, pos);

    if (nextClose === -1) return -1;

    if (nextOpen !== -1 && nextOpen < nextClose) {
      const charAfter = xml[nextOpen + openToken.length];
      if (charAfter === ' ' || charAfter === '>' || charAfter === '/' || charAfter === '\t' || charAfter === '\n' || charAfter === '\r') {
        const tagEnd = xml.indexOf('>', nextOpen);
        if (tagEnd === -1) return -1;
        const isSelfClosing = xml[tagEnd - 1] === '/';
        if (!isSelfClosing) {
          depth += 1;
        }
        pos = tagEnd + 1;
        continue;
      }
      pos = nextOpen + openToken.length;
      continue;
    }

    depth -= 1;
    pos = nextClose + closeToken.length;
    if (depth === 0) {
      return pos;
    }
  }
  return -1;
}

function parseParagraphMetadata(pXml: string) {
  const pStyleMatch = pXml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/);
  const styleVal = pStyleMatch ? pStyleMatch[1] : '';
  const outlineMatch = pXml.match(/<w:outlineLvl\b[^>]*w:val="(\d+)"/);
  const isListItem = /<w:numPr\b/.test(pXml);
  const jcMatch = pXml.match(/<w:jc\b[^>]*w:val="([^"]+)"/);
  const isBold = /<w:b(?:\s+w:val="(?:1|true)")?\s*\/>/.test(pXml);
  const isItalic = /<w:i(?:\s+w:val="(?:1|true)")?\s*\/>/.test(pXml);
  const szMatch = pXml.match(/<w:sz\b[^>]*w:val="(\d+)"/);
  const fontMatch = pXml.match(/<w:rFonts\b[^>]*w:ascii="([^"]+)"/);

  let isHeading = false;
  let headingLevel: number | undefined;

  const headingStyleMatch = styleVal.match(/Heading\s*([1-6])/i) || styleVal.match(/^H([1-6])$/i);
  if (headingStyleMatch) {
    isHeading = true;
    headingLevel = Number(headingStyleMatch[1]);
  } else if (/^(Title|Subtitle|ChapterTitle)$/i.test(styleVal)) {
    isHeading = true;
    headingLevel = 1;
  } else if (outlineMatch) {
    isHeading = true;
    headingLevel = Math.min(6, Number(outlineMatch[1]) + 1);
  }

  let alignment: 'left' | 'center' | 'right' | 'justify' | undefined;
  if (jcMatch) {
    const val = jcMatch[1].toLowerCase();
    if (val === 'center') alignment = 'center';
    else if (val === 'right' || val === 'end') alignment = 'right';
    else if (val === 'both' || val === 'distribute') alignment = 'justify';
    else alignment = 'left';
  }

  return {
    isHeading,
    headingLevel,
    isListItem,
    isBold,
    isItalic,
    fontSizePt: szMatch ? Number(szMatch[1]) / 2 : undefined,
    fontFamily: fontMatch ? fontMatch[1] : undefined,
    alignment,
  };
}

function extractTextRunsFromParagraph(pXml: string, paragraphOffset: number): RawRunSpan[] {
  const runs: RawRunSpan[] = [];
  const tRegex = /<w:t(?:\s[^>]*)?>/g;
  let match: RegExpExecArray | null;

  while ((match = tRegex.exec(pXml)) !== null) {
    const tOpenStartLocal = match.index;
    const openTag = match[0];
    if (openTag.endsWith('/>')) continue;
    const tOpenEndLocal = tOpenStartLocal + openTag.length;
    const closeIdxLocal = pXml.indexOf('</w:t>', tOpenEndLocal);
    if (closeIdxLocal === -1) break;

    const rawText = pXml.slice(tOpenEndLocal, closeIdxLocal);
    runs.push({
      tOpenStart: paragraphOffset + tOpenStartLocal,
      tOpenEnd: paragraphOffset + tOpenEndLocal,
      tCloseStart: paragraphOffset + closeIdxLocal,
      tCloseEnd: paragraphOffset + closeIdxLocal + '</w:t>'.length,
      originalText: unescapeXmlText(rawText),
      hasXmlSpacePreserve: /xml:space="preserve"/.test(openTag),
    });

    tRegex.lastIndex = closeIdxLocal + '</w:t>'.length;
  }

  return runs;
}

function scanParagraphsInRange(
  xml: string,
  rangeStart: number,
  rangeEnd: number
): ParagraphScanResult[] {
  const results: ParagraphScanResult[] = [];
  let pos = rangeStart;

  while (pos < rangeEnd) {
    const pOpenIdx = xml.indexOf('<w:p', pos);
    if (pOpenIdx === -1 || pOpenIdx >= rangeEnd) break;

    const nextChar = xml[pOpenIdx + 4];
    if (nextChar !== ' ' && nextChar !== '>' && nextChar !== '/' && nextChar !== '\t' && nextChar !== '\n' && nextChar !== '\r') {
      pos = pOpenIdx + 4;
      continue;
    }

    const openTagEnd = xml.indexOf('>', pOpenIdx);
    if (openTagEnd === -1 || openTagEnd >= rangeEnd) break;

    if (xml[openTagEnd - 1] === '/') {
      pos = openTagEnd + 1;
      continue;
    }

    const pEnd = findMatchingTagEnd(xml, pOpenIdx, 'w:p');
    if (pEnd === -1 || pEnd > rangeEnd) break;

    const inner = xml.slice(pOpenIdx, pEnd);
    const runs = extractTextRunsFromParagraph(inner, pOpenIdx);
    const fullText = runs.map((r) => r.originalText).join('');
    const meta = parseParagraphMetadata(inner);

    results.push({
      start: pOpenIdx,
      end: pEnd,
      inner,
      runs,
      fullText,
      ...meta,
    });

    pos = pEnd;
  }

  return results;
}

interface TableScan {
  id: string;
  start: number;
  end: number;
  rows: number;
  cols: number;
  cellRanges: Array<{ rowIndex: number; colIndex: number; start: number; end: number }>;
}

function scanTopLevelTables(xml: string): TableScan[] {
  const tables: TableScan[] = [];
  let pos = 0;
  let tableCounter = 1;

  while (pos < xml.length) {
    const tblStart = xml.indexOf('<w:tbl', pos);
    if (tblStart === -1) break;
    const ch = xml[tblStart + 6];
    if (ch !== ' ' && ch !== '>' && ch !== '\n' && ch !== '\r' && ch !== '\t') {
      pos = tblStart + 6;
      continue;
    }
    const tblEnd = findMatchingTagEnd(xml, tblStart, 'w:tbl');
    if (tblEnd === -1) break;

    const cellRanges: Array<{ rowIndex: number; colIndex: number; start: number; end: number }> = [];
    let rowPos = tblStart;
    let rowIndex = 0;
    let maxCols = 0;

    while (rowPos < tblEnd) {
      const trStart = xml.indexOf('<w:tr', rowPos);
      if (trStart === -1 || trStart >= tblEnd) break;
      const trCh = xml[trStart + 5];
      if (trCh !== ' ' && trCh !== '>' && trCh !== '\n' && trCh !== '\r' && trCh !== '\t') {
        rowPos = trStart + 5;
        continue;
      }
      const trEnd = findMatchingTagEnd(xml, trStart, 'w:tr');
      if (trEnd === -1 || trEnd > tblEnd) break;

      let tcPos = trStart;
      let colIndex = 0;
      while (tcPos < trEnd) {
        const tcStart = xml.indexOf('<w:tc', tcPos);
        if (tcStart === -1 || tcStart >= trEnd) break;
        const tcCh = xml[tcStart + 5];
        if (tcCh !== ' ' && tcCh !== '>' && tcCh !== '\n' && tcCh !== '\r' && tcCh !== '\t') {
          tcPos = tcStart + 5;
          continue;
        }
        const tcEnd = findMatchingTagEnd(xml, tcStart, 'w:tc');
        if (tcEnd === -1 || tcEnd > trEnd) break;

        cellRanges.push({ rowIndex, colIndex, start: tcStart, end: tcEnd });
        colIndex += 1;
        tcPos = tcEnd;
      }

      if (colIndex > maxCols) maxCols = colIndex;
      rowIndex += 1;
      rowPos = trEnd;
    }

    tables.push({
      id: `tbl-${tableCounter}`,
      start: tblStart,
      end: tblEnd,
      rows: rowIndex,
      cols: maxCols,
      cellRanges,
    });
    tableCounter += 1;
    pos = tblEnd;
  }

  return tables;
}

export interface ParsedXmlPart {
  units: TextUnit[];
  tables: TableSummary[];
  estimatedPages: number;
}

export function parseWordXmlPart(
  xml: string,
  sourceFile: string,
  role: 'document' | 'header' | 'footer',
  idPrefix: string
): ParsedXmlPart {
  const units: TextUnit[] = [];
  const tables: TableSummary[] = [];

  // Estimate page breaks from explicit <w:br w:type="page"/> or <w:lastRenderedPageBreak/>
  const pageBreakRegex = /<w:br\b[^>]*w:type="page"[^>]*\/?>|<w:lastRenderedPageBreak\b[^>]*\/?>/g;
  const breakOffsets: number[] = [];
  let brMatch: RegExpExecArray | null;
  while ((brMatch = pageBreakRegex.exec(xml)) !== null) {
    breakOffsets.push(brMatch.index);
  }

  const getPageAt = (offset: number): number => {
    if (role !== 'document') return 1;
    let page = 1;
    for (const bo of breakOffsets) {
      if (offset >= bo) page += 1;
      else break;
    }
    return page;
  };

  const scannedTables = role === 'document' ? scanTopLevelTables(xml) : [];
  let unitIdx = 1;

  // Map table intervals so paragraphs outside tables stay ordered cleanly
  const segments: Array<
    | { type: 'range'; start: number; end: number }
    | { type: 'table'; table: TableScan }
  > = [];

  let cursor = 0;
  for (const tbl of scannedTables) {
    if (tbl.start > cursor) {
      segments.push({ type: 'range', start: cursor, end: tbl.start });
    }
    segments.push({ type: 'table', table: tbl });
    cursor = tbl.end;
  }
  if (cursor < xml.length) {
    segments.push({ type: 'range', start: cursor, end: xml.length });
  }

  for (const seg of segments) {
    if (seg.type === 'range') {
      const paragraphs = scanParagraphsInRange(xml, seg.start, seg.end);
      for (const p of paragraphs) {
        const trimmed = p.fullText.trim();
        if (!trimmed || p.runs.length === 0) continue;

        let kind: UnitKind = 'paragraph';
        if (role === 'header') kind = 'header';
        else if (role === 'footer') kind = 'footer';
        else if (p.isHeading) kind = 'heading';
        else if (/^(Figure|Fig\.|Table|Chart|Diagram|Plate)\s+\d+/i.test(trimmed)) kind = 'caption';
        else if (p.isListItem) kind = 'list_item';

        units.push({
          id: `${idPrefix}-u${unitIdx++}`,
          sourceFile,
          pageNumber: getPageAt(p.start),
          sectionId: role === 'document' ? 'sec-pending' : 'sec-header-footer',
          kind,
          headingLevel: p.headingLevel,
          text: p.fullText,
          wordCount: countWords(p.fullText),
          scriptHint: detectScriptHint(p.fullText),
          style: {
            bold: p.isBold,
            italic: p.isItalic,
            fontSizePt: p.fontSizePt,
            fontFamily: p.fontFamily,
            alignment: p.alignment,
          },
          xmlSpan: {
            paragraphStart: p.start,
            paragraphEnd: p.end,
            runs: p.runs,
          },
        });
      }
    } else {
      const tbl = seg.table;
      tables.push({
        id: `${idPrefix}-${tbl.id}`,
        sourceFile,
        pageNumber: getPageAt(tbl.start),
        rows: tbl.rows,
        cols: tbl.cols,
      });

      for (const cell of tbl.cellRanges) {
        const cellParagraphs = scanParagraphsInRange(xml, cell.start, cell.end);
        for (const p of cellParagraphs) {
          const trimmed = p.fullText.trim();
          if (!trimmed || p.runs.length === 0) continue;

          units.push({
            id: `${idPrefix}-u${unitIdx++}`,
            sourceFile,
            pageNumber: getPageAt(p.start),
            sectionId: 'sec-pending',
            kind: 'table_cell',
            text: p.fullText,
            wordCount: countWords(p.fullText),
            scriptHint: detectScriptHint(p.fullText),
            tableId: `${idPrefix}-${tbl.id}`,
            rowIndex: cell.rowIndex,
            colIndex: cell.colIndex,
            style: {
              bold: p.isBold,
              italic: p.isItalic,
              fontSizePt: p.fontSizePt,
              fontFamily: p.fontFamily,
              alignment: p.alignment,
            },
            xmlSpan: {
              paragraphStart: p.start,
              paragraphEnd: p.end,
              runs: p.runs,
            },
          });
        }
      }
    }
  }

  const totalWords = units.reduce((sum, u) => sum + u.wordCount, 0);
  const estimatedFromBreaks = breakOffsets.length + 1;
  const estimatedFromWords = Math.max(1, Math.ceil(totalWords / 320));
  const estimatedPages = role === 'document' ? Math.max(estimatedFromBreaks, estimatedFromWords) : 1;

  return { units, tables, estimatedPages };
}

/**
 * Applies rewritten text directly back into the existing XML `<w:t>` nodes by character
 * offset, leaving `<w:pPr>`, `<w:rPr>`, namespaces, media references, tables, borders,
 * drawings, and every untouched byte 100% intact.
 *
 * For multi-run paragraphs, places the rewritten text into the first non-empty run
 * (so paragraph/run formatting stays intact) and clears subsequent runs—unless the
 * text length matches closely across runs separated by leading/trailing punctuation.
 */
export function patchWordXmlInPlace(
  originalXml: string,
  units: TextUnit[],
  rewrittenTexts: Record<string, string>
): string {
  interface ReplacementEdit {
    start: number;
    end: number;
    replacement: string;
  }

  const edits: ReplacementEdit[] = [];

  for (const unit of units) {
    if (!unit.xmlSpan || unit.locked) continue;
    const nextText = rewrittenTexts[unit.id];
    if (typeof nextText !== 'string' || nextText === unit.text) continue;

    const runs = unit.xmlSpan.runs;
    if (runs.length === 0) continue;

    // Pick the primary content run (first run with non-whitespace text, or first run)
    const primaryIdx = Math.max(
      0,
      runs.findIndex((r) => r.originalText.trim().length > 0)
    );

    // If paragraph has multiple runs and the user changed the text slightly (e.g., 1:1 run prefix/suffix),
    // try preserving leading/trailing whitespace safely using xml:space="preserve".
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i];
      const replacementRaw = i === primaryIdx ? nextText : '';
      const escaped = escapeXmlText(replacementRaw);
      const needsPreserve =
        replacementRaw.length > 0 &&
        (/^\s/.test(replacementRaw) || /\s$/.test(replacementRaw) || /  /.test(replacementRaw));

      if (needsPreserve && !run.hasXmlSpacePreserve) {
        const openTag = originalXml.slice(run.tOpenStart, run.tOpenEnd);
        const patchedOpenTag = openTag.replace(/^<w:t\b/, '<w:t xml:space="preserve"');
        edits.push({
          start: run.tOpenStart,
          end: run.tCloseStart,
          replacement: `${patchedOpenTag}${escaped}`,
        });
      } else {
        edits.push({
          start: run.tOpenEnd,
          end: run.tCloseStart,
          replacement: escaped,
        });
      }
    }
  }

  if (edits.length === 0) {
    return originalXml;
  }

  // Sort edits in reverse offset order so earlier indices stay valid
  edits.sort((a, b) => b.start - a.start);

  let patched = originalXml;
  let lastAppliedStart = Number.POSITIVE_INFINITY;
  for (const edit of edits) {
    // Guard against overlapping spans
    if (edit.end > lastAppliedStart) continue;
    patched = patched.slice(0, edit.start) + edit.replacement + patched.slice(edit.end);
    lastAppliedStart = edit.start;
  }

  return patched;
}

/** Quick heuristic detection of institutions & people names for instant template preview */
export function extractQuickEntities(units: TextUnit[]): string[] {
  const found = new Set<string>();
  const patterns = [
    /\b(?:University|Institute|College|Hospital|Medical Centre|School|Academy|Foundation|Council)\s+(?:of\s+)?[A-Z][A-Za-z&.,'\-\s]{2,55}/g,
    /\b(?:Dr\.|Prof\.|Mr\.|Mrs\.|Ms\.|Rev\.)\s+[A-Z][A-Za-z.\s]{2,36}/g,
    /\bDepartment of [A-Z][A-Za-z&\s]{2,45}/g,
  ];

  for (const u of units) {
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      const matches = u.text.match(pattern);
      if (matches) {
        for (const m of matches) {
          const clean = m.replace(/\s+/g, ' ').replace(/[.,;:\s]+$/, '').trim();
          if (clean.length >= 6 && clean.length <= 70) {
            found.add(clean);
          }
          if (found.size >= 18) return Array.from(found);
        }
      }
    }
  }

  return Array.from(found);
}
