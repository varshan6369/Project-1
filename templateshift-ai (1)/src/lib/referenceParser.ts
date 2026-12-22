import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ReferenceFile } from '../types/workspace';
import { countWords } from './docxXml';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function parseReferenceFile(file: File): Promise<ReferenceFile> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  let format: ReferenceFile['format'] = 'txt';
  let text = '';
  let pageCount = 1;

  if (ext === 'pdf') {
    format = 'pdf';
    const buffer = await file.arrayBuffer();
    let pdf: pdfjsLib.PDFDocumentProxy;
    try {
      pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/password/i.test(msg)) {
        throw new Error(`"${file.name}" is password-protected.`);
      }
      throw new Error(`Could not read PDF "${file.name}".`);
    }
    pageCount = pdf.numPages;
    const pages: string[] = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const pageText = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) pages.push(pageText);
    }
    text = pages.join('\n\n');
  } else if (ext === 'docx') {
    format = 'docx';
    const buffer = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer: buffer });
    text = res.value || '';
    pageCount = Math.max(1, Math.ceil(countWords(text) / 350));
  } else if (ext === 'md' || ext === 'txt') {
    format = ext === 'md' ? 'md' : 'txt';
    text = await file.text();
    pageCount = Math.max(1, Math.ceil(countWords(text) / 350));
  } else {
    throw new Error(`Unsupported file type ".${ext}". Please upload .pdf, .docx, .txt, or .md files.`);
  }

  return {
    id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    format,
    sizeBytes: file.size,
    wordCount: countWords(text),
    pageCount,
    text: text.trim(),
    isPrimaryCitationSource: true,
    extractedAt: new Date().toISOString(),
  };
}
