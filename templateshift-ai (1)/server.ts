import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '20mb' }));

const ALLOWED_MODEL_RE = /^[a-zA-Z0-9._-]+$/;
const DEFAULT_MODEL = 'gemini-3-flash-preview';

const DEPRECATED_MODEL_RE = /^(?:gemini-1\.|gemini-2\.0|gemini-2\.5|gemini-pro$|imagen-)/i;

const CURATED_WRITING_MODELS = [
  { id: 'gemini-3-flash-preview', displayName: 'Gemini 3 Flash — Fast & Balanced (Free Tier)', tier: 'free' },
  { id: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen — Free Tier Friendly', tier: 'free' },
  { id: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash — Balanced Writing', tier: 'free' },
  { id: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash Lite — Ultra Fast / Low Cost', tier: 'free' },
  { id: 'gemini-3.1-flash-lite', displayName: 'Gemini 3.1 Flash Lite — Ultra Fast (Free Tier)', tier: 'free' },
  { id: 'gemini-4-argon', displayName: 'Gemini 4 Argon — Higher Accuracy (If on Key)', tier: 'paid' },
  { id: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon — Deep Reasoning (If on Key)', tier: 'paid' },
] as const;

const FAILOVER_WRITING_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
] as const;

let rotationCursor = 0;

// Caches Google Search grounding quota exhaustion so subsequent calls stay fast (0ms overhead)
let searchQuotaCooldownUntil = 0;

// Caches rate-limited / overloaded / unavailable models so requests fail over immediately
const modelCooldownUntil = new Map<string, number>();

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err || '');
}

function isQuotaOrBillingError(err: unknown): boolean {
  const msg = getErrorMessage(err);
  return /429|402|RESOURCE_EXHAUSTED|quota|rate.?limit|billing|free.?tier/i.test(msg);
}

function isFailoverEligibleError(err: unknown): boolean {
  const msg = getErrorMessage(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate.?limit|503|UNAVAILABLE|high demand|overloaded|404|NOT_FOUND|not found|deprecated|no longer available/i.test(
    msg
  );
}

function isExplicitModelQuotaError(err: unknown): boolean {
  const msg = getErrorMessage(err);
  return /rate limit exceeded for model|per day|daily|limit:\s*0|503|high demand|overloaded|404|NOT_FOUND|no longer available/i.test(
    msg
  );
}

function markModelCooldown(modelId: string, err: unknown) {
  const msg = getErrorMessage(err);
  const isDaily = /per day|daily|\d+h\d+m/i.test(msg);
  const ttl = isDaily ? 6 * 60 * 60_000 : 10 * 60_000;
  modelCooldownUntil.set(modelId, Date.now() + ttl);
}

function isModelCoolingDown(modelId: string): boolean {
  const until = modelCooldownUntil.get(modelId);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(modelId);
    return false;
  }
  return true;
}

function getCandidateModels(requestedModel: string, allowModelFailover: boolean): string[] {
  if (!allowModelFailover) return [requestedModel];
  const rotatedPool = [
    ...FAILOVER_WRITING_MODELS.slice(rotationCursor % FAILOVER_WRITING_MODELS.length),
    ...FAILOVER_WRITING_MODELS.slice(0, rotationCursor % FAILOVER_WRITING_MODELS.length),
  ];
  const ordered: string[] = [requestedModel, ...rotatedPool];
  const unique = Array.from(new Set(ordered));
  const healthy = unique.filter((id) => !isModelCoolingDown(id));
  // Always keep at least one fallback attempt if everything happens to be cooled down
  return healthy.length > 0 ? healthy : unique.slice(0, 2);
}

async function runInteractionWithFailover(
  ai: GoogleGenAI,
  requestBody: any,
  opts?: { allowModelFailover?: boolean }
): Promise<{
  interaction: any;
  modelUsed: string;
  modelFallbackUsed: boolean;
  searchFallbackUsed: boolean;
  fallbackNotice?: string;
}> {
  const allowModelFailover = opts?.allowModelFailover ?? true;
  const requestedModel = String(requestBody.model || DEFAULT_MODEL);
  const candidates = getCandidateModels(requestedModel, allowModelFailover);
  const hasSearchTool = Array.isArray(requestBody.tools) && requestBody.tools.length > 0;

  let lastError: unknown;

  for (const candidateModel of candidates) {
    const modelFallbackUsed = candidateModel !== requestedModel;
    const baseBody: any = {
      ...requestBody,
      model: candidateModel,
    };

    // Match thinking level safely when failing over to flash-lite / non-lite models
    if (baseBody.generation_config?.thinking_level) {
      const currentLevel = baseBody.generation_config.thinking_level;
      if (/flash-lite/i.test(candidateModel) && currentLevel === 'low') {
        baseBody.generation_config = { ...baseBody.generation_config, thinking_level: 'minimal' };
      } else if (!/flash-lite/i.test(candidateModel) && currentLevel === 'minimal') {
        baseBody.generation_config = { ...baseBody.generation_config, thinking_level: 'low' };
      }
    }

    const searchCoolingDown = hasSearchTool && Date.now() < searchQuotaCooldownUntil;
    if (searchCoolingDown) {
      delete baseBody.tools;
    }

    try {
      const interaction = await ai.interactions.create(baseBody);
      if (modelFallbackUsed) {
        const idx = FAILOVER_WRITING_MODELS.indexOf(candidateModel as (typeof FAILOVER_WRITING_MODELS)[number]);
        if (idx >= 0) rotationCursor = idx;
      }
      return {
        interaction,
        modelUsed: candidateModel,
        modelFallbackUsed,
        searchFallbackUsed: searchCoolingDown,
        fallbackNotice: modelFallbackUsed
          ? `Switched automatically from ${requestedModel} to ${candidateModel} because ${requestedModel} was rate-limited or busy.`
          : undefined,
      };
    } catch (err) {
      lastError = err;

      // If search tools were attached and this isn't obviously a model-wide outage/daily limit, retry same model without tools first
      if (hasSearchTool && !searchCoolingDown && isQuotaOrBillingError(err) && !isExplicitModelQuotaError(err)) {
        searchQuotaCooldownUntil = Date.now() + 10 * 60_000;
        const withoutSearch = { ...baseBody };
        delete withoutSearch.tools;
        try {
          const interaction = await ai.interactions.create(withoutSearch);
          return {
            interaction,
            modelUsed: candidateModel,
            modelFallbackUsed,
            searchFallbackUsed: true,
            fallbackNotice: modelFallbackUsed
              ? `Switched automatically from ${requestedModel} to ${candidateModel} because ${requestedModel} was rate-limited or busy.`
              : undefined,
          };
        } catch (retryErr) {
          lastError = retryErr;
          if (allowModelFailover && isFailoverEligibleError(retryErr)) {
            markModelCooldown(candidateModel, retryErr);
            continue;
          }
          throw retryErr;
        }
      }

      if (allowModelFailover && isFailoverEligibleError(err)) {
        markModelCooldown(candidateModel, err);
        continue;
      }

      throw err;
    }
  }

  throw lastError ?? new Error('All configured Gemini models are temporarily unavailable.');
}

function getSafeModel(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_MODEL;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80 || !ALLOWED_MODEL_RE.test(trimmed)) {
    return DEFAULT_MODEL;
  }
  return trimmed;
}

