import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AudioEditor from './components/AudioEditor';
import FamilyMonitorCard from './components/FamilyMonitorCard';
import ImageEditor from './components/ImageEditor';
import VideoEditor from './components/VideoEditor';
import { Badge, Button, Dropzone, Noted, cn } from './components/ui';
import {
  CpuIcon,
  DownloadIcon,
  EraserIcon,
  FilmIcon,
  ImageIcon,
  LayersIcon,
  ScissorsIcon,
  ShieldIcon,
  SparklesIcon,
  TypeIcon,
  UploadIcon,
  WandIcon,
  WaveIcon,
  ZapIcon,
} from './components/icons';

type Mode = 'image' | 'video' | 'audio';

const IMAGE_LIMIT = 60 * 1024 * 1024;
const VIDEO_LIMIT = 500 * 1024 * 1024;
const AUDIO_LIMIT = 50 * 1024 * 1024;

/** Fallback for files picked from the native menu, where no browser MIME exists. */
const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
};

function guessMime(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIME[extension] ?? '';
}

export default function App() {
  const [mode, setMode] = useState<Mode>('image');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeFile =
    mode === 'image' ? imageFile : mode === 'video' ? videoFile : audioFile;

  const handleFile = useCallback(
    (file: File, target?: Mode) => {
      // `target` is used when the file decides the mode (native menu, Explorer).
      const active = target ?? mode;
      setError(null);
      if (active === 'image') {
        if (!file.type.startsWith('image/')) {
          setError('Berkas itu bukan gambar. Pilih JPG, PNG, atau WebP.');
          return;
        }
        if (file.size > IMAGE_LIMIT) {
          setError('Gambar terlalu besar (maksimal 60 MB).');
          return;
        }
        setImageFile(file);
      } else if (active === 'video') {
        if (!file.type.startsWith('video/')) {
          setError('Berkas itu bukan video. Pilih MP4, WebM, atau MOV.');
          return;
        }
        if (file.size > VIDEO_LIMIT) {
          setError('Video terlalu besar (maksimal 500 MB).');
          return;
        }
        setVideoFile(file);
      } else {
        const looksAudio =
          file.type.startsWith('audio/') || /\.(mp3|wav)$/i.test(file.name);
        if (!looksAudio) {
          setError('Berkas itu bukan audio. Pilih MP3 atau WAV.');
          return;
        }
        if (file.size > AUDIO_LIMIT) {
          setError('Audio terlalu besar (maksimal 50 MB).');
          return;
        }
        setAudioFile(file);
      }
    },
    [mode],
  );

  /**
   * The native menu (Berkas → Buka gambar/video/audio) sends a path; the renderer
   * turns it back into a File so the editors receive the same object they get
   * from drag & drop. Without this the menu items did nothing at all.
   */
  useEffect(() => {
    const bridge = window.giga;
    if (!bridge?.onOpenPath) return undefined;
    return bridge.onOpenPath(async (filePath) => {
      const file = await bridge.readFile(filePath);
      if (!file) {
        setError('Berkas tidak bisa dibaca. Coba pilih ulang lewat tombol di jendela.');
        return;
      }
      const type = file.mime || guessMime(file.name);
      const next: Mode = type.startsWith('video/')
        ? 'video'
        : type.startsWith('audio/')
          ? 'audio'
          : 'image';
      setMode(next);
      // `bytes` arrives as a Uint8Array over IPC; copy it so the Blob owns a
      // plain ArrayBuffer (the shared-buffer type is not a valid BlobPart).
      const bytes = new Uint8Array(file.bytes);
      handleFile(new File([bytes.buffer], file.name, { type }), next);
    });
  }, [handleFile]);

  const clearActive = useCallback(() => {
    if (mode === 'image') setImageFile(null);
    else if (mode === 'video') setVideoFile(null);
    else setAudioFile(null);
  }, [mode]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-20 border-b border-white/6 bg-ink-950/70 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1520px] items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-linear-to-br from-brand-500 to-accent-400 text-white shadow-[0_8px_24px_-8px_rgba(124,92,255,0.9)]">
              <SparklesIcon className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <p className="text-[15px] font-semibold tracking-tight text-white">Giga Studio</p>
              <p className="text-[10.5px] tracking-wide text-slate-500 uppercase">
                Foto · video · audio
              </p>
            </div>
          </div>

          <div className="mx-auto flex items-center gap-1 rounded-xl border border-white/8 bg-black/30 p-1">
            {(
              [
                { value: 'image' as const, label: 'Gambar', icon: <ImageIcon className="h-3.5 w-3.5" /> },
                { value: 'video' as const, label: 'Video', icon: <FilmIcon className="h-3.5 w-3.5" /> },
                { value: 'audio' as const, label: 'Audio', icon: <WaveIcon className="h-3.5 w-3.5" /> },
              ] satisfies { value: Mode; label: string; icon: ReactNode }[]
            ).map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => switchMode(item.value)}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-all',
                  mode === item.value
                    ? 'bg-white/12 text-white shadow-sm ring-1 ring-white/10'
                    : 'text-slate-400 hover:text-slate-200',
                )}
              >
                {item.icon}
                {item.label}
                {mode === item.value &&
                (item.value === 'image' ? imageFile : item.value === 'video' ? videoFile : audioFile) ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-accent-400" />
                ) : null}
              </button>
            ))}
          </div>

          <span className="hidden sm:block">
            <Badge tone="mint">
              <ShieldIcon className="h-3 w-3" /> Diproses di perangkat
            </Badge>
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1520px] flex-1 flex-col px-4 py-6">
        {error ? (
          <div className="mb-4">
            <Noted tone="warn">{error}</Noted>
          </div>
        ) : null}

        {activeFile ? (
          mode === 'image' ? (
            <ImageEditor key={`${activeFile.name}-${activeFile.size}`} file={activeFile} onReplace={clearActive} />
          ) : mode === 'video' ? (
            <VideoEditor key={`${activeFile.name}-${activeFile.size}`} file={activeFile} onReplace={clearActive} />
          ) : (
            <AudioEditor key={`${activeFile.name}-${activeFile.size}`} file={activeFile} onReplace={clearActive} />
          )
        ) : (
          <Landing mode={mode} onFile={handleFile} />
        )}
      </main>

      <FamilyMonitorCard />

      <footer className="border-t border-white/6 py-4">
        <div className="mx-auto flex w-full max-w-[1520px] flex-col items-center justify-between gap-2 px-4 text-[11px] text-slate-500 sm:flex-row">
          <p>Giga Studio · editor foto, video & audio bertenaga AI di perangkat Anda.</p>
          <p className="flex items-center gap-1.5">
            <CpuIcon className="h-3 w-3" /> Segmentasi IS-Net · tidak ada berkas yang diunggah
          </p>
        </div>
      </footer>
    </div>
  );
}

