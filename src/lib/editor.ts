/**
 * Core image pipeline shared by the photo and the video editor.
 * Everything renders into a 2D canvas so the same code path produces the
 * on-screen preview and the exported file.
 */

export type Adjustments = {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  sharpen: number;
  smooth: number;
  vignette: number;
};

export type BackgroundKind = 'transparent' | 'color' | 'gradient' | 'image' | 'blur';

export type BackgroundSpec = {
  kind: BackgroundKind;
  color: string;
  gradientId: string;
  image: HTMLImageElement | null;
  imageName: string | null;
  blur: number;
};

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  sharpen: 0,
  smooth: 0,
  vignette: 0,
};

export const DEFAULT_BACKGROUND: BackgroundSpec = {
  kind: 'transparent',
  color: '#0f172a',
  gradientId: 'violet',
  image: null,
  imageName: null,
  blur: 14,
};

export type AspectId = 'original' | '1:1' | '4:5' | '16:9' | '9:16';

export const ASPECTS: { id: AspectId; label: string; ratio: number | null }[] = [
  { id: 'original', label: 'Asli', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

export type Transform = {
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  aspect: AspectId;
};

export const DEFAULT_TRANSFORM: Transform = {
  rotate: 0,
  flipH: false,
  flipV: false,
  aspect: 'original',
};

export type TextPosition =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right';

export type TextOverlay = {
  text: string;
  /** Cap height as a percentage of the output height. */
  size: number;
  color: string;
  position: TextPosition;
};

export const DEFAULT_TEXT: TextOverlay = {
  text: '',
  size: 6,
  color: '#ffffff',
  position: 'bottom',
};

export type Preset = {
  id: string;
  name: string;
  hint: string;
  values: Adjustments;
};

export const PRESETS: Preset[] = [
  {
    id: 'natural',
    name: 'Natural',
    hint: 'Tanpa perubahan',
    values: { ...DEFAULT_ADJUSTMENTS },
  },
  {
    id: 'cerah',
    name: 'Cerah',
    hint: 'Lebih terang & bersih',
    values: {
      brightness: 110,
      contrast: 106,
      saturation: 114,
      warmth: 6,
      sharpen: 14,
      smooth: 10,
      vignette: 0,
    },
  },
  {
    id: 'sinematik',
    name: 'Sinematik',
    hint: 'Kontras teal-orange',
    values: {
      brightness: 98,
      contrast: 120,
      saturation: 96,
      warmth: -6,
      sharpen: 20,
      smooth: 0,
      vignette: 26,
    },
  },
  {
    id: 'lembut',
    name: 'Lembut',
    hint: 'Kulit halus & hangat',
    values: {
      brightness: 106,
      contrast: 97,
      saturation: 106,
      warmth: 10,
      sharpen: 4,
      smooth: 46,
      vignette: 0,
    },
  },
  {
    id: 'vibrant',
    name: 'Vibrant',
    hint: 'Warna nendang',
    values: {
      brightness: 102,
      contrast: 112,
      saturation: 140,
      warmth: 4,
      sharpen: 24,
      smooth: 0,
      vignette: 0,
    },
  },
  {
    id: 'retro',
    name: 'Retro',
    hint: 'Hangat ala film',
    values: {
      brightness: 104,
      contrast: 94,
      saturation: 88,
      warmth: 28,
      sharpen: 8,
      smooth: 8,
      vignette: 24,
    },
  },
  {
    id: 'bw',
    name: 'Monokrom',
    hint: 'Hitam putih tajam',
    values: {
      brightness: 103,
      contrast: 118,
      saturation: 0,
      warmth: 0,
      sharpen: 16,
      smooth: 0,
      vignette: 12,
    },
  },
];

export const GRADIENTS: { id: string; name: string; from: string; to: string }[] = [
  { id: 'violet', name: 'Aurora', from: '#7c5cff', to: '#22d3ee' },
  { id: 'sunset', name: 'Senja', from: '#ff7a59', to: '#8b2fc9' },
  { id: 'mint', name: 'Mint', from: '#0f766e', to: '#84f7c1' },
  { id: 'blush', name: 'Blush', from: '#ff9a9e', to: '#fad0c4' },
  { id: 'midnight', name: 'Midnight', from: '#0f172a', to: '#334155' },
  { id: 'gold', name: 'Gold', from: '#f59e0b', to: '#78350f' },
  { id: 'ocean', name: 'Ocean', from: '#0ea5e9', to: '#1e3a8a' },
  { id: 'graphite', name: 'Grafit', from: '#1f2937', to: '#6b7280' },
];

export const SOLID_SWATCHES = [
  '#ffffff',
  '#0b0b12',
  '#0ea5e9',
  '#22c55e',
  '#f59e0b',
  '#ef4444',
  '#a855f7',
  '#14b8a6',
];

export function presetById(id: string): Adjustments {
  return PRESETS.find((p) => p.id === id)?.values ?? DEFAULT_ADJUSTMENTS;
}

export function filterString(a: Adjustments): string {
  const brightness = clamp(a.brightness, 0, 220);
  const contrast = clamp(a.contrast, 0, 220);
  const saturation = clamp(a.saturation, 0, 260);
  return `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/* ------------------------------------------------------------------ */
/* Drawing helpers                                                     */
/* ------------------------------------------------------------------ */

type SizedSource = CanvasImageSource & {
  naturalWidth?: number;
  naturalHeight?: number;
  videoWidth?: number;
  videoHeight?: number;
  displayWidth?: number;
  displayHeight?: number;
  width?: number;
  height?: number;
};

export function sourceSize(src: SizedSource): { width: number; height: number } {
  const width =
    src.videoWidth || src.naturalWidth || src.displayWidth || (src.width as number) || 0;
  const height =
    src.videoHeight || src.naturalHeight || src.displayHeight || (src.height as number) || 0;
  return { width, height };
}

export function drawCover(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  width: number,
  height: number,
): void {
  const { width: sw, height: sh } = sourceSize(src as SizedSource);
  if (!sw || !sh) {
    ctx.drawImage(src, 0, 0, width, height);
    return;
  }
  const scale = Math.max(width / sw, height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(src, (width - dw) / 2, (height - dh) / 2, dw, dh);
}

/**
 * Center-crop a width/height pair to a target aspect ratio. Used by the crop
 * tool (photo) and the frame-ratio presets (video).
 */
export function cropToAspect(
  width: number,
  height: number,
  aspect: AspectId,
): { width: number; height: number } {
  const ratio = ASPECTS.find((item) => item.id === aspect)?.ratio ?? null;
  if (!ratio || !width || !height) return { width, height };
  let w = width;
  let h = height;
  if (w / h > ratio) w = h * ratio;
  else h = w / ratio;
  return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) };
}

/** Output size after rotation, flip (size-neutral) and aspect crop. */
export function transformedDimensions(
  source: CanvasImageSource,
  transform: Transform,
): { width: number; height: number } {
  const { width: sw, height: sh } = sourceSize(source as SizedSource);
  if (!sw || !sh) return { width: 1, height: 1 };
  const swapped = transform.rotate === 90 || transform.rotate === 270;
  return cropToAspect(swapped ? sh : sw, swapped ? sw : sh, transform.aspect);
}

/**
 * Bakes rotation, flip and the aspect crop into a new canvas. Doing it once per
 * transform keeps the preview and the export on the exact same pixels.
 */
export function renderTransformed(
  source: CanvasImageSource,
  transform: Transform,
  maxSize = Number.POSITIVE_INFINITY,
): HTMLCanvasElement | null {
  const { width: sw, height: sh } = sourceSize(source as SizedSource);
  if (!sw || !sh) return null;

  const target = transformedDimensions(source, transform);
  const factor = Math.min(1, maxSize / Math.max(target.width, target.height));
  const width = Math.max(1, Math.round(target.width * factor));
  const height = Math.max(1, Math.round(target.height * factor));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const swapped = transform.rotate === 90 || transform.rotate === 270;
  const rotatedWidth = swapped ? sh : sw;
  const rotatedHeight = swapped ? sw : sh;
  const scale = Math.max(width / rotatedWidth, height / rotatedHeight);
  const dw = sw * scale;
  const dh = sh * scale;

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((transform.rotate * Math.PI) / 180);
  ctx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  return canvas;
}

/** Caption / watermark drawn on top of the finished composite. */
export function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlay: TextOverlay,
): void {
  const text = overlay.text.trim();
  if (!text) return;

  const pad = Math.round(Math.min(width, height) * 0.05);
  const maxWidth = Math.max(20, width - pad * 2);
  let fontSize = Math.max(10, Math.round((height * clamp(overlay.size, 1, 40)) / 100));
  const fontFor = (size: number) =>
    `700 ${Math.round(size)}px "Inter", system-ui, -apple-system, "Segoe UI", sans-serif`;

  ctx.save();
  ctx.font = fontFor(fontSize);
  const measured = ctx.measureText(text).width;
  if (measured > maxWidth) {
    fontSize = Math.max(9, Math.floor((fontSize * maxWidth) / measured));
    ctx.font = fontFor(fontSize);
  }

  const [vertical, horizontal] = overlay.position.split('-') as [string, string?];
  const align = horizontal ?? (overlay.position === 'left' || overlay.position === 'right' ? overlay.position : 'center');
  const x = align === 'left' ? pad : align === 'right' ? width - pad : width / 2;
  const y =
    vertical === 'top'
      ? pad + fontSize * 0.82
      : vertical === 'bottom'
        ? height - pad
        : height / 2 + fontSize * 0.35;

  ctx.textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = Math.max(4, fontSize * 0.45);
  ctx.shadowOffsetY = Math.max(1, fontSize * 0.08);
  ctx.fillStyle = overlay.color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawChecker(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const size = 16;
  ctx.save();
  ctx.fillStyle = '#14141d';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#1d1d29';
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      if (((x / size) | 0) % 2 === ((y / size) | 0) % 2) {
        ctx.fillRect(x, y, size, size);
      }
    }
  }
  ctx.restore();
}

export function drawBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: BackgroundSpec,
  source?: CanvasImageSource | null,
): void {
  switch (bg.kind) {
    case 'transparent':
      ctx.clearRect(0, 0, width, height);
      break;
    case 'color':
      ctx.fillStyle = bg.color;
      ctx.fillRect(0, 0, width, height);
      break;
    case 'gradient': {
      const gradient = GRADIENTS.find((g) => g.id === bg.gradientId) ?? GRADIENTS[0];
      const paint = ctx.createLinearGradient(0, 0, width, height);
      paint.addColorStop(0, gradient.from);
      paint.addColorStop(1, gradient.to);
      ctx.fillStyle = paint;
      ctx.fillRect(0, 0, width, height);
      break;
    }
    case 'image':
      if (bg.image) {
        drawCover(ctx, bg.image, width, height);
      } else {
        ctx.fillStyle = bg.color;
        ctx.fillRect(0, 0, width, height);
      }
      break;
    case 'blur':
      if (source) {
        // Overscale slightly so the blur does not sample transparent edges.
        ctx.save();
        ctx.filter = `blur(${Math.max(6, bg.blur)}px) brightness(0.86) saturate(1.05)`;
        const overscan = 1.12;
        ctx.drawImage(
          source,
          -(width * (overscan - 1)) / 2,
          -(height * (overscan - 1)) / 2,
          width * overscan,
          height * overscan,
        );
        ctx.restore();
        ctx.fillStyle = 'rgba(6,6,12,0.18)';
        ctx.fillRect(0, 0, width, height);
      }
      break;
    default:
      break;
  }
}

function drawVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number,
): void {
  if (amount <= 0) return;
  const strength = clamp(amount, 0, 100) / 100;
  const gradient = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.28,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72,
  );
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, `rgba(0,0,0,${0.9 * strength})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function applyWarmth(ctx: CanvasRenderingContext2D, width: number, height: number, warmth: number) {
  if (Math.abs(warmth) < 1) return;
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = (Math.abs(warmth) / 100) * 0.55;
  ctx.fillStyle = warmth > 0 ? '#ff9d3d' : '#3d9bff';
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * Unsharp mask. Runs on the finished composite so edges of a cut-out subject
 * are sharpened together with the new background.
 */
export function applySharpen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number,
): void {
  const strength = clamp(amount, 0, 100);
  if (strength <= 0 || width < 3 || height < 3) return;

  const a = (strength / 100) * 0.85;
  const image = ctx.getImageData(0, 0, width, height);
  const src = image.data;
  const out = new ImageData(width, height);
  const dst = out.data;

  dst.set(src);

  for (let y = 1; y < height - 1; y++) {
    let idx = (y * width + 1) * 4;
    for (let x = 1; x < width - 1; x++, idx += 4) {
      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const neighbors =
          src[idx - 4 + c] +
          src[idx + 4 + c] +
          src[idx - width * 4 + c] +
          src[idx + width * 4 + c];
        dst[idx + c] = center + a * (center * 4 - neighbors);
      }
    }
  }
  ctx.putImageData(out, 0, 0);
}

export type CompositeOptions = {
  width: number;
  height: number;
  source: CanvasImageSource;
  /** Cut-out of the subject, when background removal has been applied. */
  foreground?: CanvasImageSource | null;
  background: BackgroundSpec;
  adjustments: Adjustments;
  sharpen?: boolean;
  /** Preview-only checkerboard behind transparent output. */
  checker?: boolean;
  /** `cover` center-crops instead of stretching when aspects differ (video). */
  fit?: 'stretch' | 'cover';
  text?: TextOverlay | null;
};

export function renderComposite(
  ctx: CanvasRenderingContext2D,
  options: CompositeOptions,
): void {
  const { width, height, source, foreground, background, adjustments } = options;
  const paint = (src: CanvasImageSource) => {
    if (options.fit === 'cover') drawCover(ctx, src, width, height);
    else ctx.drawImage(src, 0, 0, width, height);
  };
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (background.kind === 'transparent' && !foreground) {
    drawBackground(ctx, width, height, { ...background, kind: 'color', color: '#12121a' });
    paint(source);
    applyWarmth(ctx, width, height, adjustments.warmth);
    drawVignette(ctx, width, height, adjustments.vignette);
    if (options.text) drawTextOverlay(ctx, width, height, options.text);
    ctx.restore();
    return;
  }

  if (!foreground) {
    if (background.kind === 'blur') {
      drawBackground(ctx, width, height, background, source);
    } else {
      drawBackground(ctx, width, height, background);
    }
    paint(source);
  } else {
    if (background.kind === 'transparent') {
      if (options.checker) drawChecker(ctx, width, height);
    } else {
      drawBackground(ctx, width, height, background, source);
    }

    const filters = filterString(adjustments);
    if (adjustments.smooth > 0) {
      // Soft-focus pass: blends a blurred copy back over the subject, which
      // visibly smooths skin while keeping overall structure intact.
      const sm = clamp(adjustments.smooth, 0, 100);
      ctx.save();
      ctx.filter = `${filters} blur(${1 + (sm / 100) * 6}px)`;
      ctx.globalAlpha = (sm / 100) * 0.55;
      paint(foreground);
      ctx.restore();
    }
    ctx.save();
    ctx.filter = filters;
    paint(foreground);
    ctx.restore();
  }

  applyWarmth(ctx, width, height, adjustments.warmth);
  drawVignette(ctx, width, height, adjustments.vignette);

  if (options.sharpen && adjustments.sharpen > 0) {
    applySharpen(ctx, width, height, adjustments.sharpen);
  }

  if (options.text) drawTextOverlay(ctx, width, height, options.text);

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Auto enhance                                                        */
/* ------------------------------------------------------------------ */

export function analyzeAndEnhance(source: CanvasImageSource): Adjustments {
  const size = 220;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return DEFAULT_ADJUSTMENTS;

  const { width: sw, height: sh } = sourceSize(source as SizedSource);
  const ratio = sw && sh ? Math.min(size / sw, size / sh) : 1;
  ctx.drawImage(
    source,
    0,
    0,
    Math.max(1, Math.round((sw || size) * ratio)),
    Math.max(1, Math.round((sh || size) * ratio)),
  );

  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let lumaSum = 0;
  let satSum = 0;
  const histogram = new Uint32Array(256);
  const pixels = data.length / 4;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumaSum += luma;
    histogram[Math.min(255, luma | 0)]++;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    satSum += max === 0 ? 0 : (max - min) / max;
  }

  const meanLuma = lumaSum / pixels;
  const meanSat = satSum / pixels;

  const percentile = (p: number) => {
    const target = pixels * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += histogram[i];
      if (acc >= target) return i;
    }
    return 255;
  };
  const low = percentile(0.1);
  const high = percentile(0.9);
  const spread = high - low;

  const brightness = clamp((118 / Math.max(20, meanLuma)) * 100, 88, 132);
  const contrast = clamp(100 + (150 - spread) * 0.28, 96, 126);
  const saturation = clamp(100 + (0.38 - meanSat) * 80, 100, 132);

  return {
    ...DEFAULT_ADJUSTMENTS,
    brightness: Math.round(brightness),
    contrast: Math.round(contrast),
    saturation: Math.round(saturation),
    warmth: 4,
    sharpen: 12,
    smooth: 6,
  };
}

/* ------------------------------------------------------------------ */
/* Image loading & export                                              */
/* ------------------------------------------------------------------ */

export async function loadImageFromFile(
  file: File,
): Promise<{ image: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  await image.decode();
  return { image, url };
}

export async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type ImageExportOptions = {
  source: CanvasImageSource;
  foreground?: CanvasImageSource | null;
  background: BackgroundSpec;
  adjustments: Adjustments;
  scale: number;
  format: 'image/png' | 'image/jpeg' | 'image/webp';
  quality: number;
  text?: TextOverlay | null;
};

export async function exportImage(options: ImageExportOptions): Promise<Blob> {
  const { width: sw, height: sh } = sourceSize(options.source as SizedSource);
  const width = Math.max(1, Math.round((sw || 1024) * options.scale));
  const height = Math.max(1, Math.round((sh || 1024) * options.scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia di browser ini.');

  const needsFlatten = options.format !== 'image/png' && options.background.kind === 'transparent';
  if (needsFlatten) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  renderComposite(ctx, {
    width,
    height,
    source: options.source,
    foreground: options.foreground,
    background: needsFlatten ? { ...options.background, kind: 'color', color: '#ffffff' } : options.background,
    adjustments: options.adjustments,
    sharpen: true,
    text: options.text,
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Gagal membuat berkas gambar.'))),
      options.format,
      options.quality,
    );
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