function getThinkingConfig(model: string, accuracyMode: unknown): { thinking_level: 'minimal' | 'low' | 'medium' | 'high' } {
  const high = accuracyMode === 'high_precision';
  if (/flash-lite/i.test(model)) {
    return { thinking_level: high ? 'medium' : 'minimal' };
  }
  if (/gemini-4-argon|gemini-4-carbon/i.test(model)) {
    return { thinking_level: high ? 'high' : 'low' };
  }
  return { thinking_level: high ? 'medium' : 'low' };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Server Gemini API key is not configured. Check your Settings > Secrets panel.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractUrlCitations(interaction: any): Array<{ title: string; url: string }> {
  const seen = new Set<string>();
  const out: Array<{ title: string; url: string }> = [];
  for (const step of interaction?.steps ?? []) {
    if (step?.type !== 'model_output') continue;
    for (const block of step?.content ?? []) {
      if (block?.type !== 'text') continue;
      for (const ann of block?.annotations ?? []) {
        if (ann?.type === 'url_citation' && typeof ann?.url === 'string' && !seen.has(ann.url)) {
          seen.add(ann.url);
          out.push({ title: ann.title || ann.url, url: ann.url });
        }
      }
    }
  }
  return out;
}

// Writing-only helpers: SVG / image generation endpoints are intentionally removed.

function parseJsonSafe<T>(rawText: string | undefined, fallback?: T): T {
  const text = (rawText || '').trim();
  if (!text) {
    if (fallback !== undefined) return fallback;
    throw new Error('Model returned an empty response.');
  }
  const fenced = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(fenced) as T;
  } catch {
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(fenced.slice(start, end + 1)) as T;
    }
    throw new Error('Could not parse structured JSON from model output.');
  }
}

