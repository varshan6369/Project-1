import type { TemplateSection, TextUnit } from '../types/workspace';

const SENSITIVE_APPROVAL_RE =
  /\b(institutional\s+ethics|ethics\s+committee|ethical\s+clearance|approval\s+certificate|bonafide\s+certificate|certificate\s+by\s+the\s+guide|declaration\s+by\s+the\s+candidate|signed\s+certificate|plagiarism\s+report)\b/i;

const PRIMARY_DATA_RE =
  /\b(chapter\s*(iv|4)\b|data\s+analysis|analysis\s+and\s+interpretation|results\s+and\s+discussion|demographic\s+characteristics|participant\s+responses|interview\s+transcripts|findings\s+of\s+the\s+study)\b/i;

const REFERENCES_RE = /^(references|bibliography|works\s+cited|literature\s+cited)\b/i;

const ABSTRACT_RE = /^(abstract|executive\s+summary|synopsis)\b/i;

const APPENDIX_TOOL_RE =
  /\b(appendix|annexure|questionnaire|interview\s+schedule|consent\s+form|informed\s+consent|research\s+tool|check\s*list|rating\s+scale)\b/i;

const CHAPTER_HEADING_RE = /^(chapter\s*[ivxlcdm\d]+|section\s*\d+|part\s*[ivxlcdm\d]+|\d+\.\s+[A-Z])/i;

function classifySection(
  title: string,
  units: TextUnit[]
): Pick<TemplateSection, 'kind' | 'sensitive' | 'sensitiveReason' | 'sensitiveAction'> {
  const combinedSample = `${title}\n${units.slice(0, 6).map((u) => u.text).join('\n')}`;
  const hasNonLatin = units.some((u) => Boolean(u.scriptHint));

  if (units.every((u) => u.kind === 'header' || u.kind === 'footer')) {
    return { kind: 'header_footer', sensitive: false };
  }

  if (SENSITIVE_APPROVAL_RE.test(title) || SENSITIVE_APPROVAL_RE.test(combinedSample)) {
    return {
      kind: 'certificate_or_approval',
      sensitive: true,
      sensitiveReason: 'Contains official approval, bonafide, declaration, or certificate text.',
      sensitiveAction: 'keep_original',
    };
  }

  if (REFERENCES_RE.test(title.trim())) {
    return { kind: 'references', sensitive: false };
  }

  if (ABSTRACT_RE.test(title.trim())) {
    return { kind: 'abstract', sensitive: false };
  }

  if (PRIMARY_DATA_RE.test(title) || PRIMARY_DATA_RE.test(combinedSample)) {
    return {
      kind: 'results_primary_data',
      sensitive: true,
      sensitiveReason: 'Contains primary study results or participant data. AI will preserve structure and insert editable placeholders.',
      sensitiveAction: 'replace_placeholder',
    };
  }

  if (APPENDIX_TOOL_RE.test(title) && hasNonLatin) {
    return { kind: 'appendix_multilingual', sensitive: false };
  }

  if (hasNonLatin) {
    return { kind: 'appendix_multilingual', sensitive: false };
  }

  if (APPENDIX_TOOL_RE.test(title)) {
    return { kind: 'appendix_tool', sensitive: false };
  }

  if (CHAPTER_HEADING_RE.test(title.trim())) {
    return { kind: 'chapter', sensitive: false };
  }

  return { kind: 'general', sensitive: false };
}

/** Groups extracted document units into ordered logical sections */
export function buildSectionsFromUnits(units: TextUnit[]): TemplateSection[] {
  const bodyUnits = units.filter((u) => u.kind !== 'header' && u.kind !== 'footer');
  const headerFooterUnits = units.filter((u) => u.kind === 'header' || u.kind === 'footer');

  const sections: TemplateSection[] = [];
  let currentTitle = 'Front Matter & Title Page';
  let currentUnits: TextUnit[] = [];
  let sectionCounter = 1;

  const flush = () => {
    if (currentUnits.length === 0) return;
    const secId = `sec-${sectionCounter++}`;
    const pages = currentUnits.map((u) => u.pageNumber);
    const wordCount = currentUnits.reduce((sum, u) => sum + u.wordCount, 0);
    const classification =
      sections.length === 0 && currentTitle === 'Front Matter & Title Page'
        ? { kind: 'front_matter' as const, sensitive: false }
        : classifySection(currentTitle, currentUnits);

    for (const u of currentUnits) {
      u.sectionId = secId;
    }

    sections.push({
      id: secId,
      title: currentTitle.slice(0, 120),
      ...classification,
      pageStart: Math.min(...pages),
      pageEnd: Math.max(...pages),
      unitIds: currentUnits.map((u) => u.id),
      wordCount,
      status: 'pending',
    });

    currentUnits = [];
  };

  for (const unit of bodyUnits) {
    const trimmed = unit.text.trim();
    const isMajorHeading =
      unit.kind === 'heading' &&
      ((unit.headingLevel ?? 2) <= 2 ||
        CHAPTER_HEADING_RE.test(trimmed) ||
        REFERENCES_RE.test(trimmed) ||
        ABSTRACT_RE.test(trimmed) ||
        APPENDIX_TOOL_RE.test(trimmed) ||
        SENSITIVE_APPROVAL_RE.test(trimmed));

    const looksLikeStandaloneHeading =
      unit.kind === 'paragraph' &&
      unit.wordCount <= 14 &&
      (CHAPTER_HEADING_RE.test(trimmed) ||
        REFERENCES_RE.test(trimmed) ||
        ABSTRACT_RE.test(trimmed) ||
        /^(appendix\s+[a-z0-9]|certificate|declaration|acknowledgement|acknowledgment)\b/i.test(trimmed));

    const splitByChunkSize = currentUnits.length >= 28;

    if ((isMajorHeading || looksLikeStandaloneHeading) && currentUnits.length > 0) {
      flush();
      currentTitle = trimmed;
    } else if (splitByChunkSize && unit.kind === 'heading') {
      flush();
      currentTitle = trimmed;
    } else if (currentUnits.length === 0 && (isMajorHeading || looksLikeStandaloneHeading)) {
      currentTitle = trimmed;
    }

    currentUnits.push(unit);
  }
  flush();

  if (headerFooterUnits.length > 0) {
    const secId = 'sec-header-footer';
    for (const u of headerFooterUnits) {
      u.sectionId = secId;
    }
    sections.push({
      id: secId,
      title: 'Running Headers & Footers',
      kind: 'header_footer',
      pageStart: 1,
      pageEnd: Math.max(1, ...bodyUnits.map((u) => u.pageNumber)),
      unitIds: headerFooterUnits.map((u) => u.id),
      wordCount: headerFooterUnits.reduce((sum, u) => sum + u.wordCount, 0),
      sensitive: false,
      status: 'pending',
    });
  }

  return sections;
}
