import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  GitBranch,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
} from 'lucide-react';
import type {
  AuditResult,
  RewriteMode,
  SvgChartSpec,
  TemplateDocument,
  TextUnit,
  TopicConfig,
} from '../types/workspace';
import { computeWordDiff } from '../lib/diff';
import { countWords } from '../lib/docxXml';
import { buildSvgMarkupString, SvgChartPreview } from '../lib/svgChartRenderer';
import { sanitizeCsvOrFilename } from '../lib/audit';

type ReviewViewMode = 'side-by-side' | 'diff' | 'a4-preview';

interface StepReviewExportProps {
  template: TemplateDocument | null;
  topic: TopicConfig;
  audit: AuditResult | null;
  rewrittenTexts: Record<string, string>;
  selectedSectionId: string | null;
  focusedUnitId: string | null;
  isFixingLeakage: boolean;
  onSelectSection: (sectionId: string) => void;
  onJumpToUnit: (sectionId: string, unitId: string) => void;
  onEditUnitText: (unitId: string, nextText: string) => void;
  onResetUnit: (unitId: string) => void;
  onRunSectionWithMode: (sectionId: string, mode: RewriteMode) => Promise<void>;
  onFixRemainingLeakages: () => Promise<void>;
  onDownloadDocx: () => Promise<void>;
  isExportingDocx: boolean;
  isBuildingRemaining?: boolean;
  errorMessage?: string | null;
  onBuildRemainingSections?: () => Promise<void>;
  onUpdateSectionChartSpec: (sectionId: string, chartSpec: SvgChartSpec | undefined) => void;
  onSaveProject: () => void;
}