function sendApiError(res: Response, err: unknown) {
  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error.';
  let status = 500;
  let code = 'server_error';
  let friendly = rawMessage;

  if (/not configured|API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(rawMessage)) {
    status = 401;
    code = 'invalid_key';
    friendly = 'API connection could not be verified. Check your server GEMINI_API_KEY in Settings > Secrets.';
  } else if (/rate.?limit|per day|RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
    status = 429;
    code = 'rate_limited';
    friendly =
      'Rate limit reached for the selected model. Switch to Gemini 3 Flash or Gemini 3.1 Flash Lite in Connect AI and retry.';
  } else if (/billing|paid|quota/i.test(rawMessage)) {
    status = 402;
    code = 'billing_required';
    friendly =
      'This model requires a billing-enabled Gemini API key. Switch to a Free Tier writing model like Gemini 3 Flash or Gemini 4 Hydrogen in Connect AI.';
  } else if (/503|UNAVAILABLE|high demand|overloaded/i.test(rawMessage)) {
    status = 503;
    code = 'service_unavailable';
    friendly = 'This model is temporarily busy. Please try again in a moment or switch to Gemini 3.1 Flash Lite.';
  } else if (/404|NOT_FOUND|deprecated|no longer available|not found/i.test(rawMessage)) {
    status = 404;
    code = 'model_unavailable';
    friendly = 'The selected model is unavailable on this key. Pick another model in Connect AI.';
  } else if (/400|INVALID_ARGUMENT/i.test(rawMessage)) {
    status = 400;
    code = 'bad_request';
  }

  res.status(status).json({ error: friendly, code });
}

// Lightweight health check (no secrets exposed)
app.get('/api/health', (_req: Request, res: Response) => {
  const healthyModels = FAILOVER_WRITING_MODELS.filter((id) => !isModelCoolingDown(id));
  res.json({
    ok: true,
    configured: Boolean(process.env.GEMINI_API_KEY),
    healthyModelCount: healthyModels.length,
  });
});

