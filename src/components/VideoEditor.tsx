import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ASPECTS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_BACKGROUND,
  analyzeAndEnhance,
  cropToAspect,
  formatBytes,
  formatTime,
  presetById,
  renderComposite,
  type Adjustments,
  type AspectId,
  type BackgroundSpec,
} from '../lib/editor';
import {
  DEFAULT_AUDIO,
  audioGainAt,
  isAudioDefault,
  normalizeAudio,
  type AudioSettings,
} from '../lib/audio';
import {
  getLastInferenceMs,
  imageDataToBitmap,
  imageSourceToImageData,
  removeImageBackground,
  warmUpSegmentation,
  type SegmentProgress,
  type SegmentQuality,
} from '../lib/segmenter';
import { isNativeApp, saveMedia } from '../lib/save';
import { canUseWebCodecs, exportVideo } from '../lib/video';
import { BackgroundPicker } from './BackgroundPanel';
import { BeautyPanel } from './BeautyPanel';
import {
  Badge,
  Button,
  Noted,
  ProgressBar,
  SectionTitle,
  Segmented,
  Slider,
  SuccessNote,
  Toggle,
} from './ui';
import {
  CloseIcon,
  DownloadIcon,
  FilmIcon,
  PauseIcon,
  PlayIcon,
  ResetIcon,
  ScissorsIcon,
  SparklesIcon,
  WandIcon,
} from './icons';

type Tab = 'potong' | 'percantik' | 'latar' | 'ekspor';
type Resolution = '480' | '720' | '1080' | 'source';

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

function targetDimensions(
  meta: { width: number; height: number },
  resolution: Resolution,
): { width: number; height: number } {
  if (!meta.width || !meta.height) return { width: 0, height: 0 };
  const maxHeight = resolution === 'source' ? meta.height : Number(resolution);
  const factor = Math.min(1, maxHeight / meta.height);
  return {
    width: even(Math.min(1920, meta.width * factor)),
    height: even(meta.height * factor),
  };
}

