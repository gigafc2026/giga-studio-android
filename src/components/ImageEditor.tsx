import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  ASPECTS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_BACKGROUND,
  DEFAULT_TEXT,
  DEFAULT_TRANSFORM,
  analyzeAndEnhance,

  exportImage,
  formatBytes,
  loadImageFromFile,
  presetById,
  renderComposite,
  renderTransformed,
  transformedDimensions,
  type Adjustments,
  type AspectId,
  type BackgroundSpec,
  type TextOverlay,
  type Transform,
} from '../lib/editor';
import {
  DEFAULT_ARTIFACTS,
  DEFAULT_BRUSH_SIZE,
  paintStrokes,
  removeArtifacts,
  type ArtifactSettings,
  type ArtifactStats,
  type ManualStroke,
} from '../lib/artifacts';
import {
  imageDataToBitmap,
  imageSourceToImageData,
  removeImageBackground,
  type SegmentProgress,
  type SegmentQuality,
} from '../lib/segmenter';
import { isNativeApp, saveMedia } from '../lib/save';
import { ArtifactsPanel, type BrushMode } from './ArtifactsPanel';
import { BackgroundPicker, RemoveBackgroundCard } from './BackgroundPanel';
import { BeautyPanel } from './BeautyPanel';
import { TextPanel } from './TextPanel';
import {
  Badge,
  Button,
  Dropzone,
  Noted,
  SectionTitle,
  Segmented,
  SuccessNote,
  cn,
} from './ui';
import {
  DownloadIcon,
  EraserIcon,
  EyeIcon,
  FlipHorizontalIcon,
  FlipVerticalIcon,
  ImageIcon,
  LayersIcon,
  RedoIcon,
  ResetIcon,
  RotateLeftIcon,
  RotateRightIcon,
  SparklesIcon,
  UndoIcon,
  WandIcon,
} from './icons';

type Tab = 'percantik' | 'bercak' | 'latar' | 'teks' | 'ekspor';

type Cleaned = {
  from: HTMLCanvasElement;
  cutoutFrom: HTMLCanvasElement | null;
  source: HTMLCanvasElement;
  cutout: HTMLCanvasElement | null;
  mask: HTMLCanvasElement;
  stats: ArtifactStats;
};

const EXPORT_FORMATS = [
  { value: 'image/png' as const, label: 'PNG' },
  { value: 'image/jpeg' as const, label: 'JPG' },
  { value: 'image/webp' as const, label: 'WebP' },
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

type EditSnapshot = {
  adjustments: Adjustments;
  background: BackgroundSpec;
  transform: Transform;
  text: TextOverlay;
  artifacts: ArtifactSettings;
  strokes: ManualStroke[];
};

function sameAdjustments(a: Adjustments, b: Adjustments): boolean {
  return (Object.keys(a) as (keyof Adjustments)[]).every((key) => a[key] === b[key]);
}

function sameTransform(a: Transform, b: Transform): boolean {
  return (
    a.rotate === b.rotate && a.flipH === b.flipH && a.flipV === b.flipV && a.aspect === b.aspect
  );
}

function sameSnapshot(a: EditSnapshot, b: EditSnapshot): boolean {
  return (
    sameAdjustments(a.adjustments, b.adjustments) &&
    sameTransform(a.transform, b.transform) &&
    a.background.kind === b.background.kind &&
    a.background.color === b.background.color &&
    a.background.gradientId === b.background.gradientId &&
    a.background.image === b.background.image &&
    a.background.imageName === b.background.imageName &&
    a.background.blur === b.background.blur &&
    a.text.text === b.text.text &&
    a.text.size === b.text.size &&
    a.text.color === b.text.color &&
    a.text.position === b.text.position &&
    a.artifacts.strength === b.artifacts.strength &&
    a.artifacts.radius === b.artifacts.radius &&
    a.artifacts.edgeGuard === b.artifacts.edgeGuard &&
    a.strokes === b.strokes
  );
}

function ToolButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'grid h-8 w-8 place-items-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        active
          ? 'bg-brand-500/20 text-brand-200 ring-1 ring-brand-400/40'
          : 'text-slate-300 hover:bg-white/8 hover:text-white',
      )}
    >
      {children}
    </button>
  );
}