// 1. Test connection & dynamically list available models via ai.models.list()
app.post('/api/gemini/models', async (req: Request, res: Response) => {
  try {
    const model = getSafeModel(req.body?.model);
    const ai = getGeminiClient();

    const byId = new Map<string, { id: string; displayName: string; tier: 'free' | 'paid' | 'unknown'; isImageModel: boolean }>();
    for (const c of CURATED_WRITING_MODELS) {
      byId.set(c.id, {
        id: c.id,
        displayName: c.displayName,
        tier: c.tier,
        isImageModel: false,
      });
    }

    // Attempt live model discovery from the API
    try {
      const pager = await ai.models.list();
      for await (const m of pager as any) {
        const rawName: string = String(m?.name || m?.id || '');
        const id = rawName.replace(/^models\//, '');
        if (!id || DEPRECATED_MODEL_RE.test(id)) continue;
        if (!/gemini/i.test(id)) continue;
        if (/embedding|tts|transcribe|live|audio|omni|lyria|decision|genie|image|nano-banana|imagen/i.test(id)) continue;
        if (!byId.has(id)) {
          byId.set(id, {
            id,
            displayName: m?.displayName || id,
            tier: /neon|carbon|argon/i.test(id) ? 'paid' : 'unknown',
            isImageModel: false,
          });
        }
      }
    } catch {
      // Fall back smoothly to curated verified defaults if list() isn't supported
    }

    // Verify the active writing model works (fail over automatically if rate-limited)
    const { modelUsed, modelFallbackUsed, fallbackNotice } = await runInteractionWithFailover(ai, {
      model,
      input: 'Reply READY',
      generation_config: { thinking_level: /flash-lite/i.test(model) ? 'minimal' : 'low' },
      store: false,
    });

    res.json({
      ok: true,
      model: modelUsed,
      modelFallbackUsed,
      fallbackNotice,
      message: modelFallbackUsed ? `Connected via ${modelUsed} (${model} busy)` : `Connected (${modelUsed})`,
      models: Array.from(byId.values()),
    });
  } catch (err) {
    sendApiError(res, err);
  }
});

// Backwards-compatible quick test endpoint
app.post('/api/gemini/test', async (req: Request, res: Response) => {
  try {
    const model = getSafeModel(req.body?.model);
    const ai = getGeminiClient();
    const { modelUsed, modelFallbackUsed, fallbackNotice } = await runInteractionWithFailover(ai, {
      model,
      input: 'Reply READY',
      generation_config: { thinking_level: /flash-lite/i.test(model) ? 'minimal' : 'low' },
      store: false,
    });
    res.json({
      ok: true,
      model: modelUsed,
      modelFallbackUsed,
      fallbackNotice,
      message: modelFallbackUsed ? `Connected via ${modelUsed} (${model} busy)` : `Connected (${modelUsed})`,
    });
  } catch (err) {
    sendApiError(res, err);
  }
});

// 2. Step 1: Build Preservation Lock Manifest
app.post('/api/gemini/manifest', async (req: Request, res: Response) => {
  try {
    const model = getSafeModel(req.body?.model);
    const {
      accuracyMode,
      fileName,
      newTopicTitle,
      quickDetectedNames,
      headerPreview,
      footerPreview,
      sections,
      sampleUnits,
    } = req.body ?? {};

    if (!Array.isArray(sampleUnits) || sampleUnits.length === 0) {
      res.status(400).json({ error: 'Template content is required to build the preservation manifest.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = [
      `Analyze this academic template "${String(fileName || 'template')}" that must be adapted to the NEW topic: "${String(newTopicTitle || '')}".`,
      `Return strictly valid JSON with:`,
      `- oldTopicSummary: concise 1-2 sentence summary of the old template's topic.`,
      `- bannedOldTopicTerms: 15-35 topic-specific keywords, abbreviations, and old citations/authors that MUST be completely purged.`,
      `- lockedEntities: EVERY institution name, university, college, department, address, degree, academic year, guide name, dean name, student/author name, family acknowledgement name, and header/footer text that must stay 100% EXACT.`,
      `- placeholdersNeeded: sections with primary participant data, collected survey results, interview quotes, ethics certificates, or signature scans from the old study.`,
      ``,
      `Headers: ${JSON.stringify(headerPreview || [])}`,
      `Footers: ${JSON.stringify(footerPreview || [])}`,
      `Pre-detected names: ${JSON.stringify(quickDetectedNames || [])}`,
      `Sections: ${JSON.stringify(sections || [])}`,
      `Document text sample: ${JSON.stringify(sampleUnits)}`,
    ].join('\n');

    const { interaction, modelUsed, fallbackNotice } = await runInteractionWithFailover(ai, {
      model,
      input: prompt,
      generation_config: getThinkingConfig(model, accuracyMode),
      system_instruction:
        'You are a meticulous academic document auditor. Preserve every institutional name, person name, degree, year, and header/footer string verbatim as written in the source template. Do not invent names.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            oldTopicSummary: { type: 'string' },
            bannedOldTopicTerms: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  term: { type: 'string' },
                  category: {
                    type: 'string',
                    enum: ['keyword', 'abbreviation', 'old_citation', 'old_title'],
                  },
                },
                required: ['term', 'category'],
              },
            },
            lockedEntities: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  value: { type: 'string' },
                  category: {
                    type: 'string',
                    enum: [
                      'institution',
                      'university',
                      'department',
                      'address',
                      'degree',
                      'year',
                      'person_guide',
                      'person_author',
                      'person_official',
                      'person_family',
                      'header_footer',
                      'other',
                    ],
                  },
                },
                required: ['value', 'category'],
              },
            },
            placeholdersNeeded: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  sectionId: { type: 'string' },
                  pageNumber: { type: 'number' },
                  label: { type: 'string' },
                  reason: { type: 'string' },
                  kind: {
                    type: 'string',
                    enum: ['primary_data', 'participant_quote', 'ethics_certificate', 'signature_scan'],
                  },
                },
                required: ['sectionId', 'pageNumber', 'label', 'reason', 'kind'],
              },
            },
          },
          required: ['oldTopicSummary', 'bannedOldTopicTerms', 'lockedEntities', 'placeholdersNeeded'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<any>(interaction.output_text);

    res.json({
      manifest: {
        oldTopicSummary: parsed.oldTopicSummary || '',
        bannedTerms: (parsed.bannedOldTopicTerms || [])
          .filter((b: any) => b.term && b.term.trim().length >= 2)
          .map((b: any, idx: number) => ({
            id: `ban-${idx + 1}`,
            term: b.term.trim(),
            category: b.category || 'keyword',
            active: true,
          })),
        lockedEntities: (parsed.lockedEntities || [])
          .filter((e: any) => e.value && e.value.trim().length >= 2)
          .map((e: any, idx: number) => ({
            id: `lock-${idx + 1}`,
            value: e.value.trim(),
            category: e.category || 'other',
            locked: true,
          })),
        placeholdersNeeded: (parsed.placeholdersNeeded || []).map((p: any, idx: number) => ({
          id: `ph-${idx + 1}`,
          sectionId: p.sectionId || 'sec-1',
          pageNumber: Number(p.pageNumber) || 1,
          label: p.label || 'Review required',
          reason: p.reason || '',
          kind: p.kind || 'primary_data',
        })),
      },
      modelUsed,
      fallbackNotice,
    });
  } catch (err) {
    sendApiError(res, err);
  }
});

