import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import type { ReferenceFile, TemplateDocument, TopicConfig } from '../types/workspace';

interface StepInputsProps {
  topic: TopicConfig;
  onChangeTopic: (next: TopicConfig) => void;
  references: ReferenceFile[];
  onAddReferenceFiles: (files: FileList | File[]) => Promise<void>;
  onTogglePrimaryRef: (id: string) => void;
  onRemoveRef: (id: string) => void;
  template: TemplateDocument | null;
  onUploadTemplateFile: (file: File) => Promise<void>;
  onClearTemplate: () => void;
  onLoadSampleWorkspace: () => Promise<void>;
  isLoadingTemplate: boolean;
  isLoadingRefs: boolean;
  onProceedToManifest: () => void;
  errorMessage: string | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const StepInputs: React.FC<StepInputsProps> = ({
  topic,
  onChangeTopic,
  references,
  onAddReferenceFiles,
  onTogglePrimaryRef,
  onRemoveRef,
  template,
  onUploadTemplateFile,
  onClearTemplate,
  onLoadSampleWorkspace,
  isLoadingTemplate,
  isLoadingRefs,
  onProceedToManifest,
  errorMessage,
}) => {
  const refInput = useRef<HTMLInputElement>(null);
  const tplInput = useRef<HTMLInputElement>(null);
  const [dragRefActive, setDragRefActive] = useState(false);
  const [dragTplActive, setDragTplActive] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);

