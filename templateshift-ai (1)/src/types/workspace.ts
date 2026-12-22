export type TemplateFormat = 'docx' | 'pdf';

export type WorkflowStep = 1 | 2 | 3 | 4;

export type UnitKind =
  | 'heading'
  | 'paragraph'
  | 'table_cell'
  | 'caption'
  | 'header'
  | 'footer'
  | 'list_item';

export type SensitiveAction =
  | 'keep_original'
  | 'replace_placeholder'
  | 'upload_replacement';

export type VisualCategory = 'LOGO_SEAL' | 'OFFICIAL_SCAN' | 'TOPIC_VISUAL';

export type AssetKind =
  | 'emblem_or_logo'
  | 'signature_or_stamp'
  | 'approval_certificate'
  | 'chart_or_infographic'
  | 'photograph'
  | 'unknown';

export type AccuracyMode = 'balanced' | 'high_precision';

export type ImageAspectRatio = '1:1' | '4:3' | '3:4' | '16:9' | '9:16' | '3:2' | '2:3';

export type RewriteMode = 'rewrite' | 'shorten' | 'more_formal';

export interface AvailableModelInfo {
  id: string;
  displayName: string;
  description?: string;
  tier?: 'free' | 'paid' | 'unknown';
  isImageModel?: boolean;
}

export interface TextUnit {
  id: string;
  sourceFile: string;
  pageNumber: number;
  sectionId: string;
  kind: UnitKind;
  headingLevel?: number;
  text: string;
  wordCount: number;
  scriptHint?: string;
  tableId?: string;
  rowIndex?: number;
  colIndex?: number;
  style?: {
    bold?: boolean;
    italic?: boolean;
    fontSizePt?: number;
    fontFamily?: string;
    alignment?: 'left' | 'center' | 'right' | 'justify';
  };
  xmlSpan?: {
    paragraphStart: number;
    paragraphEnd: number;
    runs: Array<{
      tOpenStart: number;
      tOpenEnd: number;
      tCloseStart: number;
      tCloseEnd: number;
      originalText: string;
      hasXmlSpacePreserve: boolean;
    }>;
  };
  locked?: boolean;
}

export interface TableSummary {
  id: string;
  sourceFile: string;
  pageNumber: number;
  rows: number;
  cols: number;
  caption?: string;
}

export interface VisualAsset {
  id: string;
  path: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  pageNumber: number;
  kind: AssetKind;
  /** Strict 3-tier lock classification */
  category: VisualCategory;
  /** Hard-locked items (LOGO_SEAL, OFFICIAL_SCAN) cannot be AI-regenerated */
  locked: boolean;
  action: SensitiveAction;
  /** Optional user-uploaded replacement image (data URL) */
  replacementDataUrl?: string;
  /** Natural pixel dimensions & closest aspect ratio */
  widthPx?: number;
  heightPx?: number;
  aspectRatio?: ImageAspectRatio;
  /** Optional section link & PDF snip metadata */
  sectionId?: string;
  isSnippedFromPdf?: boolean;
  /** Optional lightweight local SVG flowchart spec (zero image API calls) */
  replacementSvgSpec?: SvgChartSpec;
  description?: string;
}

export interface PdfPageSnapshot {
  pageNumber: number;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  keepOriginalPage: boolean;
}

export interface TemplateSection {
  id: string;
  title: string;
  kind:
    | 'front_matter'
    | 'certificate_or_approval'
    | 'abstract'
    | 'chapter'
    | 'results_primary_data'
    | 'references'
    | 'appendix_multilingual'
    | 'appendix_tool'
    | 'header_footer'
    | 'general';
  pageStart: number;
  pageEnd: number;
  unitIds: string[];
  wordCount: number;
  sensitive?: boolean;
  sensitiveReason?: string;
  sensitiveAction?: SensitiveAction;
  /** Allows freezing any whole section unchanged on .docx or .pdf */
  keepOriginalUnchanged?: boolean;
  status: 'pending' | 'processing' | 'done' | 'skipped' | 'error';
  lastError?: string;
  lastUpdatedAt?: string;
  chartSpec?: SvgChartSpec;
  userDataNote?: string;
}

export interface LockedEntity {
  id: string;
  value: string;
  category:
    | 'institution'
    | 'university'
    | 'department'
    | 'address'
    | 'degree'
    | 'year'
    | 'person_guide'
    | 'person_author'
    | 'person_official'
    | 'person_family'
    | 'header_footer'
    | 'other';
  locked: boolean;
}

export interface BannedTerm {
  id: string;
  term: string;
  category: 'keyword' | 'abbreviation' | 'old_citation' | 'old_title';
  active: boolean;
}