// 3. Step 2: Mandatory Pre-Rewrite Evidence Sheet (works with uploaded papers OR live web research)
app.post('/api/gemini/grounding-summary', async (req: Request, res: Response) => {
  try {
    const model = getSafeModel(req.body?.model);
    const {
      accuracyMode,
      enableSearchGrounding,
      topic,
      references,
      searchMore,
      excludeTitles,
    } = req.body ?? {};

    const ai = getGeminiClient();
    const hasRefs = Array.isArray(references) && references.length > 0;
    const refBlocks = hasRefs
      ? references
          .map(
            (r: any, idx: number) =>
              `--- Uploaded Reference ${idx + 1}: ${r.name} (primary: ${Boolean(r.isPrimary)}) ---\n${r.text}`
          )
          .join('\n\n')
      : '';

    const prompt = [
      `Build a structured, student-friendly EVIDENCE SHEET for: "${String(topic?.title || '')}".`,
      topic?.population ? `Target population/setting: ${topic.population}` : '',
      topic?.notes ? `Author notes: ${topic.notes}` : '',
      `Citation style: ${topic?.citationStyle || 'Auto-match'}.`,
      searchMore
        ? `Find 4–6 ADDITIONAL distinct verifiable sources. Exclude these already-listed sources: ${JSON.stringify(excludeTitles || [])}.`
        : '',
      hasRefs
        ? `Extract 5–10 structured Evidence Cards PRIORITIZING exact findings, statistics, sample sizes, authors, years, and citations directly from these uploaded files:\n${refBlocks}`
        : `NO research papers were uploaded. Search the live web for 5–8 REAL, verifiable peer-reviewed studies or official bodies (WHO, CDC, PubMed/PMC, government reports, textbooks) with exact reported statistics, sample sizes, authors, years, journal/organization, and real source URLs.`,
      `Strict rules:`,
      `- NEVER invent citations, DOIs, journal volumes, author names, or fake primary survey data.`,
      `- If a local/site-specific stat is unavailable, explicitly write "[Verify local figure]".`,
      `Return valid JSON with evidenceCards[], keyFacts[], citations[], and searchQueriesUsed[].`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const useSearch = Boolean(enableSearchGrounding);
    const tools = useSearch ? [{ type: 'google_search' as const }] : undefined;

    const { interaction, modelUsed, searchFallbackUsed, fallbackNotice } = await runInteractionWithFailover(ai, {
      model,
      input: prompt,
      tools,
      generation_config: getThinkingConfig(model, accuracyMode),
      system_instruction:
        'You are a rigorous university research librarian. Every Evidence Card must cite a real uploaded file or a verified web/peer-reviewed source. Never fabricate DOIs, author lists, or statistics.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            evidenceCards: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  keyFact: { type: 'string' },
                  sampleOrStat: { type: 'string' },
                  authorYear: { type: 'string' },
                  journalOrSource: { type: 'string' },
                  citationText: { type: 'string' },
                  url: { type: 'string' },
                  sourceType: {
                    type: 'string',
                    enum: ['uploaded_paper', 'web_search', 'guideline'],
                  },
                  verified: { type: 'boolean' },
                },
                required: ['keyFact', 'authorYear', 'journalOrSource', 'citationText', 'sourceType', 'verified'],
              },
            },
            keyFacts: { type: 'array', items: { type: 'string' } },
            citations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  citationText: { type: 'string' },
                  sourceName: { type: 'string' },
                  url: { type: 'string' },
                  verified: { type: 'boolean' },
                },
                required: ['title', 'citationText', 'sourceName', 'verified'],
              },
            },
            searchQueriesUsed: { type: 'array', items: { type: 'string' } },
          },
          required: ['evidenceCards', 'keyFacts', 'citations', 'searchQueriesUsed'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<any>(interaction.output_text);
    const webSources = extractUrlCitations(interaction);

    const evidenceCards = (parsed.evidenceCards || []).map((c: any, idx: number) => ({
      id: `ev-${Date.now()}-${idx + 1}`,
      keyFact: String(c.keyFact || '').trim(),
      sampleOrStat: c.sampleOrStat ? String(c.sampleOrStat).trim() : '',
      authorYear: String(c.authorYear || '').trim(),
      journalOrSource: String(c.journalOrSource || '').trim(),
      citationText: String(c.citationText || '').trim(),
      url: c.url && /^https?:\/\//i.test(c.url) ? String(c.url) : undefined,
      sourceType: c.sourceType || (hasRefs ? 'uploaded_paper' : 'guideline'),
      included: true,
      verified: searchFallbackUsed ? false : Boolean(c.verified),
    }));

    res.json({
      grounding: {
        evidenceCards,
        keyFacts: parsed.keyFacts || evidenceCards.map((e: any) => e.keyFact),
        citations: (parsed.citations || []).map((c: any, idx: number) => ({
          id: `cit-${Date.now()}-${idx + 1}`,
          title: c.title,
          citationText: c.citationText,
          sourceName: c.sourceName,
          url: c.url && /^https?:\/\//i.test(c.url) ? c.url : undefined,
          verified: searchFallbackUsed ? false : Boolean(c.verified),
        })),
        searchQueriesUsed: parsed.searchQueriesUsed || [],
        webSources,
      },
      searchFallbackUsed,
      modelUsed,
      fallbackNotice,
      note: searchFallbackUsed
        ? 'Live Google Search quota is unavailable on this key right now, so these cards were prepared without live web lookup. Verify citations and local statistics before final submission.'
        : undefined,
    });
  } catch (err) {
    sendApiError(res, err);
  }
});

