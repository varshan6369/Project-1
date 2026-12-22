import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar, type NavTab } from './components/TopBar';
import { ConnectAIDrawer } from './components/ConnectAIDrawer';
import { StepInputs } from './components/StepInputs';
import { StepManifest } from './components/StepManifest';
import { StepGrounding } from './components/StepGrounding';
import { StepRewrite } from './components/StepRewrite';
import { StepReviewExport } from './components/StepReviewExport';
import {
  exportLosslessDocxBlob,
  exportRebuiltDocxFromPdfBlob,
  parseDocxTemplateFile,
} from './lib/docxEngine';
import { parsePdfTemplateFile } from './lib/pdfEngine';
import { parseReferenceFile } from './lib/referenceParser';
import { createSampleDocxTemplate, createSampleReferenceFile } from './lib/sampleTemplate';
import {
  auditDocument,
  chunkReferenceFiles,
  sanitizeCsvOrFilename,
  selectRelevantChunks,
} from './lib/audit';
import {
  ApiClientError,
  buildGroundingSummaryApi,
  fixLeakageUnitsApi,
  generateManifestApi,
  rewriteSectionUnitsApi,
  testAndLoadModelsApi,
} from './lib/apiClient';
import type {
  AccuracyMode,
  AvailableModelInfo,
  EvidenceCard,
  GroundingContext,
  LogEntry,
  PreservationManifest,
  ReferenceFile,
  RewriteMode,
  SensitiveAction,
  SessionProject,
  SvgChartSpec,
  TemplateDocument,
  TopicConfig,
  VisualAsset,
  WorkflowStep,
} from './types/workspace';

const FALLBACK_WRITING_MODEL_ORDER = [
  'gemini-3-flash-preview',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-4-argon',
  'gemini-4-carbon',
];

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createLog(
  level: LogEntry['level'],
  step: WorkflowStep,
  message: string,
  sectionId?: string
): LogEntry {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    level,
    step,
    message,
    sectionId,
  };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const SESSION_DRAFT_KEY = 'templateshift_tab_draft_v1';

interface StoredTabDraft {
  savedAt: string;
  activeTab: NavTab;
  model: string;
  accuracyMode: AccuracyMode;
  enableSearchGrounding: boolean;
  concurrency: 1 | 2;
  pacingDelayMs: 0 | 1500 | 3000 | 5000;
  topic: TopicConfig;
  references: ReferenceFile[];
  template: TemplateDocument | null;
  manifest: PreservationManifest | null;
  grounding: GroundingContext | null;
  rewrittenTexts: Record<string, string>;
  logs: LogEntry[];
  slimTemplateOnly?: boolean;
}

