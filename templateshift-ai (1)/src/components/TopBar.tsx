import React, { useRef, useState } from 'react';
import { Check, FolderOpen, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import type { WorkflowStep } from '../types/workspace';

export type NavTab = 'inputs' | WorkflowStep;

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  completedSteps?: Partial<Record<WorkflowStep, boolean>>;
  connectionState: 'idle' | 'testing' | 'ok' | 'error';
  onOpenConnectAI: () => void;
  onSaveProject: () => void;
  onLoadProjectFile: (file: File) => void;
  onNewSession?: () => void;
  hasTemplate: boolean;
}

const STEPPER_ITEMS: Array<{ id: WorkflowStep; shortLabel: string; label: string }> = [
  { id: 1, shortLabel: 'Lock & Cut', label: '1. Lock Format & Cut Visuals' },
  { id: 2, shortLabel: 'Research Notes', label: '2. Research Notes' },
  { id: 3, shortLabel: 'AI Writing', label: '3. AI Writing' },
  { id: 4, shortLabel: 'Review & Export', label: '4. Review & Export' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  completedSteps,
  connectionState,
  onOpenConnectAI,
  onSaveProject,
  onLoadProjectFile,
  onNewSession,
  hasTemplate,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const isConnected = connectionState === 'ok';
  const dotClass = isConnected ? 'bg-emerald-500' : 'bg-amber-500';
  const statusText = isConnected ? 'Connected' : connectionState === 'testing' ? 'Testing…' : 'Connect AI';

  return (
    <div className="no-print md:sticky md:top-0 md:z-30 bg-white border-b border-slate-200">
      {/* Compact single-row Top Bar */}
      <header className="sticky top-0 z-30 bg-white md:static max-w-[1280px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 border-b border-slate-200 md:border-b-0">
        {/* Brand / Home trigger */}
        <button
          type="button"
          onClick={() => onSelectTab('inputs')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-indigo-800 ts-transition"
        >
          TemplateShift AI
        </button>

        {/* Right Controls: Save / Load Progress + Connect AI pill */}
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onLoadProjectFile(file);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md whitespace-nowrap ts-transition"
            title="Load saved session (.json)"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Load</span>
          </button>
          <button
            type="button"
            onClick={onSaveProject}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap ts-transition"
            title="Save progress (.json)"
          >
            <Save className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden sm:inline">Save Progress</span>
            <span className="sm:hidden">Save</span>
          </button>

          {onNewSession && hasTemplate && (
            <button
              type="button"
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true);
                  setTimeout(() => setConfirmReset(false), 4000);
                  return;
                }
                setConfirmReset(false);
                onNewSession();
              }}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ts-transition ${
                confirmReset
                  ? 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
              title="Clear this tab session and start fresh"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{confirmReset ? 'Clear draft?' : 'New Session'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenConnectAI}
            className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-full border whitespace-nowrap shrink-0 ts-transition ${
              isConnected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
            }`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{statusText}</span>
          </button>
        </div>
      </header>

      {/* Single clear horizontal 4-step stepper on working views */}
      {activeTab !== 'inputs' && (
        <nav
          aria-label="Workflow steps"
          className="bg-slate-50 md:border-t md:border-slate-200/80"
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto scroll-px-4">
            <button
              type="button"
              onClick={() => onSelectTab('inputs')}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-md whitespace-nowrap shrink-0"
            >
              Setup
            </button>
            <span className="text-slate-300 shrink-0" aria-hidden="true">/</span>
            {STEPPER_ITEMS.map((item, idx) => {
              const active = activeTab === item.id;
              const done = Boolean(completedSteps?.[item.id]);
              return (
                <React.Fragment key={item.id}>
                  <button
                    type="button"
                    disabled={!hasTemplate}
                    onClick={() => onSelectTab(item.id)}
                    aria-current={active ? 'step' : undefined}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ts-transition ${
                      active
                        ? 'bg-indigo-700 text-white'
                        : done
                        ? 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100'
                        : 'text-slate-600 hover:bg-slate-200/60 disabled:opacity-50'
                    }`}
                  >
                    {done && !active && <Check className="w-3.5 h-3.5" />}
                    <span>{item.label}</span>
                  </button>
                  {idx < STEPPER_ITEMS.length - 1 && (
                    <span className="text-slate-300 shrink-0 text-xs" aria-hidden="true">→</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