// 4. Step 3 & Step 4: Section-by-Section Content Replacement (supports rewrite, shorten, more_formal)
app.post('/api/gemini/rewrite-section', async (req: Request, res: Response) => {
  try {
    const model = getSafeModel(req.body?.model);
    const {
      accuracyMode,
      enableSearchGrounding,
      rewriteMode,
      sectionTitle,
      sectionKind,
      topic,
      lockedEntities,
      bannedTerms,
      evidenceCards,
      referenceExcerpts,
      userDataNote,
      units,
    } = req.body ?? {};

    if (!Array.isArray(units) || units.length === 0) {
      res.status(400).json({ error: 'No text units supplied for section rewriting.' });
      return;
    }

    const ai = getGeminiClient();
    const isPrimaryResults = sectionKind === 'results_primary_data';

    const modeDirective =
      rewriteMode === 'shorten'
        ? 'ACTION MODE: SHORTEN — Make each unit approximately 20–30% more concise while keeping every locked name, citation, and core academic meaning intact.'
        : rewriteMode === 'more_formal'
        ? 'ACTION MODE: MORE FORMAL — Elevate vocabulary, tone, and academic register to formal thesis/publication prose while preserving approximate length and exact citations.'
        : 'ACTION MODE: REWRITE — Match approximate wordCount per unit so original page density and pagination stay intact.';

    const approvedEvidence = Array.isArray(evidenceCards)
      ? evidenceCards.filter((c: any) => c.included)
      : [];

    const evidenceText =
      approvedEvidence.length > 0
        ? approvedEvidence
            .map(
              (c: any, idx: number) =>
                `[${idx + 1}] ${c.keyFact}${c.sampleOrStat ? ` | Stat: ${c.sampleOrStat}` : ''} | ${c.authorYear} (${c.journalOrSource}) | Citation: ${c.citationText}`
            )
            .join('\n')
        : 'None approved yet.';

    const refText =
      Array.isArray(referenceExcerpts) && referenceExcerpts.length > 0
        ? referenceExcerpts
            .map((r: any) => `[${r.isPrimary ? 'PRIMARY' : 'REF'} · ${r.fileName}]\n${r.text}`)
            .join('\n\n')
        : 'None supplied.';

    const prompt = [
      modeDirective,
      `NEW topic: "${String(topic?.title || '')}".`,
      topic?.population ? `Target population/setting: ${topic.population}` : '',
      topic?.notes ? `Author notes: ${topic.notes}` : '',
      `Citation style: ${topic?.citationStyle || 'Auto-match'}.`,
      `Section title: "${String(sectionTitle || '')}" (kind: ${String(sectionKind || 'general')}).`,
      ``,
      `LOCKED ENTITIES (MUST stay 100% VERBATIM — never rename, translate, or omit):`,
      JSON.stringify(lockedEntities || []),
      ``,
      `BANNED OLD-TOPIC TERMS (MUST be completely purged — zero occurrences allowed):`,
      JSON.stringify(bannedTerms || []),
      ``,
      `APPROVED EVIDENCE SHEET (use ONLY these verified statistics & citations consistently across all chapters; mark missing local statistics as "[Verify local figure]"):`,
      evidenceText,
      ``,
      isPrimaryResults
        ? userDataNote
          ? `PRIMARY DATA SECTION: Use ONLY this investigator-provided real data:\n${userDataNote}\nNever invent extra statistics or quotes.`
          : `PRIMARY DATA SECTION: DO NOT fabricate fake participant counts, percentages, p-values, or interview quotes. Adapt labels/structure to the new topic and insert "[Insert your collected data]" wherever real collected study data belongs.`
        : '',
      `UPLOADED REFERENCE EXCERPTS:`,
      refText,
      ``,
      `TEXT UNITS TO UPDATE (if a unit has scriptHint such as "Tamil", write naturally in THAT SAME language!):`,
      JSON.stringify(units),
      ``,
      `Return valid JSON: { "replacements": [ { "id": "<unitId>", "text": "<updated text>" } ] } covering EVERY input unit ID exactly once.`,
    ]
      .filter(Boolean)
      .join('\n');

    const tools = enableSearchGrounding && !isPrimaryResults ? [{ type: 'google_search' as const }] : undefined;

    const { interaction, modelUsed, searchFallbackUsed, fallbackNotice } = await runInteractionWithFailover(ai, {
      model,
      input: prompt,
      tools,
      generation_config: getThinkingConfig(model, accuracyMode),
      system_instruction:
        'You are a careful university academic editor adapting an existing template document to a new topic. Keep every locked entity verbatim, keep multilingual scripts in their original language, never fabricate citations/DOIs/primary survey data, and stay consistent with the approved Evidence Sheet.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            replacements: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['id', 'text'],
              },
            },
          },
          required: ['replacements'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{ replacements: Array<{ id: string; text: string }> }>(
      interaction.output_text
    );

    const replacements: Record<string, string> = {};
    for (const item of parsed.replacements || []) {
      if (item && typeof item.id === 'string' && typeof item.text === 'string') {
        replacements[item.id] = item.text;
      }
    }

    res.json({
      replacements,
      webSources: extractUrlCitations(interaction),
      searchFallbackUsed,
      modelUsed,
      fallbackNotice,
    });
  } catch (err) {
    sendApiError(res, err);
  }
});

