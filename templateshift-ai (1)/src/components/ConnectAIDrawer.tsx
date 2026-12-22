import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AccuracyMode, AvailableModelInfo } from '../types/workspace';

const DEFAULT_WRITING_MODELS: AvailableModelInfo[] = [
  { id: 'gemini-3-flash-preview', displayName: 'Gemini 3 Flash — Fast & Balanced (Free Tier)', tier: 'free' },
  { id: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen — Free Tier Friendly', tier: 'free' },
  { id: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash — Balanced Writing', tier: 'free' },
  { id: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash Lite — Ultra Fast / Low Cost', tier: 'free' },
  { id: 'gemini-3.1-flash-lite', displayName: 'Gemini 3.1 Flash Lite — Ultra Fast (Free Tier)', tier: 'free' },
  { id: 'gemini-4-argon', displayName: 'Gemini 4 Argon — Higher Accuracy (If on Key)', tier: 'paid' },
  { id: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon — Deep Reasoning (If on Key)', tier: 'paid' },
];

interface ConnectAIDrawerProps {
  open: boolean;
  onClose: () => void;
  model: string;
  onChangeModel: (model: string) => void;
  availableModels: AvailableModelInfo[];
  accuracyMode: AccuracyMode;
  onChangeAccuracyMode: (mode: AccuracyMode) => void;
  enableSearchGrounding: boolean;
  onToggleSearchGrounding: (enabled: boolean) => void;
  connectionStatus: { state: 'idle' | 'testing' | 'ok' | 'error'; message: string };
  onTestAndLoadModels: () => Promise<void>;
  onSwitchToNextWorkingModel: () => void;
}

export const ConnectAIDrawer: React.FC<ConnectAIDrawerProps> = ({
  open,
  onClose,
  model,
  onChangeModel,
  availableModels,
  accuracyMode,
  onChangeAccuracyMode,
  enableSearchGrounding,
  onToggleSearchGrounding,
  connectionStatus,
  onTestAndLoadModels,
  onSwitchToNextWorkingModel,
}) => {
  if (!open) return null;

  const writingOptions =
    availableModels.length > 0
      ? availableModels.filter((m) => !m.isImageModel)
      : DEFAULT_WRITING_MODELS;

  const ensureCurrentIncluded = writingOptions.some((m) => m.id === model)
    ? writingOptions
    : [{ id: model, displayName: model, tier: 'unknown' as const }, ...writingOptions];

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-ai-title"
    >
      <div
        className="absolute inset-0 bg-slate-900/30"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="connect-ai-title" className="font-display text-lg font-bold text-slate-900">
              Connect AI
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Writing model only — emblems &amp; visuals stay from your original file
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Connect AI drawer"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 ts-transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Server Connection Status */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-indigo-700" />
                <span>Gemini Connection</span>
              </div>
              {connectionStatus.state === 'ok' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Connected</span>
                </span>
              ) : connectionStatus.state === 'error' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Setup Needed</span>
                </span>
              ) : (
                <span className="text-xs text-slate-500">Not tested yet</span>
              )}
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Your workspace connects automatically through the app server using the Gemini API key in AI Studio Settings &gt; Secrets. AI is used strictly for text analysis, evidence notes, and academic writing — so it runs smoothly on a Free Tier text key.
            </p>

            {connectionStatus.state === 'error' && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                <p>{connectionStatus.message}</p>
                <button
                  type="button"
                  onClick={onSwitchToNextWorkingModel}
                  className="text-xs font-semibold text-indigo-800 hover:underline"
                >
                  Switch to next available model
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onTestAndLoadModels}
              disabled={connectionStatus.state === 'testing'}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60 ts-transition"
            >
              {connectionStatus.state === 'testing' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>
                {connectionStatus.state === 'testing'
                  ? 'Testing & Loading Models…'
                  : 'Test Connection & Load Models'}
              </span>
            </button>
          </div>

          {/* Single Clean Writing Model Picker */}
          <div className="space-y-2">
            <label htmlFor="drawer-writing-model" className="block text-sm font-semibold text-slate-900">
              Writing Model
            </label>
            <select
              id="drawer-writing-model"
              value={model}
              onChange={(e) => onChangeModel(e.target.value)}
              className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/25 focus:border-indigo-600"
            >
              {ensureCurrentIncluded.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500">
              If a model hits a Free Tier rate limit, the server automatically switches to another available fast writing model.
            </p>
          </div>

          {/* Accuracy Mode Toggle */}
          <div className="space-y-2">
            <span className="block text-sm font-semibold text-slate-900">Accuracy Level</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => onChangeAccuracyMode('balanced')}
                className={`py-2 text-xs font-medium rounded-md ts-transition ${
                  accuracyMode === 'balanced'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Balanced (Faster)
              </button>
              <button
                type="button"
                onClick={() => onChangeAccuracyMode('high_precision')}
                className={`py-2 text-xs font-medium rounded-md ts-transition ${
                  accuracyMode === 'high_precision'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                High Precision
              </button>
            </div>
            <p className="text-xs text-slate-500">
              High Precision increases reasoning depth when structuring evidence notes and cleaning old-topic terms.
            </p>
          </div>

          {/* Google Search Grounding Toggle */}
          <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50 ts-transition">
            <input
              type="checkbox"
              checked={enableSearchGrounding}
              onChange={(e) => onToggleSearchGrounding(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Globe className="w-4 h-4 text-indigo-700" />
                <span>Auto-Verify with Google Search</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Checks real peer-reviewed studies and guideline stats when research papers are not uploaded. Falls back gracefully if search quota is unavailable.
              </p>
            </div>
          </label>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 ts-transition"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
};