export const StepReviewExport: React.FC<StepReviewExportProps> = ({
  template,
  topic,
  audit,
  rewrittenTexts,
  selectedSectionId,
  focusedUnitId,
  isFixingLeakage,
  onSelectSection,
  onJumpToUnit,
  onEditUnitText,
  onResetUnit,
  onRunSectionWithMode,
  onFixRemainingLeakages,
  onDownloadDocx,
  isExportingDocx,
  isBuildingRemaining,
  errorMessage,
  onBuildRemainingSections,
  onUpdateSectionChartSpec,
  onSaveProject,
}) => {
  const [viewMode, setViewMode] = useState<ReviewViewMode>('side-by-side');
  const [auditPanel, setAuditPanel] = useState<'none' | 'leakages' | 'actions'>('none');
  const [flowchartOpen, setFlowchartOpen] = useState(false);
  const [draftFlowTitle, setDraftFlowTitle] = useState('');
  const [draftFlowSubtitle, setDraftFlowSubtitle] = useState('');
  const [draftFlowNote, setDraftFlowNote] = useState('');
  const [draftFlowSteps, setDraftFlowSteps] = useState<Array<{ label: string; note: string }>>([]);

  const activeSection = useMemo(() => {
    if (!template || template.sections.length === 0) return null;
    return template.sections.find((s) => s.id === selectedSectionId) ?? template.sections[0];
  }, [template, selectedSectionId]);

  const activeUnits = useMemo(() => {
    if (!template || !activeSection) return [];
    const set = new Set(activeSection.unitIds);
    return template.units.filter((u) => set.has(u.id));
  }, [template, activeSection]);

  const pagesForPrint = useMemo(() => {
    if (!template) return [];
    const byPage = new Map<number, TextUnit[]>();
    for (const u of template.units) {
      if (u.kind === 'header' || u.kind === 'footer') continue;
      const list = byPage.get(u.pageNumber) ?? [];
      list.push(u);
      byPage.set(u.pageNumber, list);
    }
    for (const pg of template.pdfPages ?? []) {
      if (pg.keepOriginalPage && !byPage.has(pg.pageNumber)) {
        byPage.set(pg.pageNumber, []);
      }
    }
    return Array.from(byPage.entries()).sort((a, b) => a[0] - b[0]);
  }, [template]);

  if (!template) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
        Load a template document first to review and export.
      </div>
    );
  }

  const handleDownloadSvg = (spec: NonNullable<NonNullable<typeof activeSection>['chartSpec']>) => {
    const svgStr = buildSvgMarkupString(spec);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeCsvOrFilename(spec.title)}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const deriveFlowStepsFromText = (texts: string[]): Array<{ label: string; note: string }> => {
    const cleaned = texts
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) {
      return [
        { label: 'Define Problem', note: 'Study objective' },
        { label: 'Sample & Tool', note: 'Participants' },
        { label: 'Data Collection', note: 'Survey / audit' },
        { label: 'Analysis', note: 'Summary stats' },
      ];
    }
    const sentences = cleaned
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12);
    const chosen = sentences.slice(0, 4);
    if (chosen.length < 2) {
      const clauses = cleaned
        .split(/[,;:]\s+/)
        .map((c) => c.trim())
        .filter((c) => c.length >= 6);
      chosen.splice(0, chosen.length, ...clauses.slice(0, 4));
    }
    return (chosen.length > 0 ? chosen : ['Study Input', 'Data Collection', 'Analysis']).map(
      (s, idx) => {
        const words = s.split(/\s+/);
        const label = words.slice(0, 3).join(' ').replace(/[.,;:]+$/, '');
        const note = words.slice(3, 6).join(' ').replace(/[.,;:]+$/, '') || `Stage ${idx + 1}`;
        return {
          label: label.slice(0, 22) || `Stage ${idx + 1}`,
          note: note.slice(0, 22),
        };
      }
    );
  };

  const openFlowchartEditor = () => {
    if (!activeSection) return;
    if (activeSection.chartSpec) {
      setDraftFlowTitle(activeSection.chartSpec.title);
      setDraftFlowSubtitle(activeSection.chartSpec.subtitle);
      setDraftFlowNote(activeSection.chartSpec.dataSourceNote);
      setDraftFlowSteps(
        activeSection.chartSpec.items.map((it) => ({
          label: it.label,
          note: it.note ?? '',
        }))
      );
    } else {
      const texts = activeUnits
        .filter((u) => u.kind !== 'heading')
        .map((u) => (!u.locked && rewrittenTexts[u.id] ? rewrittenTexts[u.id] : u.text));
      setDraftFlowTitle(`${activeSection.title} — Flowchart`.slice(0, 64));
      setDraftFlowSubtitle((topic.title || 'Adapted study workflow').slice(0, 72));
      setDraftFlowNote('Generated locally from section text (no external image API).');
      setDraftFlowSteps(deriveFlowStepsFromText(texts));
    }
    setFlowchartOpen(true);
  };

  const handleAutoFillFlowSteps = () => {
    const texts = activeUnits
      .filter((u) => u.kind !== 'heading')
      .map((u) => (!u.locked && rewrittenTexts[u.id] ? rewrittenTexts[u.id] : u.text));
    setDraftFlowSteps(deriveFlowStepsFromText(texts));
  };

  const handleSaveFlowchart = () => {
    if (!activeSection) return;
    const validSteps = draftFlowSteps
      .map((st, idx) => ({
        label: st.label.trim() || `Step ${idx + 1}`,
        note: st.note.trim(),
        value: idx + 1,
      }))
      .slice(0, 6);
    if (validSteps.length === 0) return;
    const spec: SvgChartSpec = {
      id: activeSection.chartSpec?.id ?? `local-flow-${activeSection.id}-${Date.now()}`,
      title: draftFlowTitle.trim() || `${activeSection.title} Flowchart`,
      subtitle: draftFlowSubtitle.trim() || 'Study workflow diagram',
      chartType: 'process_flow',
      dataSourceNote: draftFlowNote.trim() || 'Local vector flowchart',
      items: validSteps,
    };
    onUpdateSectionChartSpec(activeSection.id, spec);
    setFlowchartOpen(false);
  };

  const keptOrReplacedVisuals = template.assets.filter(
    (a) =>
      (a.isSnippedFromPdf && Boolean(a.dataUrl)) ||
      (a.action === 'upload_replacement' && Boolean(a.replacementDataUrl))
  );

  const renderA4Pages = () => {
    const emblemAsset = template.assets.find(
      (a) => a.category === 'LOGO_SEAL' && (a.replacementDataUrl || a.dataUrl)
    );
    const headerLine = template.headerPreview[0] || '';
    const footerLine = template.footerPreview[0] || '';
    const pdfPageByNum = new Map((template.pdfPages ?? []).map((p) => [p.pageNumber, p]));

    return pagesForPrint.map(([pageNum, units]) => {
      const frozenPdfPage = pdfPageByNum.get(pageNum);
      if (frozenPdfPage?.keepOriginalPage && frozenPdfPage.dataUrl) {
        return (
          <article key={pageNum} className="a4-page flex flex-col items-center justify-center">
            <img
              src={frozenPdfPage.dataUrl}
              alt={`Original PDF page ${pageNum}`}
              className="w-full h-full object-contain"
            />
          </article>
        );
      }

      const pageCharts = template.sections.filter(
        (s) => s.chartSpec && s.pageStart <= pageNum && s.pageEnd >= pageNum
      );

      const pageVisuals = keptOrReplacedVisuals.filter(
        (a) => a.pageNumber === pageNum && a.category !== 'LOGO_SEAL'
      );

      const blocks: Array<
        { type: 'unit'; unit: TextUnit } | { type: 'table'; tableId: string; cells: TextUnit[] }
      > = [];
      let i = 0;
      while (i < units.length) {
        const u = units[i];
        if (u.kind === 'table_cell' && u.tableId) {
          const tableId = u.tableId;
          const cells: TextUnit[] = [];
          while (i < units.length && units[i].tableId === tableId) {
            cells.push(units[i]);
            i += 1;
          }
          blocks.push({ type: 'table', tableId, cells });
          continue;
        }
        blocks.push({ type: 'unit', unit: u });
        i += 1;
      }

      return (
        <article key={pageNum} className="a4-page">
          {headerLine && (
            <div className="text-[10px] text-slate-500 text-right border-b border-slate-200 pb-2 mb-5">
              {headerLine}
            </div>
          )}

          {pageNum === 1 && emblemAsset && (emblemAsset.replacementDataUrl || emblemAsset.dataUrl) && (
            <div className="flex justify-center mb-6">
              <img
                src={emblemAsset.replacementDataUrl || emblemAsset.dataUrl}
                alt={emblemAsset.name}
                referrerPolicy="no-referrer"
                className="h-24 w-auto object-contain"
              />
            </div>
          )}

          <div className="flex-1 space-y-3 text-[12pt] leading-relaxed text-slate-900">
            {blocks.map((block, bIdx) => {
              if (block.type === 'table') {
                const rowMap = new Map<number, TextUnit[]>();
                for (const c of block.cells) {
                  const r = c.rowIndex ?? 0;
                  const arr = rowMap.get(r) ?? [];
                  arr.push(c);
                  rowMap.set(r, arr);
                }
                const rows = Array.from(rowMap.entries()).sort((a, b) => a[0] - b[0]);
                return (
                  <table key={`${block.tableId}-${bIdx}`} className="w-full border-collapse my-4 text-[10pt]">
                    <tbody>
                      {rows.map(([rIdx, rCells]) => (
                        <tr key={rIdx}>
                          {rCells
                            .sort((a, b) => (a.colIndex ?? 0) - (b.colIndex ?? 0))
                            .map((cell) => {
                              const txt =
                                !cell.locked && rewrittenTexts[cell.id]
                                  ? rewrittenTexts[cell.id]
                                  : cell.text;
                              const CellTag = rIdx === 0 ? 'th' : 'td';
                              return (
                                <CellTag
                                  key={cell.id}
                                  className={`border border-slate-300 px-2.5 py-1.5 text-left ${
                                    rIdx === 0 ? 'bg-slate-100 font-semibold' : ''
                                  }`}
                                >
                                  {txt}
                                </CellTag>
                              );
                            })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              }

              const u = block.unit;
              const txt = !u.locked && rewrittenTexts[u.id] ? rewrittenTexts[u.id] : u.text;
              const alignClass =
                u.style?.alignment === 'center'
                  ? 'text-center'
                  : u.style?.alignment === 'right'
                  ? 'text-right'
                  : u.style?.alignment === 'justify'
                  ? 'text-justify'
                  : 'text-left';

              if (u.kind === 'heading') {
                return (
                  <h2
                    key={u.id}
                    className={`font-bold text-slate-900 ${alignClass} ${
                      u.headingLevel === 1 ? 'text-[15pt] mt-4 mb-2' : 'text-[12.5pt] mt-3 mb-1'
                    }`}
                  >
                    {txt}
                  </h2>
                );
              }
              if (u.kind === 'caption') {
                return (
                  <p key={u.id} className={`text-[10pt] italic text-slate-600 ${alignClass}`}>
                    {txt}
                  </p>
                );
              }
              return (
                <p
                  key={u.id}
                  className={`${alignClass} ${u.style?.bold ? 'font-semibold' : ''} ${
                    u.style?.italic ? 'italic' : ''
                  }`}
                >
                  {txt}
                </p>
              );
            })}

            {pageVisuals.map((asset) => {
              const src =
                asset.action === 'upload_replacement' && asset.replacementDataUrl
                  ? asset.replacementDataUrl
                  : asset.dataUrl;
              if (!src) return null;
              return (
                <figure key={asset.id} className="my-5 p-3 border border-slate-200 rounded-lg bg-white text-center">
                  <img
                    src={src}
                    alt={asset.name}
                    referrerPolicy="no-referrer"
                    className="max-h-[340px] mx-auto object-contain"
                  />
                  <figcaption className="text-[9.5pt] italic text-slate-600 mt-2">
                    {asset.name}
                  </figcaption>
                </figure>
              );
            })}

            {pageCharts.map((sec) =>
              sec.chartSpec ? (
                <div key={sec.chartSpec.id} className="pt-4">
                  <SvgChartPreview spec={sec.chartSpec} />
                </div>
              ) : null
            )}
          </div>

          <div className="mt-6 pt-2 border-t border-slate-200 flex items-center justify-between text-[9.5px] text-slate-500">
            <span className="truncate">{footerLine || topic.title}</span>
            <span className="tabular-nums shrink-0 ml-4">Page {pageNum}</span>
          </div>
        </article>
      );
    });
  };

  return (
    <>
      <div className="no-print space-y-6">
        {/* Header & Export Actions */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              4. Review &amp; Export
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {template.format === 'docx'
                ? 'Lossless .docx export keeps margins, fonts, word/media/* emblems, headers, and footers untouched byte-for-byte.'
                : 'Rebuilt A4 .docx and print-ready PDF preserve extracted emblems, snipped graphics, frozen original pages, and local flowcharts.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onSaveProject}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>Save Progress</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save A4 PDF</span>
            </button>
            <button
              type="button"
              onClick={onDownloadDocx}
              disabled={isExportingDocx}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap"
            >
              {isExportingDocx ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download Edited .docx</span>
            </button>
          </div>
        </div>

        {errorMessage && (
          <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            {errorMessage}
          </div>
        )}

        {(() => {
          const unfinished = template.sections.filter((s) => s.status !== 'done' && s.status !== 'skipped');
          if (unfinished.length === 0) return null;
          return (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
              <span>
                <strong>{unfinished.length}</strong> section{unfinished.length === 1 ? '' : 's'} still show original template text. You can export your .docx now (untouched sections stay intact) or finish building them automatically.
              </span>
              {onBuildRemainingSections && (
                <button
                  type="button"
                  onClick={onBuildRemainingSections}
                  disabled={isBuildingRemaining}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isBuildingRemaining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{isBuildingRemaining ? 'Building…' : 'Build Remaining Sections'}</span>
                </button>
              )}
            </div>
          );
        })()}

        {/* Concise Quality Audit Summary Bar */}
        {audit && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-slate-200 lg:divide-x">
              {/* Old-topic words left */}
              <div className="p-4 flex items-center justify-between gap-2 border-b border-r lg:border-b-0 lg:border-r-0 border-slate-200">
                <div>
                  <div className="text-xs font-medium text-slate-500">Old-topic words left</div>
                  <div
                    className={`mt-1 text-xl font-bold tabular-nums ${
                      audit.leakages.length === 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {audit.leakages.length}
                  </div>
                </div>
                {audit.leakages.length > 0 ? (
                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      onClick={onFixRemainingLeakages}
                      disabled={isFixingLeakage}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      {isFixingLeakage ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wrench className="w-3 h-3" />
                      )}
                      <span>Clean Remaining</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAuditPanel((p) => (p === 'leakages' ? 'none' : 'leakages'))
                      }
                      className="inline-flex items-center gap-0.5 text-[11px] text-slate-600 hover:text-slate-900"
                    >
                      <span>View</span>
                      {auditPanel === 'leakages' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                )}
              </div>

              {/* Locked names, logos & seals */}
              <div className="p-4 flex items-center justify-between gap-2 border-b lg:border-b-0 border-slate-200">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    Locked names, logos &amp; seals intact
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold tabular-nums ${
                      audit.lockedVisualsIntact === audit.lockedVisualsTotal
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {audit.lockedVisualsIntact} / {audit.lockedVisualsTotal}
                  </div>
                </div>
                <CheckCircle2
                  className={`w-5 h-5 shrink-0 ${
                    audit.lockedVisualsIntact === audit.lockedVisualsTotal
                      ? 'text-emerald-600'
                      : 'text-amber-500'
                  }`}
                />
              </div>

              {/* Evidence-backed sources linked */}
              <div className="p-4 flex items-center justify-between gap-2 border-r lg:border-r-0 border-slate-200">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    Evidence-backed sources linked
                  </div>
                  <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                    {audit.evidenceSourcesLinked}
                  </div>
                </div>
                <Sparkles className="w-5 h-5 text-indigo-600 shrink-0" />
              </div>

              {/* Student action items remaining */}
              <div className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    Student action items remaining
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold tabular-nums ${
                      audit.studentActionItemsCount === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {audit.studentActionItemsCount}
                  </div>
                </div>
                {audit.placeholders.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setAuditPanel((p) => (p === 'actions' ? 'none' : 'actions'))}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-800 hover:underline whitespace-nowrap"
                  >
                    <span>Review</span>
                    {auditPanel === 'actions' ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                )}
              </div>
            </div>

            {auditPanel === 'leakages' && audit.leakages.length > 0 && (
              <div className="border-t border-slate-200 bg-red-50/40 p-4 max-h-56 overflow-y-auto space-y-2">
                <div className="text-xs font-semibold text-red-900">
                  Old-topic words to clean (click to jump &amp; edit)
                </div>
                <ul className="divide-y divide-red-100">
                  {audit.leakages.map((l) => (
                    <li key={l.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-red-800">&ldquo;{l.term}&rdquo;</span>
                        <span className="text-slate-500"> · {l.sectionTitle} (p.{l.pageNumber})</span>
                        <p className="text-slate-600 truncate mt-0.5">{l.snippet}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('side-by-side');
                          onJumpToUnit(l.sectionId, l.unitId);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-white border border-indigo-200 rounded-md hover:bg-indigo-50 shrink-0"
                      >
                        <span>Jump</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {auditPanel === 'actions' && audit.placeholders.length > 0 && (
              <div className="border-t border-slate-200 bg-amber-50/40 p-4 max-h-56 overflow-y-auto space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Items needing your real data or local verification</span>
                </div>
                <ul className="divide-y divide-amber-100">
                  {audit.placeholders.map((p, idx) => (
                    <li key={`${p.unitId}-${idx}`} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-amber-900">{p.sectionTitle} (p.{p.pageNumber})</span>
                        <p className="text-slate-700 truncate mt-0.5">{p.text}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('side-by-side');
                          onJumpToUnit(p.sectionId, p.unitId);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-white border border-indigo-200 rounded-md hover:bg-indigo-50 shrink-0"
                      >
                        <span>Jump</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {/* View Mode Switcher + Quick Section Rewrite Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'side-by-side', label: 'Side-by-Side Editor' },
                { id: 'diff', label: 'Inline Diff' },
                { id: 'a4-preview', label: 'A4 Print Preview' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ts-transition ${
                  viewMode === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeSection && viewMode !== 'a4-preview' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openFlowchartEditor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>{activeSection.chartSpec ? 'Edit Local Flowchart' : 'Add Local Flowchart'}</span>
              </button>
              <button
                type="button"
                onClick={() => onRunSectionWithMode(activeSection.id, 'shorten')}
                disabled={activeSection.status === 'processing' || Boolean(activeSection.keepOriginalUnchanged)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
              >
                Shorten
              </button>
              <button
                type="button"
                onClick={() => onRunSectionWithMode(activeSection.id, 'more_formal')}
                disabled={activeSection.status === 'processing' || Boolean(activeSection.keepOriginalUnchanged)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
              >
                More Formal
              </button>
              <button
                type="button"
                onClick={() => onRunSectionWithMode(activeSection.id, 'rewrite')}
                disabled={activeSection.status === 'processing' || Boolean(activeSection.keepOriginalUnchanged)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 whitespace-nowrap disabled:opacity-60"
              >
                {activeSection.status === 'processing' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Regenerate</span>
              </button>
            </div>
          )}
        </div>

        {viewMode === 'a4-preview' ? (
          <div className="bg-slate-200/70 rounded-xl p-6 overflow-x-auto">{renderA4Pages()}</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Section Sidebar */}
            <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 text-xs font-semibold text-slate-600">
                Sections ({template.sections.length})
              </div>
              <ul className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
                {template.sections.map((sec) => {
                  const selected = activeSection?.id === sec.id;
                  return (
                    <li key={sec.id}>
                      <button
                        type="button"
                        onClick={() => onSelectSection(sec.id)}
                        className={`w-full text-left px-4 py-3 ts-transition ${
                          selected ? 'bg-indigo-50 text-indigo-900' : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="text-xs font-semibold line-clamp-2">{sec.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          p.{sec.pageStart} · {sec.status}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>

            {/* Editor / Diff Panel */}
            <div className="lg:col-span-9 space-y-4">
              {flowchartOpen && activeSection && (
                <div className="bg-white border border-indigo-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Local Study Flowchart (Zero API Calls)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Edit labels manually or derive them straight from &ldquo;{activeSection.title}&rdquo;. Renders as crisp SVG in preview and embeds into rebuilt .docx exports.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleAutoFillFlowSteps}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Auto-fill from section text</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={draftFlowTitle}
                      onChange={(e) => setDraftFlowTitle(e.target.value)}
                      placeholder="Flowchart title"
                      aria-label="Flowchart title"
                      className="px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md"
                    />
                    <input
                      type="text"
                      value={draftFlowSubtitle}
                      onChange={(e) => setDraftFlowSubtitle(e.target.value)}
                      placeholder="Subtitle"
                      aria-label="Flowchart subtitle"
                      className="px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md"
                    />
                  </div>

                  <div className="space-y-2">
                    {draftFlowSteps.map((step, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-500 w-12 shrink-0">
                          Step {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={step.label}
                          onChange={(e) =>
                            setDraftFlowSteps((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, label: e.target.value } : it))
                            )
                          }
                          placeholder="Short label"
                          aria-label={`Step ${idx + 1} label`}
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={step.note}
                          onChange={(e) =>
                            setDraftFlowSteps((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, note: e.target.value } : it))
                            )
                          }
                          placeholder="Optional note"
                          aria-label={`Step ${idx + 1} note`}
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraftFlowSteps((prev) => prev.filter((_, i) => i !== idx))
                          }
                          disabled={draftFlowSteps.length <= 2}
                          aria-label={`Remove step ${idx + 1}`}
                          className="p-1.5 text-slate-500 hover:text-red-700 disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftFlowSteps((prev) =>
                          prev.length < 6 ? [...prev, { label: `Stage ${prev.length + 1}`, note: '' }] : prev
                        )
                      }
                      disabled={draftFlowSteps.length >= 6}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Step</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setFlowchartOpen(false)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveFlowchart}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 rounded-md hover:bg-indigo-800"
                      >
                        Attach Flowchart
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeSection?.chartSpec && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">Attached Local SVG Flowchart / Chart</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={openFlowchartEditor}
                        className="text-xs font-medium text-slate-700 hover:underline"
                      >
                        Edit Labels
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSvg(activeSection.chartSpec!)}
                        className="text-xs font-medium text-indigo-700 hover:underline"
                      >
                        Download SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSectionChartSpec(activeSection.id, undefined)}
                        className="text-xs font-medium text-red-700 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <SvgChartPreview spec={activeSection.chartSpec} />
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
                {activeUnits.map((unit) => {
                  const nextText =
                    typeof rewrittenTexts[unit.id] === 'string'
                      ? rewrittenTexts[unit.id]
                      : unit.text;
                  const changed = nextText !== unit.text;
                  const origWords = unit.wordCount;
                  const newWords = countWords(nextText);
                  const focused = focusedUnitId === unit.id;

                  return (
                    <div
                      key={unit.id}
                      id={`editor-unit-${unit.id}`}
                      className={`p-5 space-y-2.5 ${focused ? 'bg-amber-50/70' : ''}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <div className="tabular-nums">
                          <span className="font-mono text-slate-700">{unit.id}</span> ·{' '}
                          {unit.kind.replace(/_/g, ' ')} · p.{unit.pageNumber}
                          {unit.scriptHint ? ` · ${unit.scriptHint}` : ''}
                        </div>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="font-mono">
                            {origWords} → {newWords} words
                          </span>
                          {changed && (
                            <button
                              type="button"
                              onClick={() => onResetUnit(unit.id)}
                              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {viewMode === 'side-by-side' ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                            {unit.text}
                          </div>
                          <textarea
                            value={nextText}
                            onChange={(e) => onEditUnitText(unit.id, e.target.value)}
                            disabled={unit.locked}
                            aria-label={`Edited text for ${unit.id}`}
                            rows={Math.max(2, Math.min(10, Math.ceil(nextText.length / 72)))}
                            className="w-full p-3 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600 disabled:bg-slate-100 resize-y"
                          />
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm leading-relaxed whitespace-pre-wrap">
                          {computeWordDiff(unit.text, nextText).map((tok, idx) => (
                            <span
                              key={idx}
                              className={
                                tok.type === 'remove'
                                  ? 'bg-red-100 text-red-900 line-through'
                                  : tok.type === 'add'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'text-slate-800'
                              }
                            >
                              {tok.value}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated A4 Print Container — visible only when printing */}
      <div className="print-only">{renderA4Pages()}</div>
    </>
  );
};