// 5. Targeted Leakage Cleaner
app.post('/api/gemini/fix-leakage', async (req: Request, res: Response) => {
  try {
    const model = getSafeModel(req.body?.model);
    const { accuracyMode, topic, lockedEntities, bannedTerms, items } = req.body ?? {};

    if (!Array.isArray(items) || items.length === 0) {
      res.json({ replacements: {} });
      return;
    }

    const ai = getGeminiClient();
    const prompt = [
      `Clean remaining old-topic terms for the NEW topic: "${String(topic?.title || '')}".`,
      `Locked entities (keep verbatim): ${JSON.stringify(lockedEntities || [])}`,
      `Banned old-topic terms (remove EVERY occurrence): ${JSON.stringify(bannedTerms || [])}`,
      `Items to fix (keep approximate wordCount & original language scriptHint):`,
      JSON.stringify(items),
      `Return valid JSON: { "replacements": [ { "id": "<unitId>", "text": "<cleaned text>" } ] }.`,
    ].join('\n\n');

    const { interaction, modelUsed, fallbackNotice } = await runInteractionWithFailover(ai, {
      model,
      input: prompt,
      generation_config: getThinkingConfig(model, accuracyMode),
      system_instruction:
        'Remove all banned old-topic terminology completely while keeping locked names intact and preserving natural academic tone.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            replacements: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  text: { type: 'string' },
                },
                required: ['id', 'text'],
              },
            },
          },
          required: ['replacements'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{ replacements: Array<{ id: string; text: string }> }>(
      interaction.output_text
    );

    const replacements: Record<string, string> = {};
    for (const item of parsed.replacements || []) {
      if (item && typeof item.id === 'string' && typeof item.text === 'string') {
        replacements[item.id] = item.text;
      }
    }
    res.json({ replacements, modelUsed, fallbackNotice });
  } catch (err) {
    sendApiError(res, err);
  }
});

// AI is strictly for text analysis, evidence structuring, and academic writing/rewriting.
// All emblems, logos, fixed pages, and visual snips come directly from the uploaded original file.

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TemplateShift AI server listening on http://localhost:${PORT}`);
  });
}

startServer();