export interface PlaceholderNeed {
  id: string;
  sectionId: string;
  pageNumber: number;
  label: string;
  reason: string;
  kind: 'primary_data' | 'participant_quote' | 'ethics_certificate' | 'signature_scan';
}

export interface PreservationManifest {
  oldTopicSummary: string;
  bannedTerms: BannedTerm[];
  lockedEntities: LockedEntity[];
  placeholdersNeeded: PlaceholderNeed[];
  keepExactNamesLocked: boolean;
  generatedAt: string;
  sourceModel: string;
}

export interface TemplateDocument {
  id: string;
  fileName: string;
  format: TemplateFormat;
  fileSizeBytes: number;
  pageCount: number;
  units: TextUnit[];
  sections: TemplateSection[];
  tables: TableSummary[];
  assets: VisualAsset[];
  /** Rendered PNG snapshots of original PDF pages for snipping and verbatim page preservation */
  pdfPages?: PdfPageSnapshot[];
  rawXmlEntries?: Record<string, string>;
  originalDocxBase64?: string;
  quickDetectedNames: string[];
  headerPreview: string[];
  footerPreview: string[];
  isSample?: boolean;
  uploadedAt: string;
}

export interface ReferenceFile {
  id: string;
  name: string;
  format: 'pdf' | 'docx' | 'txt' | 'md';
  sizeBytes: number;
  wordCount: number;
  pageCount: number;
  text: string;
  isPrimaryCitationSource: boolean;
  extractedAt: string;
}

export interface EvidenceCard {
  id: string;
  keyFact: string;
  sampleOrStat?: string;
  authorYear: string;
  journalOrSource: string;
  citationText: string;
  url?: string;
  sourceType: 'uploaded_paper' | 'web_search' | 'guideline';
  included: boolean;
  verified: boolean;
}

export interface GroundingCitation {
  id: string;
  title: string;
  citationText: string;
  sourceName: string;
  url?: string;
  verified: boolean;
}

export interface GroundingContext {
  keyFacts: string[];
  citations: GroundingCitation[];
  evidenceCards: EvidenceCard[];
  searchQueriesUsed: string[];
  webSources: Array<{ title: string; url: string }>;
  builtAt: string;
}

export interface AuditLeakageItem {
  id: string;
  term: string;
  unitId: string;
  sectionId: string;
  sectionTitle: string;
  pageNumber: number;
  snippet: string;
}

export interface AuditEntityCheck {
  entityId: string;
  value: string;
  category: string;
  present: boolean;
  occurrencesOriginal: number;
  occurrencesRewritten: number;
}

export interface AuditPlaceholderItem {
  unitId: string;
  sectionId: string;
  sectionTitle: string;
  pageNumber: number;
  text: string;
}

export interface AuditResult {
  leakages: AuditLeakageItem[];
  entityChecks: AuditEntityCheck[];
  placeholders: AuditPlaceholderItem[];
  mediaOriginalCount: number;
  mediaExportCount: number;
  lockedVisualsTotal: number;
  lockedVisualsIntact: number;
  evidenceSourcesLinked: number;
  studentActionItemsCount: number;
  tablesOriginalCount: number;
  tablesIntact: boolean;
  tableMismatchDetails: string[];
  totalUnits: number;
  rewrittenUnits: number;
  checkedAt: string;
}

export interface SvgChartSeriesItem {
  label: string;
  value: number;
  unit?: string;
  note?: string;
}

export interface SvgChartSpec {
  id: string;
  title: string;
  subtitle: string;
  chartType: 'bar' | 'horizontal_bar' | 'process_flow';
  yAxisLabel?: string;
  dataSourceNote: string;
  items: SvgChartSeriesItem[];
  isPlaceholderData?: boolean;
}

export interface TopicConfig {
  title: string;
  notes: string;
  citationStyle: 'Auto-match' | 'Vancouver' | 'APA' | 'IEEE' | 'Harvard';
  population?: string;
  location?: string;
  languageNote?: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warning' | 'error';
  step: WorkflowStep;
  message: string;
  sectionId?: string;
}

export interface SessionProject {
  version: number;
  savedAt: string;
  model: string;
  accuracyMode: AccuracyMode;
  enableSearchGrounding: boolean;
  concurrency: 1 | 2;
  pacingDelayMs?: 0 | 1500 | 3000 | 5000;
  topic: TopicConfig;
  references: ReferenceFile[];
  template: TemplateDocument | null;
  manifest: PreservationManifest | null;
  grounding: GroundingContext | null;
  rewrittenTexts: Record<string, string>;
  activeStep: WorkflowStep;
  logs: LogEntry[];
}
