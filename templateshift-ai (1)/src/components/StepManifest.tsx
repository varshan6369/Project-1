import React, { useState } from 'react';
import {
  ArrowRight,
  Ban,
  Crop,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Upload,
} from 'lucide-react';
import { PdfSnipModal } from './PdfSnipModal';
import type {
  BannedTerm,
  LockedEntity,
  PreservationManifest,
  SensitiveAction,
  TemplateDocument,
  VisualAsset,
} from '../types/workspace';

interface StepManifestProps {
  template: TemplateDocument | null;
  manifest: PreservationManifest | null;
  isGenerating: boolean;
  errorMessage: string | null;
  onGenerateManifest: () => Promise<void>;
  onUpdateManifest: (next: PreservationManifest) => void;
  onUpdateAssetAction: (
    assetId: string,
    action: SensitiveAction,
    locked?: boolean,
    replacementDataUrl?: string
  ) => void;
  onUpdateSectionAction: (sectionId: string, action: SensitiveAction) => void;
  onToggleSectionKeepOriginal: (sectionId: string, keep: boolean) => void;
  onTogglePdfPageKeepOriginal: (pageNumber: number) => void;
  onAddSnippedAsset: (asset: VisualAsset) => void;
  onRemoveAsset: (assetId: string) => void;
  onNext: () => void;
}