function readInitialDraft(): StoredTabDraft | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTabDraft;
    if (!parsed || typeof parsed !== 'object' || (!parsed.template && !parsed.topic?.title)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export default function App() {
  const initialDraftRef = useRef<StoredTabDraft | null>(null);
  if (initialDraftRef.current === null && typeof window !== 'undefined') {
    initialDraftRef.current = readInitialDraft();
  }
  const restored = initialDraftRef.current;

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (!restored?.template) return 'inputs';
    return restored.activeTab || 1;
  });
  const [connectAIOpen, setConnectAIOpen] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(() => {
    if (!restored) return null;
    return restored.slimTemplateOnly
      ? 'Restored your in-tab draft and rewritten text after refresh. Re-upload the original template file before final lossless .docx export.'
      : 'Restored your in-tab draft after refresh. Closing this tab clears everything automatically.';
  });

  const [model, setModel] = useState<string>(() => restored?.model || 'gemini-3-flash-preview');
  const [availableModels, setAvailableModels] = useState<AvailableModelInfo[]>([]);
  const [accuracyMode, setAccuracyMode] = useState<AccuracyMode>(() => restored?.accuracyMode || 'balanced');
  const [enableSearchGrounding, setEnableSearchGrounding] = useState<boolean>(
    () => restored?.enableSearchGrounding ?? true
  );
  const [concurrency, setConcurrency] = useState<1 | 2>(() => (restored?.concurrency === 2 ? 2 : 1));
  const [pacingDelayMs, setPacingDelayMs] = useState<0 | 1500 | 3000 | 5000>(() => {
    const p = restored?.pacingDelayMs;
    return p === 0 || p === 1500 || p === 3000 || p === 5000 ? p : 1500;
  });

  const [connectionStatus, setConnectionStatus] = useState<{
    state: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  const [topic, setTopic] = useState<TopicConfig>(
    () =>
      restored?.topic || {
        title: '',
        notes: '',
        citationStyle: 'Auto-match',
        population: '',
      }
  );
  const [references, setReferences] = useState<ReferenceFile[]>(
    () => (Array.isArray(restored?.references) ? restored!.references : [])
  );
  const [template, setTemplate] = useState<TemplateDocument | null>(() => restored?.template ?? null);
  const [manifest, setManifest] = useState<PreservationManifest | null>(() => restored?.manifest ?? null);
  const [grounding, setGrounding] = useState<GroundingContext | null>(() => restored?.grounding ?? null);
  const [rewrittenTexts, setRewrittenTexts] = useState<Record<string, string>>(
    () => restored?.rewrittenTexts ?? {}
  );
  const [logs, setLogs] = useState<LogEntry[]>(() => (Array.isArray(restored?.logs) ? restored!.logs : []));

  const [isLoadingTemplate, setIsLoadingTemplate] = useState(false);
  const [isLoadingRefs, setIsLoadingRefs] = useState(false);
  const [isGeneratingManifest, setIsGeneratingManifest] = useState(false);
  const [isBuildingGrounding, setIsBuildingGrounding] = useState(false);
  const [isSearchingMore, setIsSearchingMore] = useState(false);
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [isFixingLeakage, setIsFixingLeakage] = useState(false);
  const [isExportingDocx, setIsExportingDocx] = useState(false);
  const [hasModelUnavailableError, setHasModelUnavailableError] = useState(false);
  const [progressText, setProgressText] = useState('');

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [focusedUnitId, setFocusedUnitId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Auto-save active draft to sessionStorage only (survives accidental refresh, wipes when tab closes)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (!template && !topic.title.trim()) {
          window.sessionStorage.removeItem(SESSION_DRAFT_KEY);
          return;
        }
        const fullDraft: StoredTabDraft = {
          savedAt: new Date().toISOString(),
          activeTab,
          model,
          accuracyMode,
          enableSearchGrounding,
          concurrency,
          pacingDelayMs,
          topic,
          references,
          template,
          manifest,
          grounding,
          rewrittenTexts,
          logs: logs.slice(0, 60),
        };
        try {
          window.sessionStorage.setItem(SESSION_DRAFT_KEY, JSON.stringify(fullDraft));
        } catch {
          // Graceful fallback if raw binary/page PNGs exceed tab sessionStorage quota
          const slimTemplate = template
            ? {
                ...template,
                originalDocxBase64: undefined,
                rawXmlEntries: undefined,
                pdfPages: undefined,
                assets: template.assets.map((a) => ({ ...a, dataUrl: '', replacementDataUrl: undefined })),
              }
            : null;
          window.sessionStorage.setItem(
            SESSION_DRAFT_KEY,
            JSON.stringify({ ...fullDraft, template: slimTemplate, slimTemplateOnly: true })
          );
        }
      } catch {
        // Never disrupt active work if browser blocks sessionStorage
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    activeTab,
    model,
    accuracyMode,
    enableSearchGrounding,
    concurrency,
    pacingDelayMs,
    topic,
    references,
    template,
    manifest,
    grounding,
    rewrittenTexts,
    logs,
  ]);

  const handleNewSession = () => {
    abortControllerRef.current?.abort();
    try {
      window.sessionStorage.removeItem(SESSION_DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
    setTopic({ title: '', notes: '', citationStyle: 'Auto-match', population: '' });
    setReferences([]);
    setTemplate(null);
    setManifest(null);
    setGrounding(null);
    setRewrittenTexts({});
    setLogs([]);
    setSelectedSectionId(null);
    setFocusedUnitId(null);
    setErrorBanner(null);
    setSearchNotice(null);
    setSessionNotice(null);
    setProgressText('');
    setActiveTab('inputs');
  };

  const pushLog = useCallback(
    (level: LogEntry['level'], step: WorkflowStep, message: string, sectionId?: string) => {
      setLogs((prev) => [createLog(level, step, message, sectionId), ...prev].slice(0, 120));
    },
    []
  );

  const evidenceCards = grounding?.evidenceCards ?? [];

  // Compute live quality audit whenever template, manifest, rewritten text, or evidence sheet changes
  const audit = useMemo(() => {
    if (!template) return null;
    return auditDocument(template, manifest, rewrittenTexts, evidenceCards);
  }, [template, manifest, rewrittenTexts, evidenceCards]);

  useEffect(() => {
    if (template && template.sections.length > 0 && !selectedSectionId) {
      setSelectedSectionId(template.sections[0].id);
    }
  }, [template, selectedSectionId]);

  const handleTestAndLoadModels = async () => {
    setConnectionStatus({ state: 'testing', message: 'Testing…' });
    try {
      const res = await testAndLoadModelsApi(model);
      setAvailableModels(res.models || []);
      setHasModelUnavailableError(false);
      if (res.modelFallbackUsed && res.model) {
        setModel(res.model);
        if (res.fallbackNotice) pushLog('info', 3, res.fallbackNotice);
      }
      setConnectionStatus({ state: 'ok', message: res.message });
    } catch (err) {
      setConnectionStatus({
        state: 'error',
        message: err instanceof Error ? err.message : 'Connection failed.',
      });
    }
  };

  const handleSwitchToNextWorkingModel = () => {
    const candidates =
      availableModels.length > 0
        ? availableModels.filter((m) => !m.isImageModel).map((m) => m.id)
        : FALLBACK_WRITING_MODEL_ORDER;
    const idx = candidates.indexOf(model);
    const nextModel = candidates[(idx + 1) % candidates.length] || 'gemini-3-flash-preview';
    setModel(nextModel);
    setHasModelUnavailableError(false);
    setErrorBanner(null);
    pushLog('info', 3, `Switched writing model to ${nextModel}.`);
  };

  const handleAddReferenceFiles = async (files: FileList | File[]) => {
    setErrorBanner(null);
    setIsLoadingRefs(true);
    try {
      const parsed: ReferenceFile[] = [];
      for (const file of Array.from(files)) {
        const ref = await parseReferenceFile(file);
        parsed.push(ref);
      }
      setReferences((prev) => [...prev, ...parsed]);
      pushLog('success', 2, `Added ${parsed.length} research paper(s).`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not read research paper.');
    } finally {
      setIsLoadingRefs(false);
    }
  };

  const handleUploadTemplateFile = async (file: File) => {
    setErrorBanner(null);
    setIsLoadingTemplate(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase();
      const doc =
        ext === 'pdf'
          ? await parsePdfTemplateFile(file)
          : await parseDocxTemplateFile(file, file.name);

      setTemplate(doc);
      setManifest(null);
      setGrounding(null);
      setRewrittenTexts({});
      setSelectedSectionId(doc.sections[0]?.id ?? null);
      pushLog(
        'success',
        1,
        `Loaded ${doc.format.toUpperCase()} template "${doc.fileName}" (${doc.pageCount} pages, ${doc.sections.length} sections, ${doc.tables.length} tables, ${doc.assets.length} visuals).`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not inspect template file.');
    } finally {
      setIsLoadingTemplate(false);
    }
  };

  const handleLoadSampleWorkspace = async () => {
    setErrorBanner(null);
    setIsLoadingTemplate(true);
    try {
      const sampleTpl = await createSampleDocxTemplate();
      const sampleRef = createSampleReferenceFile();
      setTemplate(sampleTpl);
      setReferences([sampleRef]);
      setTopic({
        title:
          'A Descriptive Study to Assess Workplace Ergonomics and Musculoskeletal Discomfort Among IT Professionals in Chennai',
        notes:
          'Cross-sectional survey design, formal academic nursing style. Keep Appendix A translated naturally in Tamil and keep institutional/author names locked.',
        citationStyle: 'Vancouver',
        population: 'IT Professionals, Chennai',
      });
      setManifest(null);
      setGrounding(null);
      setRewrittenTexts({});
      setSelectedSectionId(sampleTpl.sections[0]?.id ?? null);
      pushLog('info', 1, 'Loaded sample thesis .docx template and reference evidence summary.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not build sample template.');
    } finally {
      setIsLoadingTemplate(false);
    }
  };

  const handleGenerateManifest = async () => {
    if (!template) return;
    setErrorBanner(null);
    setIsGeneratingManifest(true);
    try {
      const built = await generateManifestApi(template, topic, {
        model,
        accuracyMode,
        enableSearchGrounding,
      });
      setManifest(built);
      if (built.sourceModel && built.sourceModel !== model) {
        setModel(built.sourceModel);
        pushLog('info', 1, `Automatically switched to ${built.sourceModel} because ${model} was rate-limited or busy.`);
      }
      pushLog(
        'success',
        1,
        `Locked ${built.lockedEntities.length} names and flagged ${built.bannedTerms.length} old-topic words to remove.`
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'model_unavailable') {
        setHasModelUnavailableError(true);
      }
      const msg = err instanceof Error ? err.message : 'Template scan failed.';
      setErrorBanner(msg);
      pushLog('error', 1, msg);
    } finally {
      setIsGeneratingManifest(false);
    }
  };

  const handleBuildGrounding = async () => {
    setErrorBanner(null);
    setSearchNotice(null);
    setIsBuildingGrounding(true);
    try {
      const result = await buildGroundingSummaryApi(topic, references, {
        model,
        accuracyMode,
        enableSearchGrounding,
      });
      setGrounding(result.grounding);
      if (result.fallbackNotice && result.modelUsed) {
        setModel(result.modelUsed);
        pushLog('info', 2, result.fallbackNotice);
      }
      if (result.note) setSearchNotice(result.note);
      pushLog(
        result.searchFallbackUsed ? 'warning' : 'success',
        2,
        result.searchFallbackUsed
          ? `Built Evidence Sheet with ${result.grounding.evidenceCards.length} card(s) (live web search quota unavailable — verify citations).`
          : `Built Evidence Sheet with ${result.grounding.evidenceCards.length} verified card(s).`
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'model_unavailable') {
        setHasModelUnavailableError(true);
      }
      const msg = err instanceof Error ? err.message : 'Could not build Evidence Sheet.';
      setErrorBanner(msg);
      pushLog('error', 2, msg);
    } finally {
      setIsBuildingGrounding(false);
    }
  };

  const handleSearchMoreSources = async () => {
    setErrorBanner(null);
    setIsSearchingMore(true);
    try {
      const existingTitles = evidenceCards.map((c) => `${c.authorYear} ${c.journalOrSource}`);
      const result = await buildGroundingSummaryApi(
        topic,
        references,
        {
          model,
          accuracyMode,
          enableSearchGrounding: true,
        },
        { searchMore: true, excludeTitles: existingTitles }
      );
      const more = result.grounding;
      if (result.note) setSearchNotice(result.note);
      setGrounding((prev) => {
        const mergedCards = [
          ...(prev?.evidenceCards ?? []),
          ...more.evidenceCards.filter(
            (nc) => !(prev?.evidenceCards ?? []).some((ec) => ec.keyFact === nc.keyFact)
          ),
        ];
        const mergedCitations = [...(prev?.citations ?? []), ...more.citations];
        const mergedWeb = [...(prev?.webSources ?? []), ...more.webSources];
        return {
          keyFacts: [...(prev?.keyFacts ?? []), ...more.keyFacts],
          citations: mergedCitations,
          evidenceCards: mergedCards,
          searchQueriesUsed: [...(prev?.searchQueriesUsed ?? []), ...more.searchQueriesUsed],
          webSources: mergedWeb,
          builtAt: new Date().toISOString(),
        };
      });
      pushLog('success', 2, `Added ${more.evidenceCards.length} additional source card(s).`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not find more sources.');
    } finally {
      setIsSearchingMore(false);
    }
  };

  const handleUpdateEvidenceCards = (nextCards: EvidenceCard[]) => {
    setGrounding((prev) => ({
      keyFacts: prev?.keyFacts ?? [],
      citations: prev?.citations ?? [],
      evidenceCards: nextCards,
      searchQueriesUsed: prev?.searchQueriesUsed ?? [],
      webSources: prev?.webSources ?? [],
      builtAt: prev?.builtAt ?? new Date().toISOString(),
    }));
  };

  const handleAddSnippedAsset = (asset: VisualAsset) => {
    setTemplate((prev) => (prev ? { ...prev, assets: [...prev.assets, asset] } : prev));
    pushLog('success', 1, `Snipped "${asset.name}" from original PDF page ${asset.pageNumber}.`);
  };

  const handleRemoveAsset = (assetId: string) => {
    setTemplate((prev) =>
      prev ? { ...prev, assets: prev.assets.filter((a) => a.id !== assetId) } : prev
    );
  };

  const handleTogglePdfPageKeepOriginal = (pageNumber: number) => {
    setTemplate((prev) =>
      prev
        ? {
            ...prev,
            pdfPages: (prev.pdfPages ?? []).map((p) =>
              p.pageNumber === pageNumber ? { ...p, keepOriginalPage: !p.keepOriginalPage } : p
            ),
          }
        : prev
    );
  };

  const handleUpdateSectionChartSpec = (sectionId: string, chartSpec: SvgChartSpec | undefined) => {
    updateSectionStatus(sectionId, { chartSpec });
  };

  const updateSectionStatus = (
    sectionId: string,
    patch: Partial<TemplateDocument['sections'][number]>
  ) => {
    setTemplate((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)),
          }
        : prev
    );
  };

  const rewriteSingleSectionInternal = async (
    sectionId: string,
    signal?: AbortSignal,
    rewriteMode: RewriteMode = 'rewrite'
  ): Promise<void> => {
    if (!template) return;
    const section = template.sections.find((s) => s.id === sectionId);
    if (!section) return;

    if (section.keepOriginalUnchanged || (section.sensitive && section.sensitiveAction === 'keep_original')) {
      updateSectionStatus(sectionId, { status: 'skipped', lastError: undefined });
      pushLog('info', 3, `Kept section "${section.title}" unchanged.`, sectionId);
      return;
    }

    const unitIdSet = new Set(section.unitIds);
    const units = template.units.filter((u) => unitIdSet.has(u.id) && !u.locked);
    if (units.length === 0) {
      updateSectionStatus(sectionId, { status: 'skipped', lastError: undefined });
      return;
    }

    updateSectionStatus(sectionId, { status: 'processing', lastError: undefined });

    const lockedEntities = (manifest?.lockedEntities ?? [])
      .filter((e) => e.locked && (manifest?.keepExactNamesLocked ?? true))
      .map((e) => e.value);

    const bannedTerms = (manifest?.bannedTerms ?? [])
      .filter((b) => b.active)
      .map((b) => b.term);

    const allChunks = chunkReferenceFiles(references);
    const selectedChunks = selectRelevantChunks(
      allChunks,
      `${topic.title} ${section.title} ${units.slice(0, 4).map((u) => u.text).join(' ')}`,
      5,
      7000
    );

    const approvedEvidence = evidenceCards.filter((c) => c.included);

    try {
      // Smaller batches keep Gemini fast and prevent truncation on long thesis chapters
      const batchSize = 8;
      let totalUpdated = 0;

      for (let i = 0; i < units.length; i += batchSize) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const batch = units.slice(i, i + batchSize).map((u) => ({
          id: u.id,
          kind: u.kind,
          wordCount: u.wordCount,
          scriptHint: u.scriptHint,
          text:
            rewriteMode === 'rewrite'
              ? u.text
              : rewrittenTexts[u.id] ?? u.text,
        }));

        const res = await rewriteSectionUnitsApi(
          {
            model,
            accuracyMode,
            enableSearchGrounding,
            rewriteMode,
            sectionTitle: section.title,
            sectionKind: section.kind,
            topic,
            lockedEntities,
            bannedTerms,
            evidenceCards: approvedEvidence,
            referenceExcerpts: selectedChunks.map((c) => ({
              fileName: c.fileName,
              isPrimary: c.isPrimary,
              text: c.text,
            })),
            userDataNote: section.userDataNote,
            units: batch,
          },
          signal
        );

        const batchCount = Object.keys(res.replacements).length;
        if (batchCount > 0) {
          // Commit each batch immediately so progress is never lost if a later batch fails or pauses
          setRewrittenTexts((prev) => ({ ...prev, ...res.replacements }));
          totalUpdated += batchCount;
        }
        if (res.fallbackNotice && res.modelUsed) {
          setModel(res.modelUsed);
          pushLog('info', 3, res.fallbackNotice, sectionId);
        }
        if (res.searchFallbackUsed) {
          setSearchNotice(
            'Live Google Search quota is unavailable on this key right now; text was generated without web lookup. Please double-check citations and local statistics.'
          );
        }
        if (i + batchSize < units.length && pacingDelayMs > 0) {
          await sleepMs(pacingDelayMs, signal);
        }
      }

      updateSectionStatus(sectionId, {
        status: 'done',
        lastUpdatedAt: new Date().toISOString(),
        lastError: undefined,
      });
      setHasModelUnavailableError(false);
      pushLog(
        'success',
        3,
        `Updated "${section.title}" (${totalUpdated} text units).`,
        sectionId
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateSectionStatus(sectionId, { status: 'pending' });
        pushLog('warning', 3, `Paused at "${section.title}".`, sectionId);
        return;
      }
      if (err instanceof ApiClientError && err.code === 'model_unavailable') {
        setHasModelUnavailableError(true);
      }
      const msg = err instanceof Error ? err.message : 'Section update failed.';
      updateSectionStatus(sectionId, { status: 'error', lastError: msg });
      pushLog('error', 3, `Failed "${section.title}": ${msg}`, sectionId);
    }
  };

  const handleRunAllSections = async () => {
    if (!template || isRunningAll) return;
    setErrorBanner(null);
    setIsRunningAll(true);
    const ac = new AbortController();
    abortControllerRef.current = ac;

    const pending = template.sections.filter((s) => s.status !== 'done' && s.status !== 'skipped');
    let completed = 0;

    try {
      for (let i = 0; i < pending.length; i += concurrency) {
        if (ac.signal.aborted) break;
        const wave = pending.slice(i, i + concurrency);
        setProgressText(
          `Writing ${wave.map((w) => w.title).join(' & ')} (${completed}/${pending.length})…`
        );
        await Promise.all(wave.map((s) => rewriteSingleSectionInternal(s.id, ac.signal)));
        completed += wave.length;
        if (i + concurrency < pending.length && pacingDelayMs > 0 && !ac.signal.aborted) {
          try {
            await sleepMs(pacingDelayMs, ac.signal);
          } catch {
            break;
          }
        }
      }
      setProgressText('');
      if (!ac.signal.aborted) {
        pushLog('success', 3, 'Finished building all document sections.');
      }
    } finally {
      setIsRunningAll(false);
      abortControllerRef.current = null;
    }
  };

  const handlePauseRunning = () => {
    abortControllerRef.current?.abort();
  };

  const handleFixRemainingLeakages = async () => {
    if (!template || !audit || audit.leakages.length === 0) return;
    setErrorBanner(null);
    setIsFixingLeakage(true);
    try {
      const byUnit = new Map<string, string[]>();
      for (const l of audit.leakages) {
        const list = byUnit.get(l.unitId) ?? [];
        if (!list.includes(l.term)) list.push(l.term);
        byUnit.set(l.unitId, list);
      }

      const items = Array.from(byUnit.entries()).map(([unitId, leakedTerms]) => {
        const unit = template.units.find((u) => u.id === unitId)!;
        return {
          unitId,
          leakedTerms,
          currentText: rewrittenTexts[unitId] ?? unit.text,
          wordCount: unit.wordCount,
          scriptHint: unit.scriptHint,
        };
      });

      const res = await fixLeakageUnitsApi({
        model,
        accuracyMode,
        enableSearchGrounding,
        topic,
        lockedEntities: (manifest?.lockedEntities ?? [])
          .filter((e) => e.locked)
          .map((e) => e.value),
        bannedTerms: (manifest?.bannedTerms ?? [])
          .filter((b) => b.active)
          .map((b) => b.term),
        items,
      });

      setRewrittenTexts((prev) => ({ ...prev, ...res.replacements }));
      pushLog('success', 4, `Cleaned ${Object.keys(res.replacements).length} old-topic passage(s).`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not clean remaining terms.');
    } finally {
      setIsFixingLeakage(false);
    }
  };

  const handleDownloadDocx = async () => {
    if (!template) return;
    setIsExportingDocx(true);
    setErrorBanner(null);
    try {
      const canPatchLosslessly =
        template.format === 'docx' &&
        Boolean(template.originalDocxBase64) &&
        Boolean(template.rawXmlEntries);

      let blob: Blob;
      let modeLabel: string;
      if (canPatchLosslessly) {
        try {
          blob = await exportLosslessDocxBlob(template, rewrittenTexts, { replaceHeaderFooter: true });
          modeLabel = 'lossless XML';
        } catch {
          // Safe fallback so export always delivers a usable .docx file
          blob = await exportRebuiltDocxFromPdfBlob(
            template,
            rewrittenTexts,
            topic.title || template.fileName
          );
          modeLabel = 'rebuilt A4 DOCX';
        }
      } else {
        blob = await exportRebuiltDocxFromPdfBlob(
          template,
          rewrittenTexts,
          topic.title || template.fileName
        );
        modeLabel = 'rebuilt A4 DOCX';
      }

      const safeBase = sanitizeCsvOrFilename(
        topic.title.slice(0, 60) || template.fileName.replace(/\.[^.]+$/, '')
      );
      triggerBlobDownload(blob, `${safeBase}_TemplateShift.docx`);
      pushLog('success', 4, `Exported "${safeBase}_TemplateShift.docx" (${modeLabel}).`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handleSaveProject = () => {
    const payload: SessionProject = {
      version: 3,
      savedAt: new Date().toISOString(),
      model,
      accuracyMode,
      enableSearchGrounding,
      concurrency,
      pacingDelayMs,
      topic,
      references,
      template,
      manifest,
      grounding,
      rewrittenTexts,
      activeStep: activeTab === 'inputs' ? 1 : activeTab,
      logs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const name = sanitizeCsvOrFilename(topic.title.slice(0, 48) || 'templateshift_session');
    triggerBlobDownload(blob, `${name}.json`);
    pushLog('info', 4, `Saved progress to "${name}.json".`);
  };

  const handleLoadProjectFile = async (file: File) => {
    setErrorBanner(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SessionProject;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3)
      ) {
        throw new Error('Unrecognized TemplateShift AI session file.');
      }
      if (parsed.model) setModel(parsed.model);
      if (parsed.accuracyMode) setAccuracyMode(parsed.accuracyMode);
      setEnableSearchGrounding(Boolean(parsed.enableSearchGrounding ?? true));
      setConcurrency(parsed.concurrency === 2 ? 2 : 1);
      if (
        parsed.pacingDelayMs === 0 ||
        parsed.pacingDelayMs === 1500 ||
        parsed.pacingDelayMs === 3000 ||
        parsed.pacingDelayMs === 5000
      ) {
        setPacingDelayMs(parsed.pacingDelayMs);
      }
      setTopic(parsed.topic || { title: '', notes: '', citationStyle: 'Auto-match' });
      setReferences(Array.isArray(parsed.references) ? parsed.references : []);
      setTemplate(parsed.template ?? null);
      setManifest(parsed.manifest ?? null);
      setGrounding(
        parsed.grounding
          ? {
              ...parsed.grounding,
              evidenceCards: Array.isArray(parsed.grounding.evidenceCards)
                ? parsed.grounding.evidenceCards
                : [],
            }
          : null
      );
      setRewrittenTexts(parsed.rewrittenTexts ?? {});
      setLogs(Array.isArray(parsed.logs) ? parsed.logs : []);
      const rawStep = Number(parsed.activeStep || 1);
      const mappedStep: WorkflowStep = rawStep >= 4 ? 4 : (Math.max(1, Math.min(4, rawStep)) as WorkflowStep);
      setActiveTab(parsed.template ? mappedStep : 'inputs');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not load session file.');
    }
  };

  const handleUpdateAssetAction = (
    assetId: string,
    action: SensitiveAction,
    locked?: boolean,
    replacementDataUrl?: string
  ) => {
    setTemplate((prev) =>
      prev
        ? {
            ...prev,
            assets: prev.assets.map((a) =>
              a.id === assetId
                ? {
                    ...a,
                    action,
                    locked: locked ?? a.locked,
                    replacementDataUrl: replacementDataUrl ?? a.replacementDataUrl,
                  }
                : a
            ),
          }
        : prev
    );
  };

  const handleUpdateSectionAction = (sectionId: string, action: SensitiveAction) => {
    updateSectionStatus(sectionId, {
      sensitiveAction: action,
      keepOriginalUnchanged: action === 'keep_original',
      status: action === 'keep_original' ? 'skipped' : 'pending',
    });
  };

  const handleToggleSectionKeepOriginal = (sectionId: string, keep: boolean) => {
    updateSectionStatus(sectionId, {
      keepOriginalUnchanged: keep,
      status: keep ? 'skipped' : 'pending',
      lastError: undefined,
    });
  };

  const handleJumpToUnit = (sectionId: string, unitId: string) => {
    setSelectedSectionId(sectionId);
    setFocusedUnitId(unitId);
    setTimeout(() => {
      document
        .getElementById(`editor-unit-${unitId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  const stepDone = (step: WorkflowStep): boolean => {
    switch (step) {
      case 1:
        return Boolean(manifest);
      case 2:
        return evidenceCards.some((c) => c.included);
      case 3:
        return Boolean(
          template &&
            template.sections.length > 0 &&
            template.sections.every((s) => s.status === 'done' || s.status === 'skipped')
        );
      case 4:
        return Boolean(audit && audit.leakages.length === 0 && audit.rewrittenUnits > 0);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        completedSteps={{
          1: stepDone(1),
          2: stepDone(2),
          3: stepDone(3),
          4: stepDone(4),
        }}
        connectionState={connectionStatus.state}
        onOpenConnectAI={() => setConnectAIOpen(true)}
        onSaveProject={handleSaveProject}
        onLoadProjectFile={handleLoadProjectFile}
        onNewSession={handleNewSession}
        hasTemplate={Boolean(template)}
      />

      <ConnectAIDrawer
        open={connectAIOpen}
        onClose={() => setConnectAIOpen(false)}
        model={model}
        onChangeModel={setModel}
        availableModels={availableModels}
        accuracyMode={accuracyMode}
        onChangeAccuracyMode={setAccuracyMode}
        enableSearchGrounding={enableSearchGrounding}
        onToggleSearchGrounding={setEnableSearchGrounding}
        connectionStatus={connectionStatus}
        onTestAndLoadModels={handleTestAndLoadModels}
        onSwitchToNextWorkingModel={handleSwitchToNextWorkingModel}
      />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
        {sessionNotice && (
          <div className="no-print mb-5 px-4 py-2.5 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-3 text-xs text-indigo-900">
            <span>{sessionNotice}</span>
            <button
              type="button"
              onClick={() => setSessionNotice(null)}
              className="font-medium text-indigo-800 hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
        {activeTab === 'inputs' && (
          <StepInputs
            topic={topic}
            onChangeTopic={setTopic}
            references={references}
            onAddReferenceFiles={handleAddReferenceFiles}
            onTogglePrimaryRef={(id) =>
              setReferences((prev) =>
                prev.map((r) =>
                  r.id === id ? { ...r, isPrimaryCitationSource: !r.isPrimaryCitationSource } : r
                )
              )
            }
            onRemoveRef={(id) => setReferences((prev) => prev.filter((r) => r.id !== id))}
            template={template}
            onUploadTemplateFile={handleUploadTemplateFile}
            onClearTemplate={() => {
              setTemplate(null);
              setManifest(null);
              setGrounding(null);
              setRewrittenTexts({});
              setSelectedSectionId(null);
            }}
            onLoadSampleWorkspace={handleLoadSampleWorkspace}
            isLoadingTemplate={isLoadingTemplate}
            isLoadingRefs={isLoadingRefs}
            onProceedToManifest={() => setActiveTab(1)}
            errorMessage={errorBanner}
          />
        )}

        {activeTab === 1 && (
          <StepManifest
            template={template}
            manifest={manifest}
            isGenerating={isGeneratingManifest}
            errorMessage={errorBanner}
            onGenerateManifest={handleGenerateManifest}
            onUpdateManifest={setManifest}
            onUpdateAssetAction={handleUpdateAssetAction}
            onUpdateSectionAction={handleUpdateSectionAction}
            onToggleSectionKeepOriginal={handleToggleSectionKeepOriginal}
            onTogglePdfPageKeepOriginal={handleTogglePdfPageKeepOriginal}
            onAddSnippedAsset={handleAddSnippedAsset}
            onRemoveAsset={handleRemoveAsset}
            onNext={() => setActiveTab(2)}
          />
        )}

        {activeTab === 2 && (
          <StepGrounding
            topic={topic}
            references={references}
            enableSearchGrounding={enableSearchGrounding}
            onToggleSearchGrounding={setEnableSearchGrounding}
            grounding={grounding}
            isBuilding={isBuildingGrounding}
            isSearchingMore={isSearchingMore}
            errorMessage={errorBanner}
            searchNotice={searchNotice}
            onBuildGrounding={handleBuildGrounding}
            onSearchMoreSources={handleSearchMoreSources}
            onUpdateEvidenceCards={handleUpdateEvidenceCards}
            onNext={() => setActiveTab(3)}
          />
        )}

        {activeTab === 3 && (
          <StepRewrite
            template={template}
            hasManifest={Boolean(manifest)}
            approvedEvidenceCount={evidenceCards.filter((c) => c.included).length}
            activeModel={model}
            hasModelUnavailableError={hasModelUnavailableError}
            onSwitchToNextWorkingModel={handleSwitchToNextWorkingModel}
            concurrency={concurrency}
            onChangeConcurrency={setConcurrency}
            pacingDelayMs={pacingDelayMs}
            onChangePacingDelay={setPacingDelayMs}
            isRunningAll={isRunningAll}
            progressText={progressText}
            logs={logs}
            onRunAllSections={handleRunAllSections}
            onPauseRunning={handlePauseRunning}
            onRewriteSingleSection={(id) => rewriteSingleSectionInternal(id)}
            onUpdateSectionAction={handleUpdateSectionAction}
            onToggleSectionKeepOriginal={handleToggleSectionKeepOriginal}
            onUpdateSectionDataNote={(sectionId, note) =>
              updateSectionStatus(sectionId, { userDataNote: note })
            }
            onNext={() => setActiveTab(4)}
          />
        )}

        {activeTab === 4 && (
          <StepReviewExport
            template={template}
            topic={topic}
            audit={audit}
            rewrittenTexts={rewrittenTexts}
            selectedSectionId={selectedSectionId}
            focusedUnitId={focusedUnitId}
            isFixingLeakage={isFixingLeakage}
            onSelectSection={(id) => {
              setSelectedSectionId(id);
              setFocusedUnitId(null);
            }}
            onJumpToUnit={handleJumpToUnit}
            onEditUnitText={(unitId, nextText) =>
              setRewrittenTexts((prev) => ({ ...prev, [unitId]: nextText }))
            }
            onResetUnit={(unitId) =>
              setRewrittenTexts((prev) => {
                const copy = { ...prev };
                delete copy[unitId];
                return copy;
              })
            }
            onRunSectionWithMode={(id, mode) =>
              rewriteSingleSectionInternal(id, undefined, mode)
            }
            onFixRemainingLeakages={handleFixRemainingLeakages}
            onDownloadDocx={handleDownloadDocx}
            isExportingDocx={isExportingDocx}
            isBuildingRemaining={isRunningAll}
            errorMessage={errorBanner}
            onBuildRemainingSections={handleRunAllSections}
            onUpdateSectionChartSpec={handleUpdateSectionChartSpec}
            onSaveProject={handleSaveProject}
          />
        )}
      </main>

      <footer className="no-print border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>TemplateShift AI · Lossless document adaptation</span>
          <span>Preserves formatting, emblems, headers, footers &amp; locked names</span>
        </div>
      </footer>
    </div>
  );
}
