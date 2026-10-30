import type { ReactNode } from 'react';
import {
  GRADIENTS,
  SOLID_SWATCHES,
  type BackgroundKind,
  type BackgroundSpec,
} from '../lib/editor';
import type { SegmentProgress, SegmentQuality } from '../lib/segmenter';
import {
  Badge,
  Button,
  Dropzone,
  Noted,
  ProgressBar,
  SectionTitle,
  Segmented,
  Slider,
  cn,
} from './ui';
import { CheckIcon, CpuIcon, EraserIcon, ImageIcon, UploadIcon, WandIcon } from './icons';

export function RemoveBackgroundCard({
  hasCutout,
  removing,
  progress,
  error,
  quality,
  onQualityChange,
  onRemove,
  onClear,
}: {
  hasCutout: boolean;
  removing: boolean;
  progress: SegmentProgress | null;
  error: string | null;
  quality: SegmentQuality;
  onQualityChange: (quality: SegmentQuality) => void;
  onRemove: () => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-white/8 bg-white/3 p-3">
      <div className="flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-500/20 text-brand-300">
          <WandIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-[13px] font-semibold text-white">Hapus latar otomatis</p>
            {hasCutout ? <Badge tone="mint">Aktif</Badge> : null}
          </div>
          <p className="text-[11px] leading-snug text-slate-400">
            AI memisahkan subjek dari latar. Diproses di perangkat, tanpa unggah ke server.
          </p>
        </div>
      </div>

      {!hasCutout ? (
        <>
          <Segmented
            size="sm"
            value={quality}
            onChange={onQualityChange}
            options={[
              { value: 'standard', label: 'Kualitas tinggi', title: 'Model isnet_fp16 (~44 MB)' },
              { value: 'fast', label: 'Cepat', title: 'Model isnet_quint8 (~22 MB)' },
            ]}
          />
          <Button
            variant="primary"
            className="w-full"
            loading={removing}
            onClick={onRemove}
            icon={<EraserIcon className="h-4 w-4" />}
          >
            {removing ? 'Memproses…' : 'Hapus latar sekarang'}
          </Button>
        </>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={onRemove} loading={removing}>
            Proses ulang
          </Button>
          <Button size="sm" variant="ghost" onClick={onClear}>
            Batalkan
          </Button>
        </div>
      )}

      {removing && progress ? (
        <ProgressBar ratio={progress.ratio} label={progress.message} />
      ) : null}

      {error ? (
        <Noted tone="warn">
          <span className="font-medium">Gagal memproses:</span> {error}
        </Noted>
      ) : null}

      {!hasCutout && !removing ? (
        <p className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
          <CpuIcon className="h-3 w-3" /> Model diunduh sekali (±22–44 MB), lalu diproses lokal ±3–8
          detik.
        </p>
      ) : null}
    </div>
  );
}

function Swatch({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'relative grid h-9 place-items-center overflow-hidden rounded-lg border transition-all',
        active
          ? 'border-brand-400 ring-2 ring-brand-400/40'
          : 'border-white/10 hover:border-white/30',
      )}
    >
      {children}
      {active ? (
        <span className="absolute inset-0 grid place-items-center bg-black/30 text-white">
          <CheckIcon className="h-4 w-4" />
        </span>
      ) : null}
    </button>
  );
}

