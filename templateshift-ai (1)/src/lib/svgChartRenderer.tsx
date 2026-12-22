import React from 'react';
import type { SvgChartSpec } from '../types/workspace';

export function buildSvgMarkupString(spec: SvgChartSpec): string {
  const width = 680;
  const height = spec.chartType === 'horizontal_bar' ? Math.max(260, 120 + spec.items.length * 46) : 340;
  const safe = (s: string) =>
    String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

  const maxVal = Math.max(1, ...spec.items.map((i) => Math.abs(i.value)));

  if (spec.chartType === 'process_flow') {
    const count = Math.max(1, spec.items.length);
    const boxW = Math.min(138, Math.floor((width - 80 - (count - 1) * 16) / count));
    const startX = (width - (boxW * count + (count - 1) * 16)) / 2;
    const boxes = spec.items
      .map((item, idx) => {
        const x = startX + idx * (boxW + 16);
        return `
          <g>
            <rect x="${x}" y="120" width="${boxW}" height="96" rx="8" fill="#EEF2FF" stroke="#4338CA" stroke-width="1.5"/>
            <text x="${x + boxW / 2}" y="150" text-anchor="middle" font-size="11" font-weight="700" fill="#312E81">Step ${idx + 1}</text>
            <text x="${x + boxW / 2}" y="172" text-anchor="middle" font-size="11" fill="#1E293B">${safe(item.label.slice(0, 22))}</text>
            <text x="${x + boxW / 2}" y="194" text-anchor="middle" font-size="10" fill="#64748B">${safe(item.note?.slice(0, 22) || `${item.value}${item.unit || ''}`)}</text>
            ${
              idx < count - 1
                ? `<line x1="${x + boxW + 2}" y1="168" x2="${x + boxW + 14}" y2="168" stroke="#4338CA" stroke-width="1.5"/>`
                : ''
            }
          </g>
        `;
      })
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Noto Sans, sans-serif">
      <rect width="${width}" height="${height}" fill="#FFFFFF"/>
      <text x="32" y="42" font-size="15" font-weight="700" fill="#0F172A">${safe(spec.title)}</text>
      <text x="32" y="64" font-size="11" fill="#64748B">${safe(spec.subtitle)}</text>
      ${boxes}
      <text x="32" y="${height - 20}" font-size="10" fill="#64748B">${safe(spec.dataSourceNote)}</text>
    </svg>`;
  }

  if (spec.chartType === 'horizontal_bar') {
    const barAreaX = 210;
    const barAreaW = width - barAreaX - 74;
    const rows = spec.items
      .map((item, idx) => {
        const y = 96 + idx * 44;
        const bw = Math.max(4, (Math.max(0, item.value) / maxVal) * barAreaW);
        return `
          <text x="${barAreaX - 12}" y="${y + 18}" text-anchor="end" font-size="12" fill="#334155">${safe(item.label.slice(0, 28))}</text>
          <rect x="${barAreaX}" y="${y}" width="${barAreaW}" height="26" rx="4" fill="#F1F5F9"/>
          <rect x="${barAreaX}" y="${y}" width="${bw}" height="26" rx="4" fill="#3730A3"/>
          <text x="${barAreaX + bw + 8}" y="${y + 18}" font-size="12" font-weight="600" fill="#0F172A">${item.value}${safe(item.unit || '')}</text>
        `;
      })
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Noto Sans, sans-serif">
      <rect width="${width}" height="${height}" fill="#FFFFFF"/>
      <text x="32" y="40" font-size="15" font-weight="700" fill="#0F172A">${safe(spec.title)}</text>
      <text x="32" y="60" font-size="11" fill="#64748B">${safe(spec.subtitle)}</text>
      ${rows}
      <text x="32" y="${height - 18}" font-size="10" fill="#64748B">${safe(spec.dataSourceNote)}</text>
    </svg>`;
  }

  // Default vertical bar chart
  const plotLeft = 56;
  const plotRight = width - 32;
  const plotTop = 88;
  const plotBottom = 258;
  const plotH = plotBottom - plotTop;
  const count = Math.max(1, spec.items.length);
  const slotW = (plotRight - plotLeft) / count;
  const barW = Math.min(64, slotW * 0.56);

  const bars = spec.items
    .map((item, idx) => {
      const cx = plotLeft + slotW * idx + slotW / 2;
      const bh = Math.max(4, (Math.max(0, item.value) / maxVal) * plotH);
      const y = plotBottom - bh;
      return `
        <rect x="${cx - barW / 2}" y="${y}" width="${barW}" height="${bh}" rx="4" fill="#3730A3"/>
        <text x="${cx}" y="${y - 8}" text-anchor="middle" font-size="11" font-weight="600" fill="#0F172A">${item.value}${safe(item.unit || '')}</text>
        <text x="${cx}" y="${plotBottom + 18}" text-anchor="middle" font-size="11" fill="#334155">${safe(item.label.slice(0, 18))}</text>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Noto Sans, sans-serif">
    <rect width="${width}" height="${height}" fill="#FFFFFF"/>
    <text x="32" y="38" font-size="15" font-weight="700" fill="#0F172A">${safe(spec.title)}</text>
    <text x="32" y="58" font-size="11" fill="#64748B">${safe(spec.subtitle)}</text>
    <line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="#CBD5E1" stroke-width="1"/>
    ${bars}
    <text x="32" y="${height - 20}" font-size="10" fill="#64748B">${safe(spec.dataSourceNote)}</text>
  </svg>`;
}

export const SvgChartPreview: React.FC<{ spec: SvgChartSpec }> = ({ spec }) => {
  const width = 680;
  const maxVal = Math.max(1, ...spec.items.map((i) => Math.abs(i.value)));

  if (spec.chartType === 'process_flow') {
    const height = 260;
    const count = Math.max(1, spec.items.length);
    const boxW = Math.min(144, Math.floor((width - 64 - (count - 1) * 16) / count));
    const startX = (width - (boxW * count + (count - 1) * 16)) / 2;

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto rounded-md border border-slate-200 bg-white"
        role="img"
        aria-label={spec.title}
      >
        <text x={24} y={34} fontSize={14} fontWeight={700} fill="#0F172A">
          {spec.title}
        </text>
        <text x={24} y={54} fontSize={11} fill="#64748B">
          {spec.subtitle}
        </text>
        {spec.items.map((item, idx) => {
          const x = startX + idx * (boxW + 16);
          return (
            <g key={`${item.label}-${idx}`}>
              <rect
                x={x}
                y={88}
                width={boxW}
                height={104}
                rx={8}
                fill="#EEF2FF"
                stroke="#4338CA"
                strokeWidth={1.5}
              />
              <text x={x + boxW / 2} y={114} textAnchor="middle" fontSize={11} fontWeight={700} fill="#312E81">
                Step {idx + 1}
              </text>
              <text x={x + boxW / 2} y={138} textAnchor="middle" fontSize={11} fill="#1E293B">
                {item.label.slice(0, 20)}
              </text>
              <text x={x + boxW / 2} y={162} textAnchor="middle" fontSize={10} fill="#64748B">
                {item.note?.slice(0, 20) || `${item.value}${item.unit || ''}`}
              </text>
              {idx < count - 1 && (
                <line
                  x1={x + boxW + 2}
                  y1={140}
                  x2={x + boxW + 14}
                  y2={140}
                  stroke="#4338CA"
                  strokeWidth={1.5}
                />
              )}
            </g>
          );
        })}
        <text x={24} y={height - 18} fontSize={10} fill="#64748B">
          {spec.dataSourceNote}
        </text>
      </svg>
    );
  }

  if (spec.chartType === 'horizontal_bar') {
    const height = Math.max(220, 112 + spec.items.length * 42);
    const barAreaX = 200;
    const barAreaW = width - barAreaX - 72;

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto rounded-md border border-slate-200 bg-white"
        role="img"
        aria-label={spec.title}
      >
        <text x={24} y={32} fontSize={14} fontWeight={700} fill="#0F172A">
          {spec.title}
        </text>
        <text x={24} y={52} fontSize={11} fill="#64748B">
          {spec.subtitle}
        </text>
        {spec.items.map((item, idx) => {
          const y = 78 + idx * 42;
          const bw = Math.max(4, (Math.max(0, item.value) / maxVal) * barAreaW);
          return (
            <g key={`${item.label}-${idx}`}>
              <text x={barAreaX - 12} y={y + 17} textAnchor="end" fontSize={11.5} fill="#334155">
                {item.label.slice(0, 26)}
              </text>
              <rect x={barAreaX} y={y} width={barAreaW} height={24} rx={4} fill="#F1F5F9" />
              <rect x={barAreaX} y={y} width={bw} height={24} rx={4} fill="#3730A3" />
              <text x={barAreaX + bw + 8} y={y + 17} fontSize={11.5} fontWeight={600} fill="#0F172A">
                {item.value}
                {item.unit || ''}
              </text>
            </g>
          );
        })}
        <text x={24} y={height - 16} fontSize={10} fill="#64748B">
          {spec.dataSourceNote}
        </text>
      </svg>
    );
  }

  const height = 310;
  const plotLeft = 52;
  const plotRight = width - 28;
  const plotTop = 78;
  const plotBottom = 236;
  const plotH = plotBottom - plotTop;
  const count = Math.max(1, spec.items.length);
  const slotW = (plotRight - plotLeft) / count;
  const barW = Math.min(62, slotW * 0.56);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto rounded-md border border-slate-200 bg-white"
      role="img"
      aria-label={spec.title}
    >
      <text x={24} y={32} fontSize={14} fontWeight={700} fill="#0F172A">
        {spec.title}
      </text>
      <text x={24} y={52} fontSize={11} fill="#64748B">
        {spec.subtitle}
      </text>
      <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#CBD5E1" strokeWidth={1} />
      {spec.items.map((item, idx) => {
        const cx = plotLeft + slotW * idx + slotW / 2;
        const bh = Math.max(4, (Math.max(0, item.value) / maxVal) * plotH);
        const y = plotBottom - bh;
        return (
          <g key={`${item.label}-${idx}`}>
            <rect x={cx - barW / 2} y={y} width={barW} height={bh} rx={4} fill="#3730A3" />
            <text x={cx} y={y - 7} textAnchor="middle" fontSize={11} fontWeight={600} fill="#0F172A">
              {item.value}
              {item.unit || ''}
            </text>
            <text x={cx} y={plotBottom + 18} textAnchor="middle" fontSize={10.5} fill="#334155">
              {item.label.slice(0, 16)}
            </text>
          </g>
        );
      })}
      <text x={24} y={height - 16} fontSize={10} fill="#64748B">
        {spec.dataSourceNote}
      </text>
    </svg>
  );
};
