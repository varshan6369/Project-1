import type {
  AssetKind,
  ImageAspectRatio,
  VisualCategory,
} from '../types/workspace';

/** Strict 3-tier classification enforcing hard lock on LOGO_SEAL and OFFICIAL_SCAN */
export function classifyVisualAsset(
  path: string,
  index: number,
  pageNumber = 1
): { kind: AssetKind; category: VisualCategory; locked: boolean } {
  const lower = path.toLowerCase();

  if (/sign|stamp|seal_sig|signature|cert|approval|ethics|bonafide|scan/.test(lower)) {
    return {
      kind: /cert|approval|ethics|bonafide/.test(lower) ? 'approval_certificate' : 'signature_or_stamp',
      category: 'OFFICIAL_SCAN',
      locked: true,
    };
  }

  if (/logo|emblem|seal|crest|badge|university|college|header/.test(lower)) {
    return {
      kind: 'emblem_or_logo',
      category: 'LOGO_SEAL',
      locked: true,
    };
  }

  if (/chart|graph|plot|fig|diagram|infographic|framework|flow|bar|pie|schematic|visual/.test(lower)) {
    return {
      kind: 'chart_or_infographic',
      category: 'TOPIC_VISUAL',
      locked: false,
    };
  }

  // First image on page 1 defaults to hard-locked institutional emblem for safety
  if (index === 0 && pageNumber === 1) {
    return {
      kind: 'emblem_or_logo',
      category: 'LOGO_SEAL',
      locked: true,
    };
  }

  return {
    kind: 'chart_or_infographic',
    category: 'TOPIC_VISUAL',
    locked: false,
  };
}

const SUPPORTED_RATIOS: Array<{ label: ImageAspectRatio; value: number }> = [
  { label: '1:1', value: 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:4', value: 3 / 4 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '3:2', value: 3 / 2 },
  { label: '2:3', value: 2 / 3 },
];

export function pickClosestAspectRatio(width?: number, height?: number): ImageAspectRatio {
  if (!width || !height || width <= 0 || height <= 0) return '4:3';
  const ratio = width / height;
  let best = SUPPORTED_RATIOS[0];
  let bestDiff = Math.abs(ratio - best.value);
  for (const candidate of SUPPORTED_RATIOS.slice(1)) {
    const diff = Math.abs(ratio - candidate.value);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best.label;
}

/** Strips unsafe script tags, event handlers, foreignObject, and external image refs from generated SVG */
export function sanitizeSvgMarkup(raw: string): string {
  let clean = raw.trim();
  const start = clean.indexOf('<svg');
  const end = clean.lastIndexOf('</svg>');
  if (start === -1 || end === -1) {
    throw new Error('Generated vector output did not contain valid SVG markup.');
  }
  clean = clean.slice(start, end + '</svg>'.length);

  // Strip potentially active or external tags/attributes
  clean = clean
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:href|xlink:href)\s*=\s*(?:"javascript:[^"]*"|'javascript:[^']*')/gi, '')
    .replace(/\s(?:href|xlink:href)\s*=\s*(?:"https?:[^"]*"|'https?:[^']*')/gi, '');

  if (!/\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/i.test(clean)) {
    clean = clean.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  const vbMatch = clean.match(/viewBox="\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*"/i);
  if (vbMatch) {
    const vbW = Math.max(200, Math.round(Number(vbMatch[1]) || 960));
    const vbH = Math.max(200, Math.round(Number(vbMatch[2]) || 640));
    const openEnd = clean.indexOf('>');
    if (openEnd !== -1) {
      let openTag = clean.slice(0, openEnd);
      if (!/\bwidth\s*=/i.test(openTag)) openTag += ` width="${vbW}"`;
      if (!/\bheight\s*=/i.test(openTag)) openTag += ` height="${vbH}"`;
      clean = openTag + clean.slice(openEnd);
    }
  }

  return clean;
}

export function svgMarkupToDataUrl(svgMarkup: string): string {
  const bytes = new TextEncoder().encode(svgMarkup);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/** Converts an SVG markup string to a high-DPI PNG data URL via browser canvas for DOCX embedding */
export async function rasterizeSvgToPngDataUrl(
  svgMarkup: string,
  targetWidth = 1400,
  targetHeight = 960
): Promise<string> {
  const safeSvg = sanitizeSvgMarkup(svgMarkup);
  const srcUrl = svgMarkupToDataUrl(safeSvg);

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not rasterize SVG to PNG for document embedding.'));
    el.src = srcUrl;
  });

  const w = Math.max(400, targetWidth);
  const h = img.naturalWidth > 0 && img.naturalHeight > 0
    ? Math.round((w * img.naturalHeight) / img.naturalWidth)
    : targetHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable for PNG conversion.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  return canvas.toDataURL('image/png');
}

/** Converts WebP or SVG image data URLs to PNG so docx ImageRun embeds reliably */
export async function ensurePngDataUrl(dataUrl: string, fallbackWidth = 1200, fallbackHeight = 820): Promise<string> {
  if (/^data:image\/(?:png|jpeg|jpg|gif);base64,/i.test(dataUrl)) {
    return dataUrl;
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported image format for export.'));
    el.src = dataUrl;
  });
  const w = Math.max(100, img.naturalWidth || fallbackWidth);
  const h = Math.max(100, img.naturalHeight || fallbackHeight);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

export function getImageNaturalSize(dataUrl: string): Promise<{ width: number; height: number } | null> {
  if (typeof Image === 'undefined' || !dataUrl) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function aspectRatioToDimensions(ratio: ImageAspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '1:1':
      return { width: 1000, height: 1000 };
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '3:4':
      return { width: 900, height: 1200 };
    case '3:2':
      return { width: 1200, height: 800 };
    case '2:3':
      return { width: 800, height: 1200 };
    case '4:3':
    default:
      return { width: 1200, height: 900 };
  }
}
