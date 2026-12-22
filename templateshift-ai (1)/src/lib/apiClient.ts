import type {
  AccuracyMode,
  AvailableModelInfo,
  EvidenceCard,
  GroundingContext,
  PreservationManifest,
  ReferenceFile,
  RewriteMode,
  TemplateDocument,
  TextUnit,
  TopicConfig,
} from '../types/workspace';

export interface ApiOptions {
  model: string;
  accuracyMode: AccuracyMode;
  enableSearchGrounding: boolean;
}

const DEFAULT_RETRY_DELAYS = [1200, 2600, 5000];

export class ApiClientError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function postJsonWithRetry<T>(
  url: string,
  payload: unknown,
  signal?: AbortSignal
): Promise<T> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= DEFAULT_RETRY_DELAYS.length; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        return data as T;
      }

      const errorMessage =
        typeof data?.error === 'string' && data.error.trim().length > 0
          ? data.error
          : `Request failed with status ${response.status}.`;

      const errorCode = typeof data?.code === 'string' ? data.code : undefined;

      // Do not retry non-transient billing/invalid-key/not-found/exhausted errors (server already handles model failover)
      if (
        errorCode === 'billing_required' ||
        errorCode === 'invalid_key' ||
        errorCode === 'model_unavailable' ||
        errorCode === 'rate_limited' ||
        errorCode === 'service_unavailable'
      ) {
        throw new ApiClientError(errorMessage, response.status, errorCode);
      }

      if ((response.status === 429 || response.status >= 500) && attempt < DEFAULT_RETRY_DELAYS.length) {
        await new Promise((r) => setTimeout(r, DEFAULT_RETRY_DELAYS[attempt]));
        continue;
      }

      throw new ApiClientError(errorMessage, response.status, errorCode);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof ApiClientError) {
        if (err.code || err.status < 500) throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < DEFAULT_RETRY_DELAYS.length && /network|fetch|timeout/i.test(lastError.message)) {
        await new Promise((r) => setTimeout(r, DEFAULT_RETRY_DELAYS[attempt]));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error('Unknown API error.');
}

export async function testAndLoadModelsApi(model: string): Promise<{
  ok: boolean;
  model: string;
  modelFallbackUsed?: boolean;
  fallbackNotice?: string;
  message: string;
  models: AvailableModelInfo[];
}> {
  return postJsonWithRetry('/api/gemini/models', { model });
}

export async function testGeminiConnection(
  model: string
): Promise<{ ok: boolean; model: string; message: string }> {
  return postJsonWithRetry('/api/gemini/test', { model });
}

export async function generateManifestApi(
  template: TemplateDocument,
  topic: TopicConfig,
  opts: ApiOptions
): Promise<PreservationManifest> {
  const sampleUnits = template.units.slice(0, 140).map((u) => ({
    id: u.id,
    kind: u.kind,
    page: u.pageNumber,
    sectionId: u.sectionId,
    text: u.text.slice(0, 320),
  }));

  const sectionSummary = template.sections.map((s) => ({
    id: s.id,
    title: s.title,
    kind: s.kind,
    pageStart: s.pageStart,
    pageEnd: s.pageEnd,
    sensitive: s.sensitive,
  }));

  const data = await postJsonWithRetry<{
    manifest: Omit<PreservationManifest, 'keepExactNamesLocked' | 'generatedAt' | 'sourceModel'>;
    modelUsed?: string;
    fallbackNotice?: string;
  }>('/api/gemini/manifest', {
    model: opts.model,
    accuracyMode: opts.accuracyMode,
    fileName: template.fileName,
    newTopicTitle: topic.title,
    quickDetectedNames: template.quickDetectedNames,
    headerPreview: template.headerPreview,
    footerPreview: template.footerPreview,
    sections: sectionSummary,
    sampleUnits,
  });

  return {
    ...data.manifest,
    keepExactNamesLocked: true,
    generatedAt: new Date().toISOString(),
    sourceModel: data.modelUsed || opts.model,
  };
}

export async function buildGroundingSummaryApi(
  topic: TopicConfig,
  references: ReferenceFile[],
  opts: ApiOptions,
  options?: { searchMore?: boolean; excludeTitles?: string[] }
): Promise<{
  grounding: GroundingContext;
  searchFallbackUsed?: boolean;
  modelUsed?: string;
  fallbackNotice?: string;
  note?: string;
}> {
  const excerpts = references.map((r) => ({
    name: r.name,
    isPrimary: r.isPrimaryCitationSource,
    text: r.text.slice(0, 5000),
  }));

  const data = await postJsonWithRetry<{
    grounding: Omit<GroundingContext, 'builtAt'>;
    searchFallbackUsed?: boolean;
    modelUsed?: string;
    fallbackNotice?: string;
    note?: string;
  }>('/api/gemini/grounding-summary', {
    model: opts.model,
    accuracyMode: opts.accuracyMode,
    enableSearchGrounding: opts.enableSearchGrounding,
    topic,
    references: excerpts,
    searchMore: Boolean(options?.searchMore),
    excludeTitles: options?.excludeTitles || [],
  });

  return {
    grounding: {
      ...data.grounding,
      builtAt: new Date().toISOString(),
    },
    searchFallbackUsed: data.searchFallbackUsed,
    modelUsed: data.modelUsed,
    fallbackNotice: data.fallbackNotice,
    note: data.note,
  };
}

export async function rewriteSectionUnitsApi(
  payload: {
    model: string;
    accuracyMode: AccuracyMode;
    enableSearchGrounding: boolean;
    rewriteMode?: RewriteMode;
    sectionTitle: string;
    sectionKind: string;
    topic: TopicConfig;
    lockedEntities: string[];
    bannedTerms: string[];
    evidenceCards: EvidenceCard[];
    referenceExcerpts: Array<{ fileName: string; isPrimary: boolean; text: string }>;
    userDataNote?: string;
    units: Array<Pick<TextUnit, 'id' | 'kind' | 'wordCount' | 'scriptHint' | 'text'>>;
  },
  signal?: AbortSignal
): Promise<{
  replacements: Record<string, string>;
  webSources?: Array<{ title: string; url: string }>;
  searchFallbackUsed?: boolean;
  modelUsed?: string;
  fallbackNotice?: string;
}> {
  return postJsonWithRetry('/api/gemini/rewrite-section', payload, signal);
}

export async function fixLeakageUnitsApi(payload: {
  model: string;
  accuracyMode: AccuracyMode;
  enableSearchGrounding: boolean;
  topic: TopicConfig;
  lockedEntities: string[];
  bannedTerms: string[];
  items: Array<{
    unitId: string;
    leakedTerms: string[];
    currentText: string;
    wordCount: number;
    scriptHint?: string;
  }>;
}): Promise<{ replacements: Record<string, string> }> {
  return postJsonWithRetry('/api/gemini/fix-leakage', payload);
}
