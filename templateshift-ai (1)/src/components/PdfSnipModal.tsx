import React, { useRef, useState } from 'react';
import { Crop, Lock, X } from 'lucide-react';
import type { PdfPageSnapshot, VisualAsset, VisualCategory } from '../types/workspace';
import { pickClosestAspectRatio } from '../lib/visualUtils';

interface PdfSnipModalProps {
  open: boolean;
  pdfPages: PdfPageSnapshot[];
  initialPageNumber?: number;
  onClose: () => void;
  onSaveSnip: (asset: VisualAsset) => void;
}

interface BoxRect {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

export const PdfSnipModal: React.FC<PdfSnipModalProps> = ({
  open,
  pdfPages,
  initialPageNumber,
  onClose,
  onSaveSnip,
}) => {
  const [selectedPageNum, setSelectedPageNum] = useState<number>(
    initialPageNumber || pdfPages[0]?.pageNumber || 1
  );
  const [box, setBox] = useState<BoxRect | null>(null);
  const [dragging, setDragging] = useState(false);
  const [label, setLabel] = useState('college-emblem');
  const [category, setCategory] = useState<VisualCategory>('LOGO_SEAL');
  const [error, setError] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement>(null);

  if (!open || pdfPages.length === 0) return null;

  const activePage =
    pdfPages.find((p) => p.pageNumber === selectedPageNum) ?? pdfPages[0];

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const el = imgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return { x, y, width: rect.width, height: rect.height };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;
    setError(null);
    setDragging(true);
    setBox({ startX: pt.x, startY: pt.y, currX: pt.x, currY: pt.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !box) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;
    setBox((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const selRect = box
    ? {
        left: Math.min(box.startX, box.currX),
        top: Math.min(box.startY, box.currY),
        width: Math.abs(box.currX - box.startX),
        height: Math.abs(box.currY - box.startY),
      }
    : null;

  const handleCropAndSave = async () => {
    if (!selRect || selRect.width < 12 || selRect.height < 12) {
      setError('Drag a box around the emblem, logo, or graphic first.');
      return;
    }
    const imgEl = imgRef.current;
    if (!imgEl) return;

    const scaleX = activePage.widthPx / imgEl.clientWidth;
    const scaleY = activePage.heightPx / imgEl.clientHeight;
    const sx = Math.max(0, Math.round(selRect.left * scaleX));
    const sy = Math.max(0, Math.round(selRect.top * scaleY));
    const sw = Math.max(16, Math.min(activePage.widthPx - sx, Math.round(selRect.width * scaleX)));
    const sh = Math.max(16, Math.min(activePage.heightPx - sy, Math.round(selRect.height * scaleY)));

    const sourceImg = new Image();
    sourceImg.src = activePage.dataUrl;
    await new Promise<void>((resolve, reject) => {
      sourceImg.onload = () => resolve();
      sourceImg.onerror = () => reject(new Error('Could not load PDF page image.'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(sourceImg, sx, sy, sw, sh, 0, 0, sw, sh);

    const dataUrl = canvas.toDataURL('image/png');
    const cleanName = (label.trim() || `snip-p${activePage.pageNumber}`).replace(/[^a-zA-Z0-9._-]+/g, '-');

    const asset: VisualAsset = {
      id: `pdf-snip-${Date.now()}`,
      path: `${cleanName}.png`,
      name: `${cleanName}.png`,
      mimeType: 'image/png',
      sizeBytes: Math.round((dataUrl.length * 3) / 4),
      dataUrl,
      pageNumber: activePage.pageNumber,
      kind: category === 'LOGO_SEAL' ? 'emblem_or_logo' : category === 'OFFICIAL_SCAN' ? 'signature_or_stamp' : 'chart_or_infographic',
      category,
      locked: true,
      action: 'keep_original',
      widthPx: sw,
      heightPx: sh,
      aspectRatio: pickClosestAspectRatio(sw, sh),
      isSnippedFromPdf: true,
      description: `Snipped directly from original PDF page ${activePage.pageNumber}.`,
    };

    onSaveSnip(asset);
    setBox(null);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-snip-title"
    >
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} aria-hidden="true" />
      <div className="relative bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Crop className="w-5 h-5 text-indigo-700" />
            <div>
              <h2 id="pdf-snip-title" className="font-display text-base font-bold text-slate-900">
                Snip from Original Page
              </h2>
              <p className="text-xs text-slate-500">
                Drag a box over any emblem, logo, seal, or figure to cut it directly as a crisp PNG.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snip tool"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-1.5 font-medium text-slate-700">
            <span>Page</span>
            <select
              value={activePage.pageNumber}
              onChange={(e) => {
                setSelectedPageNum(Number(e.target.value));
                setBox(null);
              }}
              className="px-2 py-1.5 bg-white border border-slate-300 rounded-md text-slate-900"
            >
              {pdfPages.map((p) => (
                <option key={p.pageNumber} value={p.pageNumber}>
                  Page {p.pageNumber}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-medium text-slate-700">
            <span>Name</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g., college-emblem"
              className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-slate-900 w-40"
            />
          </label>

          <label className="flex items-center gap-1.5 font-medium text-slate-700">
            <span>Type</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as VisualCategory)}
              className="px-2 py-1.5 bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="LOGO_SEAL">Logo / Seal (Locked)</option>
              <option value="OFFICIAL_SCAN">Signature / Stamp (Locked)</option>
              <option value="TOPIC_VISUAL">Original Graphic (Keep)</option>
            </select>
          </label>

          <span className="ml-auto inline-flex items-center gap-1 text-emerald-700 font-medium">
            <Lock className="w-3.5 h-3.5" />
            <span>Zero AI redraw — exact original pixels</span>
          </span>
        </div>

        {/* Canvas Preview & Drag Selection */}
        <div className="flex-1 overflow-auto bg-slate-200/80 p-5 flex items-start justify-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="relative inline-block select-none cursor-crosshair shadow-lg bg-white"
            style={{ touchAction: 'none' }}
          >
            <img
              ref={imgRef}
              src={activePage.dataUrl}
              alt={`Original PDF page ${activePage.pageNumber}`}
              draggable={false}
              className="max-h-[62vh] w-auto block"
            />
            {selRect && selRect.width > 2 && selRect.height > 2 && (
              <div
                className="absolute border-2 border-indigo-600 bg-indigo-500/15 pointer-events-none"
                style={{
                  left: selRect.left,
                  top: selRect.top,
                  width: selRect.width,
                  height: selRect.height,
                }}
              />
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
          <div className="text-xs text-red-700 font-medium">{error || ''}</div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setBox(null)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Clear Box
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCropAndSave}
              disabled={!selRect || selRect.width < 12 || selRect.height < 12}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-50"
            >
              <Crop className="w-3.5 h-3.5" />
              <span>Save Snipped PNG</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
