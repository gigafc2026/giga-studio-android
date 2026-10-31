import {
  ARTIFACT_RADII,
  DEFAULT_ARTIFACTS,
  DEFAULT_BRUSH_SIZE,
  type ArtifactRadius,
  type ArtifactSettings,
  type ArtifactStats,
} from '../lib/artifacts';
import { Button, SectionTitle, Slider, Segmented, Toggle, Noted, cn } from './ui';
import { CheckIcon, CloseIcon, EraserIcon, ResetIcon } from './icons';

export type BrushMode = 'off' | 'paint' | 'erase';

export function ArtifactsPanel({
  settings,
  onChange,
  stats,
  busy,
  showMask,
  onShowMask,
  brush,
  onBrush,
  brushSize,
  onBrushSize,
  strokeCount,
  onClearStrokes,
}: {
  settings: ArtifactSettings;
  onChange: (patch: Partial<ArtifactSettings>) => void;
  stats: ArtifactStats | null;
  busy: boolean;
  showMask: boolean;
  onShowMask: (value: boolean) => void;
  brush: BrushMode;
  onBrush: (mode: BrushMode) => void;
  brushSize: number;
  onBrushSize: (value: number) => void;
  strokeCount: number;
  onClearStrokes: () => void;
}) {
  const active = settings.strength > 0 || strokeCount > 0;
  const coverage = stats ? Math.round(stats.coverage * 1000) / 10 : 0;

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-xl border border-brand-400/25 bg-linear-to-br from-brand-500/18 via-brand-500/6 to-accent-400/10 p-3">
        <div className="flex items-start gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-brand-200">
            <EraserIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-white">Artifact removal</p>
            <p className="text-[11px] leading-snug text-slate-300/80">
              Mendeteksi noda, bintik, dan artefak kompresi, lalu mengisinya dengan warna
              sekitarnya. Deteksi tepi menjaga garis wajah & objek tetap tajam.
            </p>
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          {[
            { label: 'Ringan', value: 35 },
            { label: 'Sedang', value: 62 },
            { label: 'Kuat', value: 88 },
          ].map((preset) => {
            const selected = Math.abs(settings.strength - preset.value) < 3;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChange({ strength: preset.value })}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[12px] font-medium transition-all',
                  selected
                    ? 'border-brand-400/60 bg-brand-500/18 text-white'
                    : 'border-white/10 bg-white/4 text-slate-300 hover:bg-white/8 hover:text-white',
                )}
              >
                {preset.label}
                {selected ? <CheckIcon className="h-3 w-3 text-brand-300" /> : null}
              </button>
            );
          })}
        </div>
      </div>

      <Slider
        label="Kekuatan filter"
        min={0}
        max={100}
        value={settings.strength}
        defaultValue={DEFAULT_ARTIFACTS.strength}
        onChange={(strength) => onChange({ strength })}
        hint={
          active
            ? 'Semakin tinggi, semakin agresif bercak dihapus dan piksel sekitar dihaluskan.'
            : 'Geser untuk mengaktifkan pembersihan otomatis.'
        }
      />

      <div>
        <SectionTitle hint="Sesuaikan dengan ukuran noda pada foto.">Ukuran bercak</SectionTitle>
        <Segmented
          size="sm"
          value={settings.radius}
          onChange={(radius: ArtifactRadius) => onChange({ radius })}
          options={ARTIFACT_RADII.map((item) => ({ value: item.id, label: item.label }))}
        />
      </div>

      <div className="space-y-2.5 rounded-xl border border-white/8 bg-white/3 p-2.5">
        <SectionTitle hint="Tandai sendiri bagian yang harus dibersihkan.">Sapuan manual</SectionTitle>
        <Segmented
          size="sm"
          value={brush}
          onChange={(mode: BrushMode) => onBrush(mode)}
          options={[
            { value: 'off', label: 'Nonaktif' },
            { value: 'paint', label: 'Sapu' },
            { value: 'erase', label: 'Hapus' },
          ]}
        />
        <Slider
          label="Ukuran kuas"
          min={0.5}
          max={8}
          step={0.5}
          value={brushSize}
          defaultValue={DEFAULT_BRUSH_SIZE}
          suffix="%"
          onChange={onBrushSize}
          hint="Sentuh atau seret pada gambar untuk menandai bercak."
        />
        <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-400">
          <span>
            {strokeCount === 0 ? (
              'Belum ada sapuan.'
            ) : (
              <>
                <b className="text-brand-300">{strokeCount}</b> sapuan tersimpan
              </>
            )}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[11px]"
            disabled={strokeCount === 0}
            onClick={onClearStrokes}
            icon={<CloseIcon className="h-3 w-3" />}
          >
            Hapus semua
          </Button>
        </div>
        <p className="text-[10.5px] leading-snug text-slate-500">
          Sapuan tetap ada saat ekspor. Memutar atau memotong bingkai mengosongkan sapuan.
        </p>
      </div>

      <div className="space-y-1.5">
        <Toggle
          checked={settings.edgeGuard}
          onChange={(edgeGuard) => onChange({ edgeGuard })}
          label="Deteksi tepi"
          description="Sobel edge map melindungi garis mata, rambut, dan tepi objek agar tidak ikut kabur."
        />
        <Toggle
          checked={showMask}
          onChange={onShowMask}
          disabled={!active}
          label="Sorot area bercak"
          description="Menampilkan peta merah area yang akan dibersihkan."
        />
      </div>

      <div className="rounded-xl border border-white/8 bg-white/3 px-3 py-2 text-[11.5px]">
        {!active ? (
          <span className="text-slate-500">Filter belum aktif.</span>
        ) : busy ? (
          <span className="text-slate-300">Menganalisis piksel…</span>
        ) : stats ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
            <span>
              Area bercak{' '}
              <b className={coverage > 0 ? 'text-brand-300' : 'text-slate-300'}>
                {coverage.toFixed(1)}%
              </b>
            </span>
            {stats.manual > 0 ? (
              <span className="tabular-nums">
                manual <b className="text-brand-300">{Math.round(stats.manual * 1000) / 10}%</b>
              </span>
            ) : null}
            <span className="tabular-nums">radius {stats.blurRadius}px</span>
            <span className="tabular-nums text-slate-500">{stats.ms} ms</span>
          </div>
        ) : (
          <span className="text-slate-500">Menunggu hasil…</span>
        )}
      </div>

      {active && stats && stats.coverage === 0 && strokeCount === 0 ? (
        <Noted>
          Tidak ada bercak yang cocok pada pengaturan ini. Coba naikkan kekuatan atau pilih
          ukuran bercak yang lebih besar.
        </Noted>
      ) : (
        <Noted>
          Pembersihan berjalan di perangkat, tanpa server, dan ikut terbawa ke hasil ekspor.
          <span className="ml-1">
            <button
              type="button"
              className="text-slate-300 underline decoration-dotted hover:text-white"
              onClick={() => onChange({ ...DEFAULT_ARTIFACTS })}
            >
              <ResetIcon className="mr-0.5 inline h-3 w-3" />
              Reset filter
            </button>
          </span>
        </Noted>
      )}
    </div>
  );
}
