import React, { useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  Check,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { EvidenceCard, GroundingContext, ReferenceFile, TopicConfig } from '../types/workspace';
import { chunkReferenceFiles } from '../lib/audit';

interface StepGroundingProps {
  topic: TopicConfig;
  references: ReferenceFile[];
  enableSearchGrounding: boolean;
  onToggleSearchGrounding: (enabled: boolean) => void;
  grounding: GroundingContext | null;
  isBuilding: boolean;
  isSearchingMore: boolean;
  errorMessage: string | null;
  searchNotice?: string | null;
  onBuildGrounding: () => Promise<void>;
  onSearchMoreSources: () => Promise<void>;
  onUpdateEvidenceCards: (cards: EvidenceCard[]) => void;
  onNext: () => void;
}

const SOURCE_BADGE: Record<EvidenceCard['sourceType'], { label: string; cls: string }> = {
  uploaded_paper: { label: 'Uploaded paper', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  web_search: { label: 'Web search', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  guideline: { label: 'Guideline', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const StepGrounding: React.FC<StepGroundingProps> = ({
  topic,
  references,
  enableSearchGrounding,
  onToggleSearchGrounding,
  grounding,
  isBuilding,
  isSearchingMore,
  errorMessage,
  searchNotice,
  onBuildGrounding,
  onSearchMoreSources,
  onUpdateEvidenceCards,
  onNext,
}) => {
  const chunks = chunkReferenceFiles(references, 900, 120);
  const cards = grounding?.evidenceCards ?? [];
  const includedCount = cards.filter((c) => c.included).length;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftCard, setDraftCard] = useState<Partial<EvidenceCard>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCard, setNewCard] = useState({
    keyFact: '',
    sampleOrStat: '',
    authorYear: '',
    journalOrSource: '',
    url: '',
  });

  const handleToggleInclude = (id: string) => {
    onUpdateEvidenceCards(
      cards.map((c) => (c.id === id ? { ...c, included: !c.included } : c))
    );
  };

  const handleDeleteCard = (id: string) => {
    onUpdateEvidenceCards(cards.filter((c) => c.id !== id));
  };

  const startEdit = (card: EvidenceCard) => {
    setEditingId(card.id);
    setDraftCard({ ...card });
  };

  const saveEdit = () => {
    if (!editingId) return;
    onUpdateEvidenceCards(
      cards.map((c) =>
        c.id === editingId
          ? {
              ...c,
              keyFact: (draftCard.keyFact ?? c.keyFact).trim(),
              sampleOrStat: draftCard.sampleOrStat?.trim() || undefined,
              authorYear: (draftCard.authorYear ?? c.authorYear).trim(),
              journalOrSource: (draftCard.journalOrSource ?? c.journalOrSource).trim(),
              url: draftCard.url?.trim() || undefined,
              citationText:
                draftCard.citationText?.trim() ||
                `${(draftCard.authorYear ?? c.authorYear).trim()}. ${(draftCard.journalOrSource ?? c.journalOrSource).trim()}.`,
            }
          : c
      )
    );
    setEditingId(null);
    setDraftCard({});
  };

  const handleAddManualSource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCard.keyFact.trim() || !newCard.authorYear.trim()) return;
    const item: EvidenceCard = {
      id: `ev-manual-${Date.now()}`,
      keyFact: newCard.keyFact.trim(),
      sampleOrStat: newCard.sampleOrStat.trim() || undefined,
      authorYear: newCard.authorYear.trim(),
      journalOrSource: newCard.journalOrSource.trim() || 'Student-provided source',
      citationText: `${newCard.authorYear.trim()}. ${newCard.journalOrSource.trim() || newCard.keyFact.trim()}.`,
      url: newCard.url.trim() && /^https?:\/\//i.test(newCard.url.trim()) ? newCard.url.trim() : undefined,
      sourceType: 'uploaded_paper',
      included: true,
      verified: true,
    };
    onUpdateEvidenceCards([item, ...cards]);
    setNewCard({ keyFact: '', sampleOrStat: '', authorYear: '', journalOrSource: '', url: '' });
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            2. Research Notes
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review, edit, or add verified facts and sources below. Approved notes ground every rewritten chapter without inventing citations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onBuildGrounding}
            disabled={isBuilding || isSearchingMore}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 whitespace-nowrap ts-transition disabled:opacity-60"
          >
            {isBuilding ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            <span>{grounding ? 'Rebuild Sheet' : 'Build Evidence Sheet'}</span>
          </button>
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 whitespace-nowrap ts-transition"
          >
            <span>Continue: 3. AI Writing</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {errorMessage && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {errorMessage}
        </div>
      )}

      {searchNotice && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {searchNotice}
        </div>
      )}

      {/* Grounding Controls Row */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">Source Grounding Status</h2>
          <p className="text-xs text-slate-600 tabular-nums">
            {includedCount} approved evidence {includedCount === 1 ? 'card' : 'cards'} ·{' '}
            {references.length} uploaded {references.length === 1 ? 'paper' : 'papers'} ·{' '}
            Citation style: {topic.citationStyle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={enableSearchGrounding}
              onChange={(e) => onToggleSearchGrounding(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
            />
            <Globe className="w-3.5 h-3.5 text-slate-500" />
            <span>Auto-Verify with Google Search</span>
          </label>

          <button
            type="button"
            onClick={onSearchMoreSources}
            disabled={isSearchingMore || isBuilding}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
          >
            {isSearchingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>Search More Sources</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Source</span>
          </button>
        </div>
      </div>

      {/* Add Manual Source Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualSource}
          className="bg-white border border-indigo-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Add a Verified Source Card</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="p-1 text-slate-400 hover:text-slate-700"
              aria-label="Close add source form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Key Fact or Finding *</label>
              <textarea
                required
                rows={2}
                value={newCard.keyFact}
                onChange={(e) => setNewCard((p) => ({ ...p, keyFact: e.target.value }))}
                placeholder="e.g., Prolonged static posture increases lower-back discomfort among office staff."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sample Size / Statistic</label>
              <input
                type="text"
                value={newCard.sampleOrStat}
                onChange={(e) => setNewCard((p) => ({ ...p, sampleOrStat: e.target.value }))}
                placeholder="e.g., n = 340, 58.2% prevalence"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Author &amp; Year *</label>
              <input
                required
                type="text"
                value={newCard.authorYear}
                onChange={(e) => setNewCard((p) => ({ ...p, authorYear: e.target.value }))}
                placeholder="e.g., Sharma et al., 2024"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Journal / Organization</label>
              <input
                type="text"
                value={newCard.journalOrSource}
                onChange={(e) => setNewCard((p) => ({ ...p, journalOrSource: e.target.value }))}
                placeholder="e.g., WHO Occupational Health Report"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Source URL (optional)</label>
              <input
                type="url"
                value={newCard.url}
                onChange={(e) => setNewCard((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://pubmed.ncbi.nlm.nih.gov/..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
            >
              Save Source Card
            </button>
          </div>
        </form>
      )}

      {/* Empty State */}
      {cards.length === 0 && !isBuilding && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <BookMarked className="w-8 h-8 mx-auto text-slate-400" />
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900">
              Build your Evidence Sheet before writing
            </h3>
            <p className="text-sm text-slate-600 max-w-lg mx-auto">
              {references.length > 0
                ? 'We will extract real statistics, findings, and formatted citations directly from your uploaded research papers.'
                : 'No papers uploaded — Live Web Research will find real peer-reviewed studies and guideline stats to ground your document without fabricated citations.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onBuildGrounding}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 ts-transition"
          >
            <Search className="w-4 h-4" />
            <span>{references.length > 0 ? 'Extract Evidence Cards' : 'Find Verified Sources'}</span>
          </button>
        </div>
      )}

      {isBuilding && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Loader2 className="w-7 h-7 mx-auto animate-spin text-indigo-700" />
          <p className="text-sm font-medium text-slate-900">
            {references.length > 0
              ? 'Extracting facts & citations from your uploaded papers...'
              : 'Searching live academic & guideline sources...'}
          </p>
          <p className="text-xs text-slate-500">
            Never inventing DOIs, fake citations, or simulated study results.
          </p>
        </div>
      )}

      {/* Editable Evidence Cards Grid */}
      {cards.length > 0 && !isBuilding && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {cards.map((card) => {
            const isEditing = editingId === card.id;
            const badge = SOURCE_BADGE[card.sourceType] ?? SOURCE_BADGE.web_search;
            return (
              <article
                key={card.id}
                className={`bg-white border rounded-xl p-5 space-y-3 ts-transition ${
                  card.included ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70 opacity-70'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={2}
                      value={draftCard.keyFact ?? ''}
                      onChange={(e) => setDraftCard((d) => ({ ...d, keyFact: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-indigo-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={draftCard.sampleOrStat ?? ''}
                        onChange={(e) => setDraftCard((d) => ({ ...d, sampleOrStat: e.target.value }))}
                        placeholder="Sample / stat"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        value={draftCard.authorYear ?? ''}
                        onChange={(e) => setDraftCard((d) => ({ ...d, authorYear: e.target.value }))}
                        placeholder="Author & Year"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        value={draftCard.journalOrSource ?? ''}
                        onChange={(e) => setDraftCard((d) => ({ ...d, journalOrSource: e.target.value }))}
                        placeholder="Journal / Source"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="url"
                        value={draftCard.url ?? ''}
                        onChange={(e) => setDraftCard((d) => ({ ...d, url: e.target.value }))}
                        placeholder="https://..."
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={saveEdit}
                        className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-white bg-indigo-700 rounded-md hover:bg-indigo-800"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <label className="inline-flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={card.included}
                          onChange={() => handleToggleInclude(card.id)}
                          className="mt-1 w-4 h-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600 shrink-0"
                        />
                        <span className="text-sm font-medium text-slate-900 leading-snug">
                          {card.keyFact}
                        </span>
                      </label>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(card)}
                          aria-label="Edit evidence card"
                          className="p-1.5 text-slate-400 hover:text-indigo-700 hover:bg-indigo-50 rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCard(card.id)}
                          aria-label="Delete evidence card"
                          className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-6 text-xs">
                      <span className={`px-2 py-0.5 rounded-full border font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {card.sampleOrStat && (
                        <span className="font-mono text-[11px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                          {card.sampleOrStat}
                        </span>
                      )}
                      {card.verified && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Verified</span>
                        </span>
                      )}
                    </div>

                    <div className="pl-6 pt-1 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800">{card.authorYear}</span>
                        {' · '}
                        <span>{card.journalOrSource}</span>
                      </div>
                      {card.url && /^https?:\/\//i.test(card.url) && (
                        <a
                          href={card.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-700 font-medium hover:underline shrink-0"
                        >
                          <span>View Source</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Reference Paper Excerpts */}
      {chunks.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Uploaded Paper Excerpts ({chunks.length} indexed chunks)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-56 overflow-y-auto">
            {chunks.slice(0, 6).map((c) => (
              <div key={`${c.fileId}-${c.index}`} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-800 truncate">
                  {c.fileName} · Chunk {c.index + 1}
                  {c.isPrimary ? ' · Primary' : ''}
                </div>
                <p className="text-xs text-slate-600 line-clamp-3">{c.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