export default function ImageEditor({
  file,
  onReplace,
}: {
  file: File;
  onReplace: () => void;
}) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);

  const [adjustments, setAdjustments] = useState<Adjustments>(DEFAULT_ADJUSTMENTS);
  const [presetId, setPresetId] = useState<string | null>('natural');
  const [background, setBackground] = useState<BackgroundSpec>(DEFAULT_BACKGROUND);
  const [transform, setTransform] = useState<Transform>(DEFAULT_TRANSFORM);
  const [text, setText] = useState<TextOverlay>(DEFAULT_TEXT);
  const [artifacts, setArtifacts] = useState<ArtifactSettings>(DEFAULT_ARTIFACTS);
  const [strokes, setStrokes] = useState<ManualStroke[]>([]);
  const [brush, setBrush] = useState<BrushMode>('off');
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [showMask, setShowMask] = useState(false);
  const [cleaned, setCleaned] = useState<Cleaned | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const [cutout, setCutout] = useState<ImageBitmap | null>(null);
  const [removing, setRemoving] = useState(false);
  const [segProgress, setSegProgress] = useState<SegmentProgress | null>(null);
  const [segError, setSegError] = useState<string | null>(null);
  const [quality, setQuality] = useState<SegmentQuality>('standard');

  const [tab, setTab] = useState<Tab>('percantik');
  const [compare, setCompare] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);

  const [format, setFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [scale, setScale] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exported, setExported] = useState<{ blob: Blob; filename: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const paintRef = useRef<HTMLCanvasElement>(null);
  const draftRef = useRef<ManualStroke | null>(null);

  const native = isNativeApp();

  /* ---------------------------------------------------------------- */
  /* Crop, rotate and flip                                             */
  /* ---------------------------------------------------------------- */

  const transformed = useMemo(
    () => (image ? renderTransformed(image, transform, 1200) : null),
    [image, transform],
  );
  const transformedCutout = useMemo(
    () => (cutout ? renderTransformed(cutout, transform, 1200) : null),
    [cutout, transform],
  );

  const preview = useMemo(
    () => ({ width: transformed?.width ?? 1, height: transformed?.height ?? 1 }),
    [transformed],
  );

  const outputSize = useMemo(
    () => (image ? transformedDimensions(image, transform) : { width: 0, height: 0 }),
    [image, transform],
  );

  const rotateBy = useCallback((delta: 90 | -90 | 180) => {
    setTransform((current) => {
      const next = (current.rotate + delta + 360) % 360;
      return { ...current, rotate: next as Transform['rotate'] };
    });
  }, []);

  const resetTransform = useCallback(() => setTransform(DEFAULT_TRANSFORM), []);

  const transformActive = !sameTransform(transform, DEFAULT_TRANSFORM);

  // Manual strokes live in the coordinates of the current frame, so a new
  // rotation or crop would move them off the spots they were painted on.
  const frameKey = `${transform.rotate}|${transform.flipH}|${transform.flipV}|${transform.aspect}`;
  const frameKeyRef = useRef(frameKey);
  useEffect(() => {
    if (frameKeyRef.current === frameKey) return;
    frameKeyRef.current = frameKey;
    setStrokes((current) => (current.length ? [] : current));
  }, [frameKey]);

  /* ---------------------------------------------------------------- */
  /* Undo / redo                                                       */
  /* ---------------------------------------------------------------- */

  const snapshot = useMemo<EditSnapshot>(
    () => ({ adjustments, background, transform, text, artifacts, strokes }),
    [adjustments, background, transform, text, artifacts, strokes],
  );
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const historyRef = useRef<EditSnapshot[]>([]);
  const futureRef = useRef<EditSnapshot[]>([]);
  const committedRef = useRef<EditSnapshot>(snapshot);
  const timerRef = useRef<number | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const applySnapshot = useCallback((value: EditSnapshot) => {
    setAdjustments(value.adjustments);
    setBackground(value.background);
    setTransform(value.transform);
    setText(value.text);
    setArtifacts(value.artifacts);
    setStrokes(value.strokes);
    setPresetId(null);
  }, []);

  const cancelPending = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commitNow = useCallback(() => {
    if (sameSnapshot(snapshotRef.current, committedRef.current)) return;
    historyRef.current = [...historyRef.current, committedRef.current].slice(-40);
    committedRef.current = snapshotRef.current;
  }, []);

  // Coalesce a burst of slider input into one undo step.
  useEffect(() => {
    if (sameSnapshot(snapshot, committedRef.current)) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      historyRef.current = [...historyRef.current, committedRef.current].slice(-40);
      committedRef.current = snapshotRef.current;
      futureRef.current = [];
      setCanUndo(true);
      setCanRedo(false);
    }, 450);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [snapshot]);

  const undo = useCallback(() => {
    cancelPending();
    commitNow();
    const previous = historyRef.current.pop();
    setCanUndo(historyRef.current.length > 0);
    if (!previous) {
      setCanRedo(futureRef.current.length > 0);
      return;
    }
    futureRef.current = [committedRef.current, ...futureRef.current].slice(0, 40);
    applySnapshot(previous);
    committedRef.current = previous;
    setCanRedo(true);
  }, [applySnapshot, cancelPending, commitNow]);

  const redo = useCallback(() => {
    cancelPending();
    const next = futureRef.current.shift();
    setCanRedo(futureRef.current.length > 0);
    if (!next) return;
    historyRef.current = [...historyRef.current, committedRef.current].slice(-40);
    applySnapshot(next);
    committedRef.current = next;
    setCanUndo(true);
  }, [applySnapshot, cancelPending]);

  const resetAll = useCallback(() => {
    cancelPending();
    commitNow();
    const fresh: EditSnapshot = {
      adjustments: DEFAULT_ADJUSTMENTS,
      background: DEFAULT_BACKGROUND,
      transform: DEFAULT_TRANSFORM,
      text: DEFAULT_TEXT,
      artifacts: DEFAULT_ARTIFACTS,
      strokes: [],
    };
    setShowMask(false);
    setBrush('off');
    applySnapshot(fresh);
    setPresetId('natural');
    committedRef.current = fresh;
    futureRef.current = [];
    setCanUndo(historyRef.current.length > 0);
    setCanRedo(false);
  }, [applySnapshot, cancelPending, commitNow]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);

  /* ---------------------------------------------------------------- */
  /* Loading                                                           */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setDocError(null);
    let objectUrl: string | null = null;

    loadImageFromFile(file)
      .then(({ image: loaded, url: sourceUrl }) => {
        if (cancelled) {
          URL.revokeObjectURL(sourceUrl);
          return;
        }
        objectUrl = sourceUrl;
        setImage(loaded);
        setUrl(sourceUrl);
      })
      .catch(() => {
        if (!cancelled) setDocError('Gambar tidak bisa dibuka. Coba format JPG, PNG, atau WebP.');
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  /* ---------------------------------------------------------------- */
  /* Artifact removal (blemish cleanup)                                */
  /* ---------------------------------------------------------------- */

  const cleanedForPreview = cleaned && cleaned.from === transformed ? cleaned : null;
  const previewSource = cleanedForPreview?.source ?? transformed;
  const previewCutout =
    cleanedForPreview && cleanedForPreview.cutoutFrom === transformedCutout
      ? cleanedForPreview.cutout
      : transformedCutout;

  useEffect(() => {
    if (!transformed || (artifacts.strength <= 0 && strokes.length === 0)) {
      setCleaned(null);
      setCleaning(false);
      return;
    }
    setCleaning(true);
    let cancelled = false;
    let inner = 0;
    // Debounce slider drags, then let the busy state paint before the
    // synchronous pixel pass blocks the thread.
    const timer = window.setTimeout(() => {
      inner = window.setTimeout(() => {
        if (cancelled) return;
        const result = removeArtifacts(transformed, artifacts, strokes);
        if (cancelled) return;
        if (!result) {
          setCleaned(null);
          setCleaning(false);
          return;
        }
        const cut = transformedCutout
          ? removeArtifacts(transformedCutout, artifacts, strokes)
          : null;
        if (cancelled) return;
        setCleaned({
          from: transformed,
          cutoutFrom: transformedCutout,
          source: result.canvas,
          cutout: cut?.canvas ?? null,
          mask: result.mask,
          stats: result.stats,
        });
        setCleaning(false);
      }, 16);
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(inner);
    };
  }, [transformed, transformedCutout, artifacts, strokes]);

  /* ---------------------------------------------------------------- */
  /* Preview                                                           */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (!image) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== preview.width) canvas.width = preview.width;
    if (canvas.height !== preview.height) canvas.height = preview.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const raf = requestAnimationFrame(() => {
      if (!transformed) return;
      renderComposite(ctx, {
        width: preview.width,
        height: preview.height,
        source: previewSource ?? transformed,
        foreground: previewCutout,
        background,
        adjustments,
        sharpen: true,
        checker: true,
        text,
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [
    image,
    transformed,
    previewSource,
    previewCutout,
    background,
    adjustments,
    text,
    preview.width,
    preview.height,
  ]);

  // The brush canvas mirrors the preview size; a new frame starts empty.
  useEffect(() => {
    draftRef.current = null;
    const canvas = paintRef.current;
    if (!canvas) return;
    if (canvas.width !== preview.width) canvas.width = preview.width;
    if (canvas.height !== preview.height) canvas.height = preview.height;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }, [brush, preview.width, preview.height]);

  useEffect(() => {
    const canvas = maskRef.current;
    if (!canvas || !showMask || !cleanedForPreview) return;
    const width = preview.width;
    const height = preview.height;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cleanedForPreview.mask, 0, 0, width, height);
  }, [showMask, cleanedForPreview, preview.width, preview.height]);

  /* ---------------------------------------------------------------- */
  /* Handlers                                                          */
  /* ---------------------------------------------------------------- */

  const handleAdjust = useCallback((patch: Partial<Adjustments>) => {
    setAdjustments((current) => ({ ...current, ...patch }));
    setPresetId(null);
  }, []);

  const handlePreset = useCallback((id: string) => {
    setPresetId(id);
    setAdjustments(presetById(id));
  }, []);

  const handleAuto = useCallback(() => {
    if (!image) return;
    setAutoBusy(true);
    // Let the button repaint before the (synchronous) analysis runs.
    window.setTimeout(() => {
      try {
        setAdjustments(analyzeAndEnhance(image));
        setPresetId(null);
      } finally {
        setAutoBusy(false);
      }
    }, 60);
  }, [image]);

  const handleRemoveBackground = useCallback(async () => {
    if (!image) return;
    setRemoving(true);
    setSegError(null);
    setSegProgress(null);
    try {
      const data = imageSourceToImageData(image, 1600);
      const cut = await removeImageBackground(data, {
        quality,
        onProgress: setSegProgress,
      });
      const bitmap = await imageDataToBitmap(cut);
      setCutout((current) => {
        current?.close();
        return bitmap;
      });
      setTab('latar');
    } catch (error) {
      setSegError(error instanceof Error ? error.message : 'Terjadi kesalahan tak terduga.');
    } finally {
      setRemoving(false);
      setSegProgress(null);
    }
  }, [image, quality]);

  const clearCutout = useCallback(() => {
    setCutout((current) => {
      current?.close();
      return null;
    });
    setBackground((current) => ({ ...current, kind: 'blur' }));
  }, []);

  /* ---------------------------------------------------------------- */
  /* Manual brush                                                      */
  /* ---------------------------------------------------------------- */

  const strokePoint = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.width ? (event.clientX - rect.left) / rect.width : 0;
    const y = rect.height ? (event.clientY - rect.top) / rect.height : 0;
    return { x: clamp01(x), y: clamp01(y) };
  }, []);

  // Red preview of what will be cleaned: committed strokes plus the one being
  // painted. In erase mode this also shows the map being removed.
  const renderBrushPreview = useCallback(
    (draft: ManualStroke | null) => {
      const canvas = paintRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const visible = draft ? [...strokes, draft] : strokes;
      if (!visible.length) return;
      paintStrokes(ctx, visible, canvas.width, canvas.height, 'rgba(255,74,118,0.72)');
    },
    [strokes],
  );

  const startStroke = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (brush === 'off') return;
      event.preventDefault();
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or already-released pointers cannot be captured; dragging
        // still works through the move handler.
      }
      const point = strokePoint(event);
      draftRef.current = { points: [point], radius: brushSize / 100, erase: brush === 'erase' };
      renderBrushPreview(draftRef.current);
    },
    [brush, brushSize, renderBrushPreview, strokePoint],
  );

  const extendStroke = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const draft = draftRef.current;
      if (!draft) return;
      const point = strokePoint(event);
      const last = draft.points[draft.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) < 0.0015) return;
      draft.points.push(point);
      renderBrushPreview(draft);
    },
    [renderBrushPreview, strokePoint],
  );

  const finishStroke = useCallback(() => {
    const draft = draftRef.current;
    draftRef.current = null;
    const canvas = paintRef.current;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    if (!draft) return;
    setStrokes((current) => [...current, draft]);
  }, []);

  const handleExport = useCallback(async () => {
    if (!image) return;
    setExporting(true);
    setExportError(null);
    setExported(null);
    try {
      let source = renderTransformed(image, transform);
      if (!source) throw new Error('Gagal menyiapkan gambar untuk ekspor.');
      let foreground = cutout ? renderTransformed(cutout, transform) : null;
      if (artifacts.strength > 0 || strokes.length > 0) {
        // Full resolution pass: the preview runs on a smaller copy, the export
        // must match it tone for tone at the real pixel size.
        await new Promise((resolve) => window.setTimeout(resolve, 30));
        source = removeArtifacts(source, artifacts, strokes)?.canvas ?? source;
        if (foreground) {
          foreground = removeArtifacts(foreground, artifacts, strokes)?.canvas ?? foreground;
        }
      }
      const blob = await exportImage({
        source,
        foreground,
        background,
        adjustments,
        scale,
        format,
        quality: 0.94,
        text,
      });
      const extension = format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg';
      const filename = `giga-foto-${Date.now()}.${extension}`;
      await saveMedia(blob, filename);
      setExported({ blob, filename });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Gagal mengekspor gambar.');
    } finally {
      setExporting(false);
    }
  }, [image, cutout, background, adjustments, transform, text, scale, format, artifacts, strokes]);

  const targetSize = {
    width: Math.round(outputSize.width * scale),
    height: Math.round(outputSize.height * scale),
  };

  return (
    <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-start">
      {/* Stage */}
      <section className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">
            <ImageIcon className="h-3 w-3" />
            {image ? `${outputSize.width} × ${outputSize.height} px` : 'Memuat…'}
          </Badge>
          <Badge tone="brand">
            <WandIcon className="h-3 w-3" /> AI lokal
          </Badge>
          <span className="truncate text-[12px] text-slate-500">{file.name}</span>
          <div className="ml-auto flex items-center gap-1">
            <ToolButton
              label="Undo (Ctrl+Z)"
              disabled={!canUndo}
              onClick={undo}
            >
              <UndoIcon className="h-4 w-4" />
            </ToolButton>
            <ToolButton
              label="Redo (Ctrl+Shift+Z)"
              disabled={!canRedo}
              onClick={redo}
            >
              <RedoIcon className="h-4 w-4" />
            </ToolButton>
            <ToolButton label="Reset semua penyesuaian" onClick={resetAll}>
              <ResetIcon className="h-4 w-4" />
            </ToolButton>
            <Button
              size="sm"
              variant="ghost"
              icon={<EyeIcon className="h-3.5 w-3.5" />}
              onPointerDown={() => setCompare(true)}
              onPointerUp={() => setCompare(false)}
              onPointerLeave={() => setCompare(false)}
              onBlur={() => setCompare(false)}
              title="Tahan untuk melihat gambar asli"
            >
              Bandingkan
            </Button>
            <Button size="sm" variant="secondary" onClick={onReplace}>
              Ganti gambar
            </Button>
          </div>
        </div>

        <div className="panel relative flex min-h-[320px] flex-1 items-center justify-center overflow-hidden p-3">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(124,92,255,0.12),transparent_60%)]" />
          {docError ? (
            <div className="max-w-sm p-6 text-center">
              <Noted tone="warn">{docError}</Noted>
              <div className="mt-3">
                <Dropzone
                  compact
                  accept="image/*"
                  onFile={() => onReplace()}
                  title="Pilih gambar lain"
                  subtitle="JPG, PNG, WebP"
                />
              </div>
            </div>
          ) : !image ? (
            <div className="flex flex-col items-center gap-3 py-16 text-slate-400">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-brand-400" />
              <p className="text-[13px]">Menyiapkan gambar…</p>
            </div>
          ) : (
            <div className="relative inline-block checker max-h-[62vh] overflow-hidden rounded-lg">
              <canvas
                ref={canvasRef}
                className="block max-h-[62vh] max-w-full rounded-lg"
                style={{ maxWidth: '100%' }}
              />
              {showMask && cleanedForPreview ? (
                <canvas
                  ref={maskRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full rounded-lg"
                />
              ) : null}
              {compare && url ? (
                <img
                  src={url}
                  alt="Gambar asli"
                  className="absolute inset-0 h-full w-full rounded-lg object-contain"
                />
              ) : null}
              {brush !== 'off' && !compare ? (
                <canvas
                  ref={paintRef}
                  role="application"
                  aria-label={
                    brush === 'erase' ? 'Hapus sapuan manual' : 'Sapukan area bercak manual'
                  }
                  onPointerDown={startStroke}
                  onPointerMove={extendStroke}
                  onPointerUp={finishStroke}
                  onPointerCancel={finishStroke}
                  onPointerLeave={finishStroke}
                  className="absolute inset-0 h-full w-full cursor-crosshair touch-none rounded-lg"
                />
              ) : null}
            </div>
          )}

          {(artifacts.strength > 0 || strokes.length > 0) && cleanedForPreview ? (
            <div className="pointer-events-none absolute top-3 left-3">
              <Badge tone="mint">
                <EraserIcon className="h-3 w-3" /> Bercak dibersihkan
              </Badge>
            </div>
          ) : null}
          {brush !== 'off' ? (
            <div className="pointer-events-none absolute right-3 bottom-3">
              <Badge tone="brand">
                {brush === 'erase' ? 'Hapus sapuan' : 'Sapu bercak'} · seret pada gambar
              </Badge>
            </div>
          ) : null}
          {cutout ? (
            <div className="pointer-events-none absolute bottom-3 left-3">
              <Badge tone="mint">
                <SparklesIcon className="h-3 w-3" /> Latar dihapus
              </Badge>
            </div>
          ) : null}
          {compare ? (
            <div className="pointer-events-none absolute top-3 right-3">
              <Badge tone="neutral">Asli</Badge>
            </div>
          ) : null}
        </div>

        {/* Crop & rotate toolbar */}
        <div className="panel flex flex-wrap items-center gap-1.5 p-2">
          <ToolButton label="Putar ke kiri" onClick={() => rotateBy(-90)} disabled={!image}>
            <RotateLeftIcon className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Putar ke kanan" onClick={() => rotateBy(90)} disabled={!image}>
            <RotateRightIcon className="h-4 w-4" />
          </ToolButton>
          <span className="mx-0.5 h-6 w-px bg-white/10" />
          <ToolButton
            label="Balik horizontal"
            active={transform.flipH}
            disabled={!image}
            onClick={() => setTransform((current) => ({ ...current, flipH: !current.flipH }))}
          >
            <FlipHorizontalIcon className="h-4 w-4" />
          </ToolButton>
          <ToolButton
            label="Balik vertikal"
            active={transform.flipV}
            disabled={!image}
            onClick={() => setTransform((current) => ({ ...current, flipV: !current.flipV }))}
          >
            <FlipVerticalIcon className="h-4 w-4" />
          </ToolButton>
          <span className="mx-0.5 h-6 w-px bg-white/10" />
          <div className="min-w-[250px] flex-1">
            <Segmented
              size="sm"
              value={transform.aspect}
              onChange={(value: AspectId) =>
                setTransform((current) => ({ ...current, aspect: value }))
              }
              options={ASPECTS.map((aspect) => ({ value: aspect.id, label: aspect.label }))}
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={!transformActive}
            onClick={resetTransform}
            icon={<ResetIcon className="h-3.5 w-3.5" />}
          >
            Reset bingkai
          </Button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <LayersIcon className="h-3 w-3" /> Pratinjau {preview.width}px — ekspor memakai
            resolusi penuh. Rasio “Asli” memakai bingkai foto.
          </span>
        </div>
      </section>

      {/* Inspector */}
      <aside className="w-full shrink-0 lg:w-[360px]">
        <div className="panel space-y-4 p-3.5">
          <Segmented
            value={tab}
            onChange={setTab}
            wrap
            options={[
              { value: 'percantik', label: 'Percantik' },
              { value: 'bercak', label: 'Bercak' },
              { value: 'latar', label: 'Latar' },
              { value: 'teks', label: 'Teks' },
              { value: 'ekspor', label: 'Ekspor' },
            ]}
          />

          <div className="animate-pop space-y-4">
            {tab === 'percantik' ? (
              <BeautyPanel
                adjustments={adjustments}
                presetId={presetId}
                onChange={handleAdjust}
                onPreset={handlePreset}
                onAuto={handleAuto}
                autoBusy={autoBusy}
              />
            ) : null}

            {tab === 'bercak' ? (
              <ArtifactsPanel
                settings={artifacts}
                onChange={(patch) => setArtifacts((current) => ({ ...current, ...patch }))}
                stats={cleanedForPreview?.stats ?? null}
                busy={cleaning}
                showMask={showMask}
                onShowMask={setShowMask}
                brush={brush}
                onBrush={setBrush}
                brushSize={brushSize}
                onBrushSize={setBrushSize}
                strokeCount={strokes.length}
                onClearStrokes={() => setStrokes([])}
              />
            ) : null}

            {tab === 'latar' ? (
              <div className="space-y-4">
                <RemoveBackgroundCard
                  hasCutout={!!cutout}
                  removing={removing}
                  progress={segProgress}
                  error={segError}
                  quality={quality}
                  onQualityChange={setQuality}
                  onRemove={() => void handleRemoveBackground()}
                  onClear={clearCutout}
                />
                <div className="h-px bg-white/8" />
                <BackgroundPicker
                  background={background}
                  onChange={setBackground}
                  cutoutActive={!!cutout}
                />
              </div>
            ) : null}

            {tab === 'teks' ? (
              <TextPanel
                text={text}
                onChange={(patch) => setText((current) => ({ ...current, ...patch }))}
                onReset={() => setText(DEFAULT_TEXT)}
              />
            ) : null}

            {tab === 'ekspor' ? (
              <div className="space-y-4">
                <div>
                  <SectionTitle>Format</SectionTitle>
                  <Segmented
                    size="sm"
                    value={format}
                    onChange={setFormat}
                    options={EXPORT_FORMATS}
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {format === 'image/png'
                      ? 'PNG menyimpan transparansi dengan kualitas terbaik.'
                      : format === 'image/jpeg'
                        ? 'JPG paling kecil, tanpa transparansi (latar transparan jadi putih).'
                        : 'WebP: kualitas tinggi dengan ukuran lebih kecil dari PNG.'}
                  </p>
                </div>

                <div>
                  <SectionTitle
                    right={
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {targetSize.width} × {targetSize.height}
                      </span>
                    }
                  >
                    Ukuran
                  </SectionTitle>
                  <Segmented
                    size="sm"
                    value={String(scale)}
                    onChange={(value) => setScale(Number(value))}
                    options={[
                      { value: '1', label: '100%' },
                      { value: '0.75', label: '75%' },
                      { value: '0.5', label: '50%' },
                    ]}
                  />
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  loading={exporting}
                  onClick={() => void handleExport()}
                  icon={<DownloadIcon className="h-4 w-4" />}
                >
                  {exporting ? 'Menyiapkan…' : native ? 'Simpan / bagikan' : 'Unduh gambar'}
                </Button>

                {exportError ? <Noted tone="warn">{exportError}</Noted> : null}
                {exported ? (
                  <SuccessNote>
                    Berhasil — {formatBytes(exported.blob.size)} · {exported.filename}
                    <button
                      type="button"
                      className="ml-1 underline decoration-dotted hover:text-white"
                      onClick={() => void saveMedia(exported.blob, exported.filename)}
                    >
                      {native ? 'Bagikan lagi' : 'Unduh lagi'}
                    </button>
                  </SuccessNote>
                ) : null}

                <Noted>
                  <span className="inline-flex items-center gap-1">
                    <EyeIcon className="h-3 w-3" /> Ketajaman, kelembutan, teks, dan bingkai
                    diterapkan penuh pada resolusi asli saat ekspor.
                  </span>
                </Noted>

                <div className="text-[11px] leading-relaxed text-slate-500">
                  Semua proses berjalan di perangkat Anda. Tidak ada foto yang dikirim ke server.
                  {native
                    ? ' Di Android, berkas dikirim ke menu bagikan agar bisa disimpan ke Galeri atau Files.'
                    : ''}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </aside>
    </div>
  );
}