export function BackgroundPicker({
  background,
  onChange,
  allowTransparent = true,
  cutoutActive,
}: {
  background: BackgroundSpec;
  onChange: (background: BackgroundSpec) => void;
  allowTransparent?: boolean;
  cutoutActive: boolean;
}) {
  const kinds: { value: BackgroundKind; label: string }[] = allowTransparent
    ? [
        { value: 'transparent', label: 'Bening' },
        { value: 'color', label: 'Warna' },
        { value: 'gradient', label: 'Gradien' },
        { value: 'image', label: 'Gambar' },
        { value: 'blur', label: 'Blur' },
      ]
    : [
        { value: 'color', label: 'Warna' },
        { value: 'gradient', label: 'Gradien' },
        { value: 'image', label: 'Gambar' },
        { value: 'blur', label: 'Blur' },
      ];

  const currentKind = kinds.some((kind) => kind.value === background.kind)
    ? background.kind
    : 'color';

  async function handleBgFile(file: File) {
    if (!file.type.startsWith('image/')) return;
    // The blob URL stays alive for the page session: the image doubles as the
    // thumbnail and as the canvas source during export.
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      onChange({ ...background, kind: 'image', image, imageName: file.name });
    } catch {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div className="space-y-3">
      <SectionTitle hint={cutoutActive ? undefined : 'Terlihat penuh setelah latar dihapus'}>
        Latar belakang
      </SectionTitle>
      <Segmented
        size="sm"
        value={currentKind}
        onChange={(kind) => onChange({ ...background, kind })}
        options={kinds}
      />

      {currentKind === 'transparent' ? (
        <Noted>PNG transparan — cocok untuk stiker, produk, atau konten media sosial.</Noted>
      ) : null}

      {currentKind === 'color' ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={background.color}
              onChange={(event) => onChange({ ...background, color: event.target.value })}
              className="h-9 w-9 rounded-lg border border-white/15"
              aria-label="Warna latar"
            />
            <input
              type="text"
              value={background.color}
              onChange={(event) => onChange({ ...background, color: event.target.value })}
              className="h-9 w-24 rounded-lg border border-white/10 bg-black/30 px-2 text-[12px] text-slate-200 uppercase outline-none focus:border-brand-400"
              aria-label="Kode warna hex"
            />
            <div className="ml-auto flex gap-1.5">
              {SOLID_SWATCHES.slice(0, 5).map((color) => (
                <button
                  key={color}
                  type="button"
                  title={color}
                  onClick={() => onChange({ ...background, color })}
                  className="h-6 w-6 rounded-full border border-white/20"
                  style={{ background: color }}
                />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-8 gap-1.5">
            {SOLID_SWATCHES.map((color) => (
              <Swatch
                key={color}
                title={color}
                active={background.color.toLowerCase() === color.toLowerCase()}
                onClick={() => onChange({ ...background, color })}
              >
                <span className="h-full w-full" style={{ background: color }} />
              </Swatch>
            ))}
          </div>
        </div>
      ) : null}

      {currentKind === 'gradient' ? (
        <div className="grid grid-cols-4 gap-1.5">
          {GRADIENTS.map((gradient) => (
            <Swatch
              key={gradient.id}
              title={gradient.name}
              active={background.gradientId === gradient.id}
              onClick={() => onChange({ ...background, gradientId: gradient.id })}
            >
              <span
                className="h-full w-full"
                style={{
                  backgroundImage: `linear-gradient(135deg, ${gradient.from}, ${gradient.to})`,
                }}
              />
            </Swatch>
          ))}
        </div>
      ) : null}

      {currentKind === 'image' ? (
        <div className="space-y-2">
          {background.image ? (
            <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/3 p-2">
              <img
                src={background.image.src}
                alt="Latar terpilih"
                className="h-10 w-14 rounded-md object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] text-slate-200">{background.imageName}</p>
                <p className="text-[10.5px] text-slate-500">Diskalakan otomatis memenuhi kanvas</p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onChange({ ...background, image: null, imageName: null })}
              >
                Ganti
              </Button>
            </div>
          ) : null}
          <Dropzone
            compact
            accept="image/*"
            icon={<UploadIcon className="h-5 w-5" />}
            title={background.image ? 'Ganti gambar latar' : 'Unggah gambar latar'}
            subtitle="JPG, PNG, atau WebP"
            onFile={handleBgFile}
          />
        </div>
      ) : null}

      {currentKind === 'blur' ? (
        <Slider
          label="Kekuatan blur"
          min={6}
          max={48}
          value={background.blur}
          defaultValue={18}
          suffix=" px"
          onChange={(blur) => onChange({ ...background, blur })}
        />
      ) : null}

      {!cutoutActive && currentKind !== 'blur' ? (
        <Noted tone="brand">
          <span className="inline-flex items-center gap-1">
            <ImageIcon className="h-3 w-3" /> Aktifkan “Hapus latar otomatis” agar latar baru
            terlihat di belakang subjek.
          </span>
        </Noted>
      ) : null}
    </div>
  );
}
