import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { formatBytes, formatTime } from '../lib/editor';
import {
  DEFAULT_AUDIO,
  audioGainAt,
  computePeaks,
  decodeAudioFile,
  encodeWav,
  isAudioDefault,
  normalizeAudio,
  renderAudioPcm,
  type AudioSettings,
} from '../lib/audio';
import { isNativeApp, saveMedia } from '../lib/save';
import { Badge, Button, Noted, ProgressBar, SectionTitle, Slider, SuccessNote } from './ui';
import {
  DownloadIcon,
  PauseIcon,
  PlayIcon,
  ResetIcon,
  ShieldIcon,
  WaveIcon,
} from './icons';

const WAVEFORM_BARS = 420;

export default function AudioEditor({ file, onReplace }: { file: File; onReplace: () => void }) {
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [decoding, setDecoding] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [settings, setSettings] = useState<AudioSettings>(DEFAULT_AUDIO);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);

  const [exporting, setExporting] = useState(false);
  const [exportStage, setExportStage] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<{
    blob: Blob;
    size: number;
    duration: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const rafRef = useRef(0);
  const startedAtRef = useRef(0);
  const offsetRef = useRef(0);
  const playingRef = useRef(false);
  const settingsRef = useRef(settings);

  const native = isNativeApp();
  const duration = buffer?.duration ?? 0;
  const normalized = useMemo(() => normalizeAudio(settings), [settings]);
  const fadeOverlaps = duration > 0 && normalized.fadeIn + normalized.fadeOut > duration;
  const fadeMax = Math.max(0.1, Math.min(15, duration || 15));

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const stopPlayback = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const source = sourceRef.current;
    sourceRef.current = null;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
      source.disconnect();
    }
    gainRef.current?.disconnect();
    gainRef.current = null;
    playingRef.current = false;
    setPlaying(false);
  }, []);

  const ensureContext = useCallback(() => {
    if (!contextRef.current) contextRef.current = new AudioContext();
    return contextRef.current;
  }, []);

  const play = useCallback(
    async (from: number) => {
      if (!buffer) return;
      stopPlayback();
      const context = ensureContext();
      try {
        await context.resume();
      } catch {
        /* the tap that started playback normally unlocks the context */
      }

      const source = context.createBufferSource();
      source.buffer = buffer;
      const gain = context.createGain();
      const offset = Math.max(0, Math.min(from, Math.max(0, buffer.duration - 0.03)));
      gain.gain.value = audioGainAt(offset, buffer.duration, normalizeAudio(settingsRef.current));
      source.connect(gain);
      gain.connect(context.destination);

      source.start(0, offset);
      sourceRef.current = source;
      gainRef.current = gain;
      startedAtRef.current = context.currentTime;
      offsetRef.current = offset;
      playingRef.current = true;
      setPlaying(true);
      setPosition(offset);

      source.onended = () => {
        if (sourceRef.current !== source) return;
        stopPlayback();
        setPosition(buffer.duration);
      };

      const tick = () => {
        if (sourceRef.current !== source) return;
        const current = Math.min(
          buffer.duration,
          offsetRef.current + (context.currentTime - startedAtRef.current),
        );
        setPosition(current);
        gain.gain.value = audioGainAt(current, buffer.duration, normalizeAudio(settingsRef.current));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [buffer, ensureContext, stopPlayback],
  );

  const togglePlay = useCallback(() => {
    if (!buffer) return;
    if (playingRef.current) {
      stopPlayback();
      return;
    }
    void play(position >= duration - 0.05 ? 0 : position);
  }, [buffer, duration, play, position, stopPlayback]);

  const seekTo = useCallback(
    (time: number) => {
      if (!buffer) return;
      const next = Math.max(0, Math.min(time, buffer.duration));
      setPosition(next);
      if (playingRef.current) void play(next);
    },
    [buffer, play],
  );

  // Decode the chosen file (MP3/WAV) into PCM once, then derive the waveform.
  useEffect(() => {
    let cancelled = false;
    stopPlayback();
    setBuffer(null);
    setPeaks([]);
    setPosition(0);
    setSettings(DEFAULT_AUDIO);
    setExportResult(null);
    setExportError(null);
    setLoadError(null);
    setDecoding(true);

    decodeAudioFile(file)
      .then((decoded) => {
        if (cancelled) return;
        setBuffer(decoded);
        setPeaks(computePeaks(decoded, WAVEFORM_BARS));
      })
      .catch(() => {
        if (!cancelled) setLoadError('Audio tidak bisa dibaca. Coba MP3 atau WAV.');
      })
      .finally(() => {
        if (!cancelled) setDecoding(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file, stopPlayback]);

  useEffect(
    () => () => {
      stopPlayback();
      const context = contextRef.current;
      contextRef.current = null;
      if (context) void context.close().catch(() => undefined);
    },
    [stopPlayback],
  );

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
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay]);

  // Waveform: peaks shaped by the live volume/fade envelope, plus a playhead.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(rect.width * dpr));
      const height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      const mid = height / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, mid - dpr / 2, width, dpr);

      const total = buffer?.duration ?? 0;
      if (!buffer || !total || !peaks.length) return;

      const fadeIn = normalized.fadeIn;
      const fadeOut = normalized.fadeOut;
      const overlap = fadeIn + fadeOut;
      const scale = overlap > total ? total / overlap : 1;
      const fadeInPx = Math.min(1, (fadeIn * scale) / total) * width;
      const fadeOutPx = Math.min(1, (fadeOut * scale) / total) * width;

      if (fadeInPx > 0) {
        ctx.fillStyle = 'rgba(52,211,153,0.10)';
        ctx.fillRect(0, 0, fadeInPx, height);
      }
      if (fadeOutPx > 0) {
        ctx.fillStyle = 'rgba(251,191,36,0.10)';
        ctx.fillRect(width - fadeOutPx, 0, fadeOutPx, height);
      }

      const count = peaks.length;
      const barWidth = Math.max(dpr, width / count - dpr * 0.6);
      for (let i = 0; i < count; i++) {
        const time = ((i + 0.5) / count) * total;
        const gain = audioGainAt(time, total, normalized);
        const peak = Math.min(1, peaks[i] * gain);
        const barHeight = Math.max(dpr, peak * (height * 0.44));
        const x = (i / count) * width;
        ctx.fillStyle = gain > 0.001 ? 'rgba(196,181,253,0.9)' : 'rgba(148,163,184,0.35)';
        ctx.fillRect(x, mid - barHeight, barWidth, barHeight * 2);
      }

      // Envelope line: 100% level sits at the top, fades dip towards the middle.
      const base = Math.max(0.0001, normalized.volume / 100);
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(52,211,153,0.95)';
      ctx.lineWidth = dpr * 1.5;
      for (let i = 0; i <= 120; i++) {
        const t = (i / 120) * total;
        const envelope = Math.min(1, audioGainAt(t, total, normalized) / base);
        const x = (i / 120) * width;
        const y = mid - envelope * (height * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const headX = Math.min(width, Math.max(0, (position / total) * width));
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(Math.max(0, headX - dpr), 0, dpr * 2, height);
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [buffer, peaks, normalized, position]);

  const seekFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !duration) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seekTo(ratio * duration);
  };

  const handleExport = useCallback(async () => {
    if (!buffer) return;
    stopPlayback();
    setExporting(true);
    setExportError(null);
    setExportResult(null);
    setExportStage('Memproses audio…');
    try {
      // Yield once so the progress state paints before the sample loop runs.
      await new Promise((resolve) => window.setTimeout(resolve, 40));
      const rendered = renderAudioPcm(buffer, settings);
      setExportStage('Menyusun berkas WAV…');
      const blob = encodeWav(rendered);
      setExportResult({ blob, size: blob.size, duration: rendered.duration });
      setExportStage('Menyimpan…');
      await saveMedia(blob, `giga-audio-${Date.now()}.wav`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Ekspor audio gagal.');
    } finally {
      setExporting(false);
      setExportStage('');
    }
  }, [buffer, settings, stopPlayback]);

  return (
    <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-start">
      <section className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">
            <WaveIcon className="h-3 w-3" />
            {buffer
              ? `${formatTime(buffer.duration)} · ${(buffer.sampleRate / 1000).toFixed(1)} kHz · ${Math.min(2, buffer.numberOfChannels)} ch`
              : 'Mendekode…'}
          </Badge>
          <Badge tone="mint">
            <ShieldIcon className="h-3 w-3" /> Diproses di perangkat
          </Badge>
          <span className="truncate text-[12px] text-slate-500">{file.name}</span>
          <div className="ml-auto">
            <Button size="sm" variant="secondary" onClick={onReplace}>
              Ganti audio
            </Button>
          </div>
        </div>

        <div className="panel relative flex min-h-[260px] flex-1 flex-col justify-center gap-3 p-4">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(124,92,255,0.12),transparent_60%)]" />

          {loadError ? (
            <Noted tone="warn">{loadError}</Noted>
          ) : (
            <>
              <div
                role="slider"
                tabIndex={0}
                aria-label="Posisi audio"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(position)}
                onPointerDown={seekFromPointer}
                className="relative h-[150px] w-full cursor-pointer touch-none overflow-hidden rounded-xl border border-white/8 bg-black/35"
              >
                <canvas ref={canvasRef} className="block h-full w-full" />
                {decoding ? (
                  <div className="absolute inset-0 grid place-items-center text-[12px] text-slate-400">
                    Membaca audio…
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400/80" /> fade in
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-400/80" /> fade out
                </span>
                <span className="ml-auto">Klik gelombang untuk melompat ke posisi</span>
              </div>
            </>
          )}
        </div>

        <div className="panel space-y-2.5 p-3">
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.01}
            value={Math.min(position, duration || 0)}
            onChange={(event) => seekTo(Number(event.target.value))}
            style={{
              ['--range-progress' as string]: duration
                ? `${(Math.min(position, duration) / duration) * 100}%`
                : '0%',
            }}
            aria-label="Waktu audio"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={togglePlay}
              disabled={!buffer}
              icon={playing ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
            >
              {playing ? 'Jeda' : 'Putar'}
            </Button>
            <span className="text-[12px] text-slate-400 tabular-nums">
              {formatTime(position)} / {formatTime(duration)}
            </span>
            <span className="ml-auto text-[11px] text-slate-500">
              Spasi memutar/menjeda
            </span>
          </div>
        </div>
      </section>

      <aside className="w-full shrink-0 lg:w-[360px]">
        <div className="panel space-y-4 p-3.5">
          <div>
            <SectionTitle hint="Diterapkan saat pratinjau dan ekspor">Volume</SectionTitle>
            <Slider
              label="Volume"
              min={0}
              max={200}
              step={1}
              defaultValue={100}
              value={settings.volume}
              suffix="%"
              onChange={(value) => setSettings((current) => ({ ...current, volume: value }))}
              hint="0% hening · 100% asli · 200% (+6 dB)"
            />
          </div>

          <div className="h-px bg-white/8" />

          <div>
            <SectionTitle hint="Durasi fade dihitung dari awal dan akhir klip">Fade</SectionTitle>
            <div className="space-y-3">
              <Slider
                label="Fade in"
                min={0}
                max={fadeMax}
                step={0.1}
                defaultValue={0}
                value={settings.fadeIn}
                suffix=" s"
                onChange={(value) => setSettings((current) => ({ ...current, fadeIn: value }))}
              />
              <Slider
                label="Fade out"
                min={0}
                max={fadeMax}
                step={0.1}
                defaultValue={0}
                value={settings.fadeOut}
                suffix=" s"
                onChange={(value) => setSettings((current) => ({ ...current, fadeOut: value }))}
              />
            </div>
            {fadeOverlaps ? (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-200/80">
                Fade in + fade out lebih panjang dari klip; keduanya diperkecil otomatis agar
                bertemu di tengah.
              </p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="flex-1"
              disabled={isAudioDefault(settings)}
              onClick={() => setSettings(DEFAULT_AUDIO)}
              icon={<ResetIcon className="h-3.5 w-3.5" />}
            >
              Atur ulang
            </Button>
          </div>

          <div className="h-px bg-white/8" />

          {exporting ? (
            <div className="space-y-2 rounded-xl border border-white/8 bg-white/3 p-3">
              <ProgressBar ratio={exportStage === 'Menyimpan…' ? 0.95 : 0.5} label={exportStage} />
            </div>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => void handleExport()}
              disabled={!buffer}
              icon={<DownloadIcon className="h-4 w-4" />}
            >
              {native ? 'Ekspor & bagikan WAV' : 'Ekspor WAV'}
            </Button>
          )}

          {exportError ? <Noted tone="warn">{exportError}</Noted> : null}
          {exportResult ? (
            <SuccessNote>
              Audio siap — {formatTime(exportResult.duration)} · {formatBytes(exportResult.size)} (WAV)
              <button
                type="button"
                className="ml-1 underline decoration-dotted hover:text-white"
                onClick={() =>
                  void saveMedia(exportResult.blob, `giga-audio-${Date.now()}.wav`)
                }
              >
                {native ? 'Bagikan lagi' : 'Unduh lagi'}
              </button>
            </SuccessNote>
          ) : null}

          <Noted>
            <span className="inline-flex items-start gap-1">
              <WaveIcon className="mt-0.5 h-3 w-3 shrink-0" />
              MP3/WAV didekode lokal, diolah sebagai PCM 16-bit, lalu diekspor sebagai WAV
              lossless. Tidak ada berkas yang diunggah.
            </span>
          </Noted>
        </div>
      </aside>
    </div>
  );
}