  const canProceed = Boolean(topic.title.trim().length >= 5 && template);
  const headingCount = template?.units.filter((u) => u.kind === 'heading').length ?? 0;

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Calm, spacious header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="max-w-2xl">
          <h1
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
            style={{ textWrap: 'balance' }}
          >
            Adapt your document template to a new topic
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 leading-relaxed">
            Keep your original college crest, images, margins, fonts, headers, footers, and names untouched while AI updates only the topic-specific writing.
          </p>
        </div>
        <button
          type="button"
          onClick={onLoadSampleWorkspace}
          disabled={isLoadingTemplate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 whitespace-nowrap shrink-0 ts-transition disabled:opacity-60"
        >
          <BookOpen className="w-4 h-4" />
          <span>Try Sample Thesis</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* 3 Calm Numbered Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 space-y-6">
          {/* Card 1 — New Topic */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-slate-100">
              <h2 className="font-display text-base font-semibold text-slate-900">
                1. New Topic
              </h2>
              <span className="text-xs font-medium text-slate-500">Required</span>
            </div>

            <div>
              <label htmlFor="new-topic-title" className="block text-sm font-medium text-slate-700 mb-1.5">
                New Document or Study Title
              </label>
              <input
                id="new-topic-title"
                type="text"
                value={topic.title}
                onChange={(e) => onChangeTopic({ ...topic, title: e.target.value })}
                placeholder="e.g., Workplace Ergonomics & Discomfort Among IT Staff"
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
              />
            </div>

            {/* Collapsed Optional Preferences */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowPrefs((prev) => !prev)}
                aria-expanded={showPrefs}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-indigo-800 ts-transition"
              >
                {showPrefs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>Optional Preferences (Citation style, scope, tone, language)</span>
              </button>

              {showPrefs && (
                <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="citation-style" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Citation Style
                      </label>
                      <select
                        id="citation-style"
                        value={topic.citationStyle}
                        onChange={(e) =>
                          onChangeTopic({
                            ...topic,
                            citationStyle: e.target.value as TopicConfig['citationStyle'],
                          })
                        }
                        className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
                      >
                        <option value="Auto-match">Auto-match template</option>
                        <option value="Vancouver">Vancouver</option>
                        <option value="APA">APA</option>
                        <option value="IEEE">IEEE</option>
                        <option value="Harvard">Harvard</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="target-population" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Population / Location
                      </label>
                      <input
                        id="target-population"
                        type="text"
                        value={topic.population ?? ''}
                        onChange={(e) => onChangeTopic({ ...topic, population: e.target.value })}
                        placeholder="e.g., IT staff, Bengaluru"
                        className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="topic-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Tone, Methodology &amp; Language Notes
                    </label>
                    <textarea
                      id="topic-notes"
                      rows={3}
                      value={topic.notes}
                      onChange={(e) => onChangeTopic({ ...topic, notes: e.target.value })}
                      placeholder="Cross-sectional survey design, formal academic tone, keep Appendix A in Tamil..."
                      className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600 resize-y"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Card 2 — Research Papers */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-slate-100">
              <h2 className="font-display text-base font-semibold text-slate-900">
                2. Research Papers
              </h2>
              <span className="text-xs font-medium text-slate-500">Optional · Multi-file</span>
            </div>

            <input
              ref={refInput}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              onChange={async (e) => {
                if (e.target.files && e.target.files.length > 0) {
                  await onAddReferenceFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragRefActive(true);
              }}
              onDragLeave={() => setDragRefActive(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragRefActive(false);
                if (e.dataTransfer.files?.length) {
                  await onAddReferenceFiles(e.dataTransfer.files);
                }
              }}
              className={`border border-dashed rounded-xl p-5 text-center ts-transition ${
                dragRefActive
                  ? 'border-indigo-600 bg-indigo-50/60'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
              }`}
            >
              {isLoadingRefs ? (
                <div className="flex items-center justify-center gap-2 text-sm text-slate-700">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-700" />
                  <span>Reading research papers…</span>
                </div>
              ) : (
                <div className="space-y-2">
                  <Upload className="w-5 h-5 mx-auto text-slate-400" />
                  <div className="text-sm text-slate-700">
                    Drop PDF, Word, or text sources here, or{' '}
                    <button
                      type="button"
                      onClick={() => refInput.current?.click()}
                      className="font-medium text-indigo-700 hover:text-indigo-800 underline underline-offset-2"
                    >
                      browse files
                    </button>
                  </div>
                </div>
              )}
            </div>

            {references.length === 0 ? (
              <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200/80 text-xs font-medium text-emerald-800">
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>No papers? Live Web Research will verify real sources for you.</span>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {references.map((ref) => (
                  <li key={ref.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-medium text-slate-900 truncate" title={ref.name}>
                        {ref.name}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {ref.format.toUpperCase()} · {ref.pageCount} {ref.pageCount === 1 ? 'page' : 'pages'} · {ref.wordCount.toLocaleString()} words · {formatBytes(ref.sizeBytes)}
                      </div>
                      <label className="inline-flex items-center gap-2 pt-0.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ref.isPrimaryCitationSource}
                          onChange={() => onTogglePrimaryRef(ref.id)}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                        />
                        <span>Use as primary citation source</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveRef(ref.id)}
                      aria-label={`Remove ${ref.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 ts-transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Card 3 — Format Template File */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-slate-100">
            <h2 className="font-display text-base font-semibold text-slate-900">
              3. Format Template File
            </h2>
            <span className="text-xs font-medium text-slate-500">Required · Single file</span>
          </div>

          <input
            ref={tplInput}
            type="file"
            accept=".docx,.pdf"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                await onUploadTemplateFile(file);
                e.target.value = '';
              }
            }}
          />

          {!template ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTplActive(true);
                }}
                onDragLeave={() => setDragTplActive(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  setDragTplActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) await onUploadTemplateFile(file);
                }}
                className={`border border-dashed rounded-xl p-10 text-center ts-transition ${
                  dragTplActive
                    ? 'border-indigo-600 bg-indigo-50/60'
                    : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
                }`}
              >
                {isLoadingTemplate ? (
                  <div className="flex flex-col items-center gap-2 text-sm text-slate-700">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-700" />
                    <span>Scanning template layout, logos &amp; tables…</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <FileText className="w-8 h-8 mx-auto text-slate-400" />
                    <div className="text-sm font-medium text-slate-800">
                      Drop your .docx or .pdf template, or{' '}
                      <button
                        type="button"
                        onClick={() => tplInput.current?.click()}
                        className="text-indigo-700 hover:text-indigo-800 underline underline-offset-2"
                      >
                        select file
                      </button>
                    </div>
                    <p className="text-xs text-slate-500">
                      Word .docx gives pixel-perfect formatting preservation.
                    </p>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">Locked automatically</h3>
                <ul className="space-y-1.5 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Page margins, fonts, paragraph styles, headers &amp; footers</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>College/university crests, logos, seals &amp; signed certificates</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>Institution names, guide/author names, degrees &amp; dates</span>
                  </li>
                </ul>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-start gap-3 min-w-0">
                  <FileCheck2 className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate" title={template.fileName}>
                      {template.fileName}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {template.format.toUpperCase()}
                      {template.isSample ? ' · Sample' : ''} · {formatBytes(template.fileSizeBytes)} ·{' '}
                      {template.format === 'docx' ? 'Lossless XML mode' : 'Structure rebuild mode'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => tplInput.current?.click()}
                    className="text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={onClearTemplate}
                    aria-label="Remove template file"
                    className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {template.format === 'pdf' && (
                <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Tip: For pixel-perfect formatting, upload the original Word .docx version if you have it. PDF mode still preserves headings, tables, and extracted visual assets.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Pages</div>
                  <div className="text-lg font-semibold text-slate-900 tabular-nums">{template.pageCount}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Sections</div>
                  <div className="text-lg font-semibold text-slate-900 tabular-nums">{template.sections.length}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Tables</div>
                  <div className="text-lg font-semibold text-slate-900 tabular-nums">{template.tables.length}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Images</div>
                  <div className="text-lg font-semibold text-slate-900 tabular-nums">{template.assets.length}</div>
                </div>
              </div>

              {template.assets.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {template.assets.slice(0, 6).map((asset) => (
                    <div
                      key={asset.id}
                      className="flex flex-col items-center justify-center p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-center"
                    >
                      {asset.dataUrl ? (
                        <img
                          src={asset.dataUrl}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="h-14 w-auto object-contain mb-1.5"
                        />
                      ) : (
                        <ImageIcon className="w-8 h-8 text-slate-400 mb-1.5" />
                      )}
                      <div className="text-[11px] font-medium text-slate-700 truncate w-full" title={asset.name}>
                        {asset.name}
                      </div>
                      <div className="text-[10px] font-medium text-emerald-700">
                        {asset.category === 'LOGO_SEAL'
                          ? 'Logo / Seal · Locked'
                          : asset.category === 'OFFICIAL_SCAN'
                          ? 'Official Scan · Locked'
                          : 'Original Image · Kept'}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="text-xs text-slate-500">
                {headingCount} headings detected
                {template.quickDetectedNames.length > 0
                  ? ` · Locked preview: ${template.quickDetectedNames.slice(0, 3).join(', ')}`
                  : ''}
              </div>
            </div>
          )}

          {/* Action Footer */}
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              {canProceed ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Ready for Step 1</span>
                </>
              ) : (
                <span>Add a topic title and template file to begin.</span>
              )}
            </div>
            <button
              type="button"
              onClick={onProceedToManifest}
              disabled={!canProceed}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed whitespace-nowrap ts-transition"
            >
              <span>Start: 1. Lock Format &amp; Cut Visuals</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