export default function VideoEditor({ file, onReplace }: { file: File; onReplace: () => void }) {
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState({ duration: 0, width: 0, height: 0 });
  const [loadError, setLoadError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [muted, setMuted] = useState(true);
  const [trim, setTrim] = useState({ start: 0, end: 0 });
  const [aspect, setAspect] = useState<AspectId>('original');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(DEFAULT_AUDIO);

  const [adjustments, setAdjustments] = useState<Adjustments>(DEFAULT_ADJUSTMENTS);
  const [presetId, setPresetId] = useState<string | null>('natural');
  const [background, setBackground] = useState<BackgroundSpec>({
    ...DEFAULT_BACKGROUND,
    kind: 'blur',
    blur: 20,
  });

  const [aiMode, setAiMode] = useState(false);
  const [quality, setQuality] = useState<SegmentQuality>('fast');
  const [aiPreview, setAiPreview] = useState<ImageBitmap | null>(null);
  const [aiPreviewBusy, setAiPreviewBusy] = useState(false);
  const [aiProgress, setAiProgress] = useState<SegmentProgress | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [warmingModel, setWarmingModel] = useState(false);

  const [tab, setTab] = useState<Tab>('potong');
  const [resolution, setResolution] = useState<Resolution>('720');
  const [fps, setFps] = useState(24);
  const [inferenceMs, setInferenceMs] = useState(0);

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ ratio: 0, stage: '' });
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<{
    blob: Blob;
    extension: string;
    size: number;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const webCodecs = useMemo(() => canUseWebCodecs(), []);
  const native = isNativeApp();

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrcUrl(url);
    setMeta({ duration: 0, width: 0, height: 0 });
    setLoadError(null);
    setPlaying(false);
    setCurrentTime(0);
    setTrim({ start: 0, end: 0 });
    setAiPreview((current) => {
      current?.close();
      return null;
    });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!aiMode) return;
    let cancelled = false;
    setWarmingModel(true);
    warmUpSegmentation(quality).finally(() => {
      if (!cancelled) setWarmingModel(false);
    });
    return () => {
      cancelled = true;
    };
  }, [aiMode, quality]);

  const previewSize = useMemo(() => {
    if (!meta.width || !meta.height) return { width: 2, height: 2 };
    const factor = Math.min(1, 1280 / meta.width, 720 / meta.height);
    const fitted = cropToAspect(
      even(meta.width * factor),
      even(meta.height * factor),
      aspect,
    );
    return { width: even(fitted.width), height: even(fitted.height) };
  }, [meta, aspect]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !meta.width) return;

    if (canvas.width !== previewSize.width) canvas.width = previewSize.width;
    if (canvas.height !== previewSize.height) canvas.height = previewSize.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let lastDrawn = -1;
    let force = true;

    const draw = () => {
      // Only repaint when the frame actually changed; a paused preview should
      // not burn CPU redrawing identical pixels 60 times a second.
      if (
        video.readyState >= 2 &&
        (force || !video.paused || video.currentTime !== lastDrawn)
      ) {
        renderComposite(ctx, {
          width: previewSize.width,
          height: previewSize.height,
          source: video,
          foreground: aiPreview,
          background,
          adjustments,
          sharpen: false,
          fit: 'cover',
        });
        lastDrawn = video.currentTime;
        force = false;
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [previewSize, background, adjustments, aiPreview, meta.width]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const video = videoRef.current;
      if (!video) return;
      setCurrentTime(video.currentTime);
      if (video.currentTime >= trim.end - 0.03) {
        video.pause();
        video.currentTime = trim.start;
        setCurrentTime(trim.start);
        setPlaying(false);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [playing, trim.start, trim.end]);

  // Mirror the export envelope in the preview so volume/fades can be heard.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const clip = Math.max(0.01, trim.end - trim.start);
    if (!includeAudio) {
      video.volume = 0;
      return;
    }
    const position = Math.max(0, Math.min(video.currentTime - trim.start, clip));
    video.volume = Math.max(
      0,
      Math.min(1, audioGainAt(position, clip, normalizeAudio(audioSettings))),
    );
  }, [audioSettings, includeAudio, trim.start, trim.end, currentTime]);

  const handleAdjust = useCallback((patch: Partial<Adjustments>) => {
    setAdjustments((current) => ({ ...current, ...patch }));
    setPresetId(null);
  }, []);

  const handlePreset = useCallback((id: string) => {
    setPresetId(id);
    setAdjustments(presetById(id));
  }, []);

  const handleAuto = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setAdjustments(analyzeAndEnhance(video));
    setPresetId(null);
  }, []);

  const togglePlay = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      video.pause();
      setPlaying(false);
      return;
    }
    dismissAiPreview();
    if (video.currentTime < trim.start || video.currentTime >= trim.end) {
      video.currentTime = trim.start;
    }
    try {
      await video.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  }, [playing, trim.start, trim.end]);

  function dismissAiPreview() {
    setAiPreview((current) => {
      current?.close();
      return null;
    });
  }

  const seekTo = useCallback((time: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setPlaying(false);
    dismissAiPreview();
    const next = Math.max(0, Math.min(time, meta.duration || 0));
    video.currentTime = next;
    setCurrentTime(next);
  }, [meta.duration]);

  // Spasi = putar/jeda, panah kiri/kanan = geser satu frame (Shift = satu detik).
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
      if (event.code === 'Space') {
        event.preventDefault();
        void togglePlay();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const step = event.shiftKey ? 1 : 1 / Math.max(1, fps);
        seekTo(currentTime + (event.key === 'ArrowRight' ? step : -step));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, seekTo, currentTime, fps]);

  const previewAiFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setPlaying(false);
    setAiPreviewBusy(true);
    setAiError(null);
    setAiProgress(null);
    try {
      const data = imageSourceToImageData(video, 960);
      const cut = await removeImageBackground(data, { quality, onProgress: setAiProgress });
      const bitmap = await imageDataToBitmap(cut);
      setAiPreview((current) => {
        current?.close();
        return bitmap;
      });
      setInferenceMs(getLastInferenceMs());
      setAiMode(true);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : 'Gagal memproses frame.');
    } finally {
      setAiPreviewBusy(false);
      setAiProgress(null);
    }
  }, [quality]);

  const exportDimensions = useMemo(() => {
    const base = targetDimensions(meta, resolution);
    if (!base.width || !base.height) return base;
    const fitted = cropToAspect(base.width, base.height, aspect);
    return { width: even(fitted.width), height: even(fitted.height) };
  }, [meta, resolution, aspect]);

  const clipDuration = Math.max(0, trim.end - trim.start);
  const estimatedFrames = Math.round(clipDuration * fps);
  const fadeMax = Math.max(0.1, Math.min(15, clipDuration || 15));

  const handleExport = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !exportDimensions.width) return;
    video.pause();
    setPlaying(false);
    setExporting(true);
    setExportError(null);
    setExportResult(null);
    setExportProgress({ ratio: 0, stage: 'Menyiapkan ekspor…' });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await exportVideo({
        file,
        start: trim.start,
        end: trim.end,
        width: exportDimensions.width,
        height: exportDimensions.height,
        fps,
        adjustments,
        background,
        aiBackground: aiMode,
        quality,
        includeAudio,
        audio: audioSettings,
        onProgress: setExportProgress,
        signal: controller.signal,
      });
      setExportResult({
        blob: result.blob,
        extension: result.extension,
        size: result.blob.size,
      });
      await saveMedia(result.blob, `giga-video-${Date.now()}.${result.extension}`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setExportProgress({ ratio: 0, stage: 'Ekspor dibatalkan' });
      } else {
        setExportError(error instanceof Error ? error.message : 'Ekspor gagal.');
      }
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  }, [
    file,
    trim.start,
    trim.end,
    exportDimensions,
    fps,
    adjustments,
    background,
    aiMode,
    quality,
    includeAudio,
    audioSettings,
  ]);

  return (
    <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-start">
      <section className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">
            <FilmIcon className="h-3 w-3" />
            {meta.width ? `${meta.width} × ${meta.height} · ${formatTime(meta.duration)}` : 'Memuat…'}
          </Badge>
          <Badge tone="brand">
            <WandIcon className="h-3 w-3" /> AI lokal
          </Badge>
          <span className="truncate text-[12px] text-slate-500">{file.name}</span>
          <div className="ml-auto">
            <Button size="sm" variant="secondary" onClick={onReplace}>
              Ganti video
            </Button>
          </div>
        </div>

        <div className="panel relative flex min-h-[320px] flex-1 flex-col items-center justify-center gap-3 overflow-hidden p-3">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(124,92,255,0.12),transparent_60%)]" />

          <video
            ref={videoRef}
            src={srcUrl ?? undefined}
            className="hidden"
            playsInline
            muted={muted}
            preload="auto"
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              const apply = () => {
                if (!Number.isFinite(video.duration) || video.duration <= 0) return;
                setMeta({
                  duration: video.duration,
                  width: video.videoWidth,
                  height: video.videoHeight,
                });
                setTrim({ start: 0, end: video.duration });
                setCurrentTime(0);
              };
              if (Number.isFinite(video.duration) && video.duration > 0) {
                apply();
                return;
              }
              // MediaRecorder WebM reports Infinity until the browser scans to the end.
              const onDurationChange = () => {
                if (!Number.isFinite(video.duration) || video.duration <= 0) return;
                video.removeEventListener('durationchange', onDurationChange);
                video.currentTime = 0;
                apply();
              };
              video.addEventListener('durationchange', onDurationChange);
              try {
                video.currentTime = 1e101;
              } catch {
                /* keep the metadata event as-is */
              }
            }}
            onError={() =>
              setLoadError('Video tidak bisa dibuka. Coba MP4 (H.264) atau WebM.')
            }
          />

          {loadError ? (
            <div className="max-w-sm p-6 text-center">
              <Noted tone="warn">{loadError}</Noted>
            </div>
          ) : (
            <div className="relative flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className="block max-h-[56vh] max-w-full rounded-lg shadow-[0_20px_60px_-20px_rgba(0,0,0,0.9)]"
              />
              {aiPreview ? (
                <div className="absolute top-2 left-2 flex items-center gap-2">
                  <Badge tone="mint">
                    <SparklesIcon className="h-3 w-3" /> Pratinjau AI
                  </Badge>
                  <button
                    type="button"
                    onClick={dismissAiPreview}
                    className="grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                    title="Tutup pratinjau"
                  >
                    <CloseIcon className="h-3 w-3" />
                  </button>
                </div>
              ) : null}
              {!aiPreview && aiMode && !exporting ? (
                <div className="absolute bottom-2 left-2">
                  <Badge tone="neutral">
                    Mode AI aktif — efek terlihat saat ekspor atau lewat tombol “Pratinjau AI”
                  </Badge>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Transport */}
        <div className="panel space-y-2.5 p-3">
          <div className="relative h-1.5 rounded-full bg-white/10">
            <div
              className="absolute inset-y-0 rounded-full bg-brand-500/60"
              style={{
                left: meta.duration ? `${(trim.start / meta.duration) * 100}%` : '0%',
                right: meta.duration ? `${(1 - trim.end / meta.duration) * 100}%` : '0%',
              }}
            />
            <div
              className="absolute -top-1 h-3.5 w-0.5 rounded bg-white shadow"
              style={{
                left: meta.duration ? `${(currentTime / meta.duration) * 100}%` : '0%',
              }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={meta.duration || 1}
            step={0.01}
            value={currentTime}
            onChange={(event) => seekTo(Number(event.target.value))}
            style={{
              ['--range-progress' as string]: meta.duration
                ? `${(currentTime / meta.duration) * 100}%`
                : '0%',
            }}
            aria-label="Waktu video"
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => void togglePlay()}
              icon={playing ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
              disabled={!meta.duration}
            >
              {playing ? 'Jeda' : 'Putar'}
            </Button>
            <span className="text-[12px] text-slate-400 tabular-nums">
              {formatTime(currentTime)} / {formatTime(meta.duration)}
            </span>
            <span className="text-[11px] text-slate-500">
              klip {formatTime(clipDuration)}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setMuted((value) => !value)}>
                {muted ? 'Suara mati' : 'Suara aktif'}
              </Button>
              {aiMode ? (
                <Button
                  size="sm"
                  variant="outline"
                  loading={aiPreviewBusy}
                  onClick={() => void previewAiFrame()}
                  icon={<WandIcon className="h-3.5 w-3.5" />}
                >
                  Pratinjau AI
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <aside className="w-full shrink-0 lg:w-[360px]">
        <div className="panel space-y-4 p-3.5">
          <Segmented
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'potong', label: 'Potong' },
              { value: 'percantik', label: 'Percantik' },
              { value: 'latar', label: 'Latar' },
              { value: 'ekspor', label: 'Ekspor' },
            ]}
          />

          <div className="animate-pop space-y-4">
            {tab === 'potong' ? (
              <div className="space-y-4">
                <div>
                  <SectionTitle hint="Bagian tengah video dipakai bila rasio berbeda dengan sumber">
                    Rasio bingkai
                  </SectionTitle>
                  <Segmented
                    size="sm"
                    value={aspect}
                    onChange={setAspect}
                    options={ASPECTS.map((item) => ({ value: item.id, label: item.label }))}
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                    Ekspor: {exportDimensions.width} × {exportDimensions.height} px
                  </p>
                </div>
                <div className="h-px bg-white/8" />
                <div>
                  <SectionTitle hint="Geser untuk menentukan bagian video yang dipakai">
                    Durasi klip
                  </SectionTitle>
                  <div className="space-y-3">
                    <Slider
                      label="Mulai"
                      min={0}
                      max={Math.max(0.1, meta.duration)}
                      step={0.05}
                      value={trim.start}
                      suffix=" s"
                      onChange={(value) =>
                        setTrim((current) => ({
                          ...current,
                          start: Math.min(value, Math.max(0, current.end - 0.2)),
                        }))
                      }
                    />
                    <Slider
                      label="Selesai"
                      min={0}
                      max={Math.max(0.1, meta.duration)}
                      step={0.05}
                      value={trim.end}
                      suffix=" s"
                      onChange={(value) =>
                        setTrim((current) => ({
                          ...current,
                          end: Math.max(value, Math.min(meta.duration, current.start + 0.2)),
                        }))
                      }
                    />
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => setTrim((current) => ({ ...current, start: currentTime }))}>
                      Awal = posisi ini
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => setTrim((current) => ({ ...current, end: currentTime }))}>
                      Akhir = posisi ini
                    </Button>
                  </div>
                </div>
                <Noted>
                  <span className="inline-flex items-start gap-1">
                    <ScissorsIcon className="mt-0.5 h-3 w-3 shrink-0" />
                    Klip baru: {formatTime(trim.start)} – {formatTime(trim.end)} ({clipDuration.toFixed(1)} s)
                  </span>
                </Noted>
                <div className="rounded-xl border border-white/8 bg-white/3 p-3 text-[11.5px] leading-relaxed text-slate-400">
                  <p className="mb-1 font-medium text-slate-200">Tips hasil maksimal</p>
                  <ul className="list-inside list-disc space-y-1">
                    <li>Pilih “Cerah” atau “Auto percantik” untuk video yang kurang cahaya.</li>
                    <li>Mode AI terbaik untuk subjek manusia dengan latar ramai.</li>
                    <li>Ekspor 720p cukup untuk media sosial dan jauh lebih cepat.</li>
                    <li>Spasi memutar/menjeda, ← → menggeser satu frame.</li>
                  </ul>
                </div>
              </div>
            ) : null}

            {tab === 'percantik' ? (
              <BeautyPanel
                adjustments={adjustments}
                presetId={presetId}
                onChange={handleAdjust}
                onPreset={handlePreset}
                onAuto={handleAuto}
                sharpeningNote="Diterapkan saat ekspor agar pratinjau tetap mulus"
              />
            ) : null}

            {tab === 'latar' ? (
              <div className="space-y-4">
                <div className="space-y-2.5 rounded-xl border border-white/8 bg-white/3 p-3">
                  <Toggle
                    checked={aiMode}
                    onChange={(checked) => {
                      setAiMode(checked);
                      if (!checked) dismissAiPreview();
                      if (checked && background.kind === 'blur') setBackground((current) => ({ ...current, kind: 'gradient' }));
                    }}
                    label="Ganti latar otomatis (AI)"
                    description="AI memisahkan subjek di setiap frame saat ekspor. Model berjalan di perangkat."
                  />
                  {aiMode ? (
                    <>
                      <Segmented
                        size="sm"
                        value={quality}
                        onChange={setQuality}
                        options={[
                          { value: 'fast', label: 'Cepat', title: 'isnet_quint8 — cocok untuk video' },
                          { value: 'standard', label: 'Detail', title: 'isnet_fp16 — lebih halus, lebih lambat' },
                        ]}
                      />
                      <Button
                        variant="secondary"
                        className="w-full"
                        loading={aiPreviewBusy}
                        onClick={() => void previewAiFrame()}
                        icon={<WandIcon className="h-4 w-4" />}
                      >
                        Pratinjau AI di frame ini
                      </Button>
                      {aiPreviewBusy && aiProgress ? (
                        <ProgressBar ratio={aiProgress.ratio} label={aiProgress.message} />
                      ) : null}
                      {warmingModel && !aiPreviewBusy ? (
                        <p className="text-[10.5px] text-slate-500">
                          Menyiapkan model AI agar pratinjau & ekspor lebih cepat…
                        </p>
                      ) : null}
                      {aiError ? <Noted tone="warn">{aiError}</Noted> : null}
                      <p className="text-[10.5px] leading-relaxed text-slate-500">
                        Ekspor AI memproses {estimatedFrames} frame satu per satu
                        {inferenceMs
                          ? ` (±${(inferenceMs / 1000).toFixed(1)} detik/frame → sekitar ${Math.max(1, Math.ceil((inferenceMs * estimatedFrames) / 60000))} menit).`
                          : '.'}{' '}
                        Gunakan 480p dan 15 fps untuk hasil tercepat.
                      </p>
                    </>
                  ) : null}
                </div>

                <BackgroundPicker
                  background={background}
                  onChange={setBackground}
                  allowTransparent={false}
                  cutoutActive={aiMode}
                />

                {aiMode && !webCodecs ? (
                  <Noted tone="warn">
                    Browser ini belum mendukung WebCodecs, jadi ekspor memakai perekaman real-time
                    tanpa AI per frame.
                  </Noted>
                ) : null}
              </div>
            ) : null}

            {tab === 'ekspor' ? (
              <div className="space-y-4">
                <div>
                  <SectionTitle
                    right={
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {exportDimensions.width} × {exportDimensions.height}
                      </span>
                    }
                  >
                    Resolusi
                  </SectionTitle>
                  <Segmented
                    size="sm"
                    value={resolution}
                    onChange={setResolution}
                    options={[
                      { value: '480', label: '480p' },
                      { value: '720', label: '720p' },
                      { value: '1080', label: '1080p' },
                      { value: 'source', label: 'Asli' },
                    ]}
                  />
                </div>

                <div>
                  <SectionTitle>Frame rate</SectionTitle>
                  <Segmented
                    size="sm"
                    value={String(fps)}
                    onChange={(value) => setFps(Number(value))}
                    options={[
                      { value: '15', label: '15 fps' },
                      { value: '24', label: '24 fps' },
                      { value: '30', label: '30 fps' },
                    ]}
                  />
                </div>

                <div
                  className={`space-y-3 rounded-xl border border-white/8 bg-white/3 p-3 transition-opacity ${
                    includeAudio ? '' : 'opacity-60'
                  }`}
                >
                  <SectionTitle
                    hint={
                      includeAudio
                        ? 'Diterapkan ke audio asli saat ekspor'
                        : 'Aktifkan audio asli di bawah untuk memakai pengaturan ini'
                    }
                  >
                    Volume & fade
                  </SectionTitle>
                  <Slider
                    label="Volume"
                    min={0}
                    max={200}
                    step={1}
                    defaultValue={100}
                    value={audioSettings.volume}
                    suffix="%"
                    onChange={(value) =>
                      setAudioSettings((current) => ({ ...current, volume: value }))
                    }
                    hint="0% hening · 100% asli · 200% (+6 dB)"
                  />
                  <Slider
                    label="Fade in"
                    min={0}
                    max={fadeMax}
                    step={0.1}
                    defaultValue={0}
                    value={audioSettings.fadeIn}
                    suffix=" s"
                    onChange={(value) =>
                      setAudioSettings((current) => ({ ...current, fadeIn: value }))
                    }
                  />
                  <Slider
                    label="Fade out"
                    min={0}
                    max={fadeMax}
                    step={0.1}
                    defaultValue={0}
                    value={audioSettings.fadeOut}
                    suffix=" s"
                    onChange={(value) =>
                      setAudioSettings((current) => ({ ...current, fadeOut: value }))
                    }
                  />
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] leading-snug text-slate-500">
                      {clipDuration > 0 &&
                      audioSettings.fadeIn + audioSettings.fadeOut > clipDuration
                        ? 'Fade lebih panjang dari klip — keduanya diperkecil otomatis.'
                        : `Klip ${clipDuration.toFixed(1)} s`}
                    </p>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isAudioDefault(audioSettings)}
                      onClick={() => setAudioSettings(DEFAULT_AUDIO)}
                      icon={<ResetIcon className="h-3.5 w-3.5" />}
                    >
                      Reset
                    </Button>
                  </div>
                </div>

                <Toggle
                  checked={includeAudio}
                  onChange={setIncludeAudio}
                  label="Sertakan audio asli"
                  description={
                    includeAudio
                      ? 'Audio klip asli dipotong mengikuti trim, volume & fade.'
                      : 'Ekspor video tanpa suara.'
                  }
                />

                {aiMode ? (
                  <Toggle
                    checked={aiMode}
                    onChange={setAiMode}
                    label="Ganti latar AI saat ekspor"
                    description={
                      inferenceMs
                        ? `${estimatedFrames} frame · ±${Math.max(1, Math.ceil((inferenceMs * estimatedFrames) / 60000))} menit`
                        : `${estimatedFrames} frame akan diproses AI`
                    }
                  />
                ) : null}

                {exporting ? (
                  <div className="space-y-2 rounded-xl border border-white/8 bg-white/3 p-3">
                    <ProgressBar ratio={exportProgress.ratio} label={exportProgress.stage} />
                    <Button
                      size="sm"
                      variant="ghost"
                      className="w-full"
                      onClick={() => abortRef.current?.abort()}
                    >
                      Batalkan ekspor
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full"
                    onClick={() => void handleExport()}
                    disabled={!meta.duration}
                    icon={<DownloadIcon className="h-4 w-4" />}
                  >
                    {native ? 'Ekspor & bagikan' : 'Ekspor video'}
                  </Button>
                )}

                {exportError ? <Noted tone="warn">{exportError}</Noted> : null}
                {exportResult ? (
                  <SuccessNote>
                    Video siap — {formatBytes(exportResult.size)} ({exportResult.extension.toUpperCase()})
                    <button
                      type="button"
                      className="ml-1 underline decoration-dotted hover:text-white"
                      onClick={() =>
                        void saveMedia(
                          exportResult.blob,
                          `giga-video-${Date.now()}.${exportResult.extension}`,
                        )
                      }
                    >
                      {native ? 'Bagikan lagi' : 'Unduh lagi'}
                    </button>
                  </SuccessNote>
                ) : null}

                <Noted>
                  <span className="inline-flex items-center gap-1">
                    <DownloadIcon className="h-3 w-3" />
                    {webCodecs
                      ? 'Menggunakan encoder H.264 bawaan browser (WebCodecs) + audio asli.'
                      : 'Browser ini memakai perekaman kanvas (WebM) tanpa AI per frame.'}
                  </span>
                </Noted>

                <div className="text-[11px] leading-relaxed text-slate-500">
                  Video tidak pernah diunggah. Ekspor berjalan sepenuhnya di perangkat Anda.
                  {native
                    ? ' Di Android, video dikirim ke menu bagikan agar bisa disimpan ke Galeri atau Files.'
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