function Landing({ mode, onFile }: { mode: Mode; onFile: (file: File) => void }) {
  const visualFeatures = [
    {
      icon: <EraserIcon className="h-4 w-4" />,
      title: 'Hapus latar otomatis',
      body: 'Satu klik, subjek terpisah dari latar dengan tepi yang rapi.',
    },
    {
      icon: <LayersIcon className="h-4 w-4" />,
      title: 'Ganti background',
      body: 'Warna solid, gradien, gambar sendiri, atau blur sinematik.',
    },
    {
      icon: <SparklesIcon className="h-4 w-4" />,
      title: 'Percantik instan',
      body: 'Auto koreksi cahaya, kontras, warna, ketajaman, dan kulit halus.',
    },
    {
      icon: <ZapIcon className="h-4 w-4" />,
      title: 'Artifact removal',
      body: 'Bersihkan bercak & noda otomatis — deteksi tepi menjaga detail tetap tajam.',
    },
    {
      icon: <ScissorsIcon className="h-4 w-4" />,
      title: 'Potong & rasio',
      body: 'Rasio media sosial, rotasi 90°, dan balik cermin untuk foto & video.',
    },
    {
      icon: <TypeIcon className="h-4 w-4" />,
      title: 'Teks & watermark',
      body: 'Tambahkan caption dengan ukuran, warna, dan posisi bebas.',
    },
    {
      icon: <FilmIcon className="h-4 w-4" />,
      title: 'Video AI per frame',
      body: 'Latar video diganti otomatis, lengkap dengan trim dan ekspor MP4.',
    },
  ];

  const audioFeatures = [
    {
      icon: <WaveIcon className="h-4 w-4" />,
      title: 'Volume naik/turun',
      body: 'Kecilkan sampai hening atau dorong hingga 200% (+6 dB).',
    },
    {
      icon: <SparklesIcon className="h-4 w-4" />,
      title: 'Fade in & fade out',
      body: 'Transisi halus di awal dan akhir audio dengan durasi bebas.',
    },
    {
      icon: <DownloadIcon className="h-4 w-4" />,
      title: 'Ekspor WAV lossless',
      body: 'Hasil PCM 16-bit siap dipakai di aplikasi editing lain.',
    },
    {
      icon: <ShieldIcon className="h-4 w-4" />,
      title: 'Tetap di perangkat',
      body: 'MP3/WAV didekode lokal; tidak ada berkas yang diunggah.',
    },
  ];

  const visualSteps = [
    {
      title: 'Pilih berkas',
      body: 'Gambar atau video tetap berada di perangkat Anda.',
    },
    {
      title: 'Hapus latar & percantik',
      body: 'AI memisahkan subjek, lalu panel percantik menyetel warna dan cahaya.',
    },
    {
      title: 'Ekspor',
      body: 'Simpan PNG/JPG/WebP, atau video MP4 dengan latar baru.',
    },
  ];

  const audioSteps = [
    {
      title: 'Pilih audio',
      body: 'MP3 atau WAV didekode langsung di perangkat.',
    },
    {
      title: 'Atur volume & fade',
      body: 'Geser slider, lalu dengarkan hasilnya lewat pratinjau.',
    },
    {
      title: 'Ekspor WAV',
      body: 'Hasil lossless dibagikan lewat menu Simpan/Bagikan.',
    },
  ];

  const isAudioMode = mode === 'audio';
  const features = isAudioMode ? audioFeatures : visualFeatures;
  const steps = isAudioMode ? audioSteps : visualSteps;

  return (
    <div className="flex flex-1 flex-col justify-center py-4">
      <div className="mx-auto w-full max-w-5xl">
        <div className="mb-8 text-center">
          <Badge tone="brand" className="mb-4">
            <WandIcon className="h-3 w-3" /> AI berjalan lokal — tanpa API key
          </Badge>
          <h1 className="text-balance text-4xl font-semibold tracking-tight text-white sm:text-5xl">
            {isAudioMode ? 'Poles audio,' : 'Percantik foto & video,'}
            <span className="bg-linear-to-r from-brand-300 via-brand-400 to-accent-400 bg-clip-text text-transparent">
              {' '}
              {isAudioMode ? 'volume & fade.' : 'latar otomatis.'}
            </span>
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-pretty text-[14.5px] leading-relaxed text-slate-400">
            {isAudioMode
              ? 'Atur volume, fade in, dan fade out untuk MP3 atau WAV. Dengarkan pratinjau langsung, lalu ekspor WAV lossless — semuanya di perangkat Anda.'
              : 'Hapus latar belakang dalam sekali klik, ganti dengan latar baru, lalu poles warna dan ketajamannya. Semua diproses di perangkat Anda — cepat, privat, tanpa unggahan.'}
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="panel p-4 sm:p-6">
            <Dropzone
              accept={
                isAudioMode
                  ? 'audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav'
                  : mode === 'image'
                    ? 'image/*'
                    : 'video/*'
              }
              onFile={onFile}
              icon={
                isAudioMode ? (
                  <WaveIcon className="h-6 w-6" />
                ) : mode === 'image' ? (
                  <UploadIcon className="h-6 w-6" />
                ) : (
                  <FilmIcon className="h-6 w-6" />
                )
              }
              title={
                isAudioMode
                  ? 'Tarik audio ke sini atau klik untuk memilih'
                  : mode === 'image'
                    ? 'Tarik gambar ke sini atau klik untuk memilih'
                    : 'Tarik video ke sini atau klik untuk memilih'
              }
              subtitle={
                isAudioMode
                  ? 'MP3 · WAV · hingga 50 MB'
                  : mode === 'image'
                    ? 'JPG · PNG · WebP · hingga 60 MB'
                    : 'MP4 · WebM · MOV · hingga 500 MB'
              }
              hint={
                isAudioMode
                  ? 'Volume, fade in, dan fade out — pratinjau langsung sebelum ekspor'
                  : mode === 'image'
                    ? 'Cocok untuk foto produk, potret, dan konten media sosial'
                    : 'Disarankan klip pendek (di bawah 30 detik) agar ekspor AI cepat'
              }
            />

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {features.map((feature) => (
                <div
                  key={feature.title}
                  className="flex items-start gap-2.5 rounded-xl border border-white/6 bg-white/2 p-3"
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-500/15 text-brand-300">
                    {feature.icon}
                  </span>
                  <div>
                    <p className="text-[12.5px] font-medium text-slate-100">{feature.title}</p>
                    <p className="text-[11.5px] leading-snug text-slate-400">{feature.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel flex flex-col gap-3 p-4">
            <p className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              Cara kerja
            </p>
            <ol className="space-y-3">
              {steps.map((step, index) => (
                <li key={step.title} className="flex gap-2.5">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-[11px] font-semibold text-brand-300">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-[12.5px] font-medium text-slate-100">{step.title}</p>
                    <p className="text-[11.5px] leading-snug text-slate-400">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-auto space-y-2 rounded-xl border border-white/8 bg-white/3 p-3">
              <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-slate-200">
                <ShieldIcon className="h-3.5 w-3.5 text-emerald-300" /> Privat secara desain
              </p>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Model AI diunduh sekali ke cache aplikasi. Foto dan video tidak pernah meninggalkan
                perangkat.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept =
                  isAudioMode
                    ? 'audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav'
                    : mode === 'image'
                      ? 'image/*'
                      : 'video/*';
                input.onchange = () => {
                  const file = input.files?.[0];
                  if (file) onFile(file);
                };
                input.click();
              }}
              icon={<UploadIcon className="h-3.5 w-3.5" />}
            >
              Pilih berkas cepat
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