export const StepManifest: React.FC<StepManifestProps> = ({
  template,
  manifest,
  isGenerating,
  errorMessage,
  onGenerateManifest,
  onUpdateManifest,
  onUpdateAssetAction,
  onUpdateSectionAction,
  onToggleSectionKeepOriginal,
  onTogglePdfPageKeepOriginal,
  onAddSnippedAsset,
  onRemoveAsset,
  onNext,
}) => {
  const [newEntity, setNewEntity] = useState('');
  const [newBanned, setNewBanned] = useState('');
  const [snipModalOpen, setSnipModalOpen] = useState(false);
  const [snipInitialPage, setSnipInitialPage] = useState<number>(1);

  if (!template) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-slate-700 font-medium">No template file loaded yet.</p>
        <p className="text-xs text-slate-500">
          Return to Setup to upload a .docx or .pdf template, or try the sample thesis template.
        </p>
      </div>
    );
  }

  const handleToggleEntity = (id: string) => {
    if (!manifest) return;
    onUpdateManifest({
      ...manifest,
      lockedEntities: manifest.lockedEntities.map((e) =>
        e.id === id ? { ...e, locked: !e.locked } : e
      ),
    });
  };

  const handleAddEntity = () => {
    if (!manifest || !newEntity.trim()) return;
    const item: LockedEntity = {
      id: `lock-custom-${Date.now()}`,
      value: newEntity.trim(),
      category: 'other',
      locked: true,
    };
    onUpdateManifest({
      ...manifest,
      lockedEntities: [item, ...manifest.lockedEntities],
    });
    setNewEntity('');
  };

  const handleToggleBanned = (id: string) => {
    if (!manifest) return;
    onUpdateManifest({
      ...manifest,
      bannedTerms: manifest.bannedTerms.map((b) =>
        b.id === id ? { ...b, active: !b.active } : b
      ),
    });
  };

  const handleAddBanned = () => {
    if (!manifest || !newBanned.trim()) return;
    const item: BannedTerm = {
      id: `ban-custom-${Date.now()}`,
      term: newBanned.trim(),
      category: 'keyword',
      active: true,
    };
    onUpdateManifest({
      ...manifest,
      bannedTerms: [item, ...manifest.bannedTerms],
    });
    setNewBanned('');
  };

  const handleAssetReplacementUpload = (assetId: string, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateAssetAction(assetId, 'upload_replacement', true, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const logoSealAssets = template.assets.filter((a) => a.category === 'LOGO_SEAL');
  const officialScanAssets = template.assets.filter((a) => a.category === 'OFFICIAL_SCAN');
  const pdfPages = template.pdfPages ?? [];
  const keptPagesCount = pdfPages.filter((p) => p.keepOriginalPage).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            1. Lock Format &amp; Cut Visuals
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Keep every emblem, logo, image, and fixed page straight from your original file, and lock names before AI writing begins.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onGenerateManifest}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 whitespace-nowrap ts-transition disabled:opacity-60"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>{manifest ? 'Rescan Template' : 'Scan Template'}</span>
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!manifest}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed whitespace-nowrap ts-transition"
          >
            <span>Continue: 2. Research Notes</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {errorMessage && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {errorMessage}
        </div>
      )}

      {!manifest && !isGenerating && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <Lock className="w-8 h-8 mx-auto text-slate-400" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              Ready to scan &ldquo;{template.fileName}&rdquo;
            </h2>
            <p className="text-sm text-slate-600 max-w-lg mx-auto">
              TemplateShift will identify the old topic keywords to remove, lock every institutional and author name, and flag official approval pages.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerateManifest}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 ts-transition"
          >
            <span>Scan &amp; Build Lock List</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {isGenerating && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Loader2 className="w-7 h-7 mx-auto animate-spin text-indigo-700" />
          <p className="text-sm font-medium text-slate-900">Scanning template structure and locking names...</p>
          <p className="text-xs text-slate-500">
            Detecting institutions, faculty guides, headers/footers, and old-topic terms to remove.
          </p>
        </div>
      )}

      {manifest && !isGenerating && (
        <div className="space-y-6">
          {/* Summary + Global Name Lock Toggle */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Detected Old Topic</h2>
                <p className="mt-1 text-sm text-slate-600">{manifest.oldTopicSummary}</p>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={manifest.keepExactNamesLocked}
                  onChange={(e) =>
                    onUpdateManifest({
                      ...manifest,
                      keepExactNamesLocked: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                />
                <span>Keep exact names locked</span>
              </label>
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {manifest.lockedEntities.filter((e) => e.locked).length} locked names ·{' '}
              {manifest.bannedTerms.filter((b) => b.active).length} old-topic terms blocked ·{' '}
              {template.sections.length} sections ·{' '}
              {template.assets.length} original visuals kept
              {pdfPages.length > 0 ? ` · ${keptPagesCount} whole PDF page(s) frozen` : ''}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Locked Entities */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">Locked Names &amp; Institutions</h2>
                <span className="text-xs text-slate-500 tabular-nums">{manifest.lockedEntities.length} total</span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newEntity}
                  onChange={(e) => setNewEntity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEntity();
                    }
                  }}
                  placeholder="Add college, guide, or author name..."
                  className="flex-1 px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
                />
                <button
                  type="button"
                  onClick={handleAddEntity}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {manifest.lockedEntities.map((entity) => (
                  <li key={entity.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className={`text-sm ${entity.locked ? 'text-slate-900 font-medium' : 'text-slate-400 line-through'}`}>
                        {entity.value}
                      </div>
                      <div className="text-xs text-slate-500">{entity.category.replace(/_/g, ' ')}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleEntity(entity.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ts-transition ${
                        entity.locked
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {entity.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      <span>{entity.locked ? 'Locked' : 'Unlocked'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {/* Banned Old-Topic Terms */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">Old-Topic Words to Remove</h2>
                <span className="text-xs text-slate-500 tabular-nums">{manifest.bannedTerms.length} total</span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newBanned}
                  onChange={(e) => setNewBanned(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBanned();
                    }
                  }}
                  placeholder="Add old keyword, abbreviation, or author..."
                  className="flex-1 px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
                />
                <button
                  type="button"
                  onClick={handleAddBanned}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {manifest.bannedTerms.map((term) => (
                  <li key={term.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className={`text-sm ${term.active ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                        {term.term}
                      </div>
                      <div className="text-xs text-slate-500">{term.category.replace(/_/g, ' ')}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleBanned(term.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ts-transition ${
                        term.active
                          ? 'bg-red-50 text-red-800 border border-red-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      <Ban className="w-3 h-3" />
                      <span>{term.active ? 'Blocked' : 'Ignored'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Original Emblems, Logos, PDF Snips & Whole-Page Preservation */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Original Emblems, Logos &amp; Fixed Pages
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {template.format === 'docx'
                    ? 'All Word word/media/* images stay untouched byte-for-byte in their exact original XML slots. Zero AI redraws.'
                    : 'Auto-extracted PNG emblems stay locked. Use Snip to cut any graphic directly from your original PDF pages.'}
                </p>
              </div>
              {template.format === 'pdf' && pdfPages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSnipInitialPage(pdfPages[0].pageNumber);
                    setSnipModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 whitespace-nowrap shrink-0"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Snip from Original Page</span>
                </button>
              )}
            </div>

            {template.assets.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {template.assets.map((asset) => {
                  const isLogo = asset.category === 'LOGO_SEAL';
                  const isScan = asset.category === 'OFFICIAL_SCAN';
                  return (
                    <div
                      key={asset.id}
                      className={`p-4 rounded-lg border space-y-3 ${
                        isLogo
                          ? 'border-emerald-200 bg-emerald-50/40'
                          : isScan
                          ? 'border-amber-200 bg-amber-50/40'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-16 h-16 rounded-md bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                          {asset.replacementDataUrl || asset.dataUrl ? (
                            <img
                              src={asset.replacementDataUrl || asset.dataUrl}
                              alt={asset.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <ImageIcon className="w-6 h-6 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {asset.name}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            p.{asset.pageNumber}
                            {asset.widthPx && asset.heightPx ? ` · ${asset.widthPx}×${asset.heightPx}` : ''}
                            {asset.isSnippedFromPdf ? ' · Snipped' : ''}
                          </div>
                          <div
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              isLogo
                                ? 'text-emerald-800'
                                : isScan
                                ? 'text-amber-800'
                                : 'text-slate-700'
                            }`}
                          >
                            {isLogo ? (
                              <>
                                <ShieldCheck className="w-3 h-3" />
                                <span>Logo / Seal · Locked</span>
                              </>
                            ) : isScan ? (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>Official Scan · Locked</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>Original Asset · Kept</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {asset.isSnippedFromPdf ? (
                        <div className="flex items-center justify-between text-[11px] text-emerald-900/80">
                          <span>Exact cut from PDF page {asset.pageNumber}.</span>
                          <button
                            type="button"
                            onClick={() => onRemoveAsset(asset.id)}
                            className="text-red-700 hover:underline font-medium"
                          >
                            Remove
                          </button>
                        </div>
                      ) : isLogo ? (
                        <p className="text-[11px] text-emerald-900/80 leading-snug">
                          Kept untouched byte-for-byte in your exported document.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <select
                            value={asset.action}
                            onChange={(e) =>
                              onUpdateAssetAction(asset.id, e.target.value as SensitiveAction, true)
                            }
                            aria-label={`Handling for ${asset.name}`}
                            className="w-full text-xs text-slate-800 bg-white border border-slate-300 rounded-md px-2 py-1.5"
                          >
                            <option value="keep_original">Keep Original Untouched</option>
                            <option value="replace_placeholder">Mark Placeholder</option>
                            <option value="upload_replacement">Upload Own Replacement File</option>
                          </select>

                          {asset.action === 'upload_replacement' && (
                            <label className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-1.5 text-xs font-medium text-indigo-700 bg-white border border-indigo-200 rounded-md hover:bg-indigo-50 cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
                              <span>Choose your PNG/JPG</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleAssetReplacementUpload(asset.id, f);
                                }}
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* PDF Whole-Page Freeze Grid */}
            {template.format === 'pdf' && pdfPages.length > 0 && (
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    PDF Pages — Toggle &ldquo;Keep Whole Original Page&rdquo; for fixed/non-topic pages
                  </h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {keptPagesCount} of {pdfPages.length} pages frozen verbatim
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {pdfPages.map((pg) => (
                    <div
                      key={pg.pageNumber}
                      className={`p-2 rounded-lg border space-y-2 ${
                        pg.keepOriginalPage
                          ? 'border-emerald-300 bg-emerald-50/50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="aspect-[1/1.35] bg-slate-100 rounded overflow-hidden border border-slate-200">
                        <img
                          src={pg.dataUrl}
                          alt={`PDF page ${pg.pageNumber}`}
                          className="w-full h-full object-contain bg-white"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-800">
                        <span>Page {pg.pageNumber}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSnipInitialPage(pg.pageNumber);
                            setSnipModalOpen(true);
                          }}
                          className="inline-flex items-center gap-0.5 text-indigo-700 hover:underline"
                        >
                          <Crop className="w-3 h-3" />
                          <span>Snip</span>
                        </button>
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pg.keepOriginalPage}
                          onChange={() => onTogglePdfPageKeepOriginal(pg.pageNumber)}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span>Keep whole page</span>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Ordered Sections Table — Every section can be toggled Keep Original Unchanged */}
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 pr-4">Section</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Pages</th>
                    <th className="py-2.5 px-3 text-right">Words</th>
                    <th className="py-2.5 pl-3">Handling Policy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {template.sections.map((sec) => {
                    const frozen = Boolean(
                      sec.keepOriginalUnchanged || (sec.sensitive && sec.sensitiveAction === 'keep_original')
                    );
                    return (
                      <tr key={sec.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-slate-900">{sec.title}</div>
                          {sec.sensitiveReason && (
                            <div className="mt-0.5 flex items-center gap-1 text-xs text-amber-800">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              <span>{sec.sensitiveReason}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                          {sec.kind.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 text-right tabular-nums whitespace-nowrap">
                          {sec.pageStart === sec.pageEnd ? `${sec.pageStart}` : `${sec.pageStart}–${sec.pageEnd}`}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 text-right tabular-nums whitespace-nowrap">
                          {sec.wordCount.toLocaleString()}
                        </td>
                        <td className="py-2.5 pl-3 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            {sec.sensitive && (
                              <select
                                value={sec.sensitiveAction || 'keep_original'}
                                onChange={(e) =>
                                  onUpdateSectionAction(sec.id, e.target.value as SensitiveAction)
                                }
                                aria-label={`Handling policy for ${sec.title}`}
                                className="text-xs text-slate-800 bg-white border border-slate-300 rounded-md px-2 py-1"
                              >
                                <option value="keep_original">Keep original</option>
                                <option value="replace_placeholder">Mark as Placeholder</option>
                                <option value="upload_replacement">Use my real data</option>
                              </select>
                            )}
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={frozen}
                                onChange={(e) =>
                                  onToggleSectionKeepOriginal(sec.id, e.target.checked)
                                }
                                className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                              />
                              <span>{frozen ? 'Kept Unchanged' : 'Keep Original Unchanged'}</span>
                            </label>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <PdfSnipModal
        open={snipModalOpen}
        pdfPages={pdfPages}
        initialPageNumber={snipInitialPage}
        onClose={() => setSnipModalOpen(false)}
        onSaveSnip={onAddSnippedAsset}
      />
    </div>
  );
};
