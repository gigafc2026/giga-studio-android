import { DEFAULT_TEXT, type TextOverlay, type TextPosition } from '../lib/editor';
import { Noted, SectionTitle, Slider, cn } from './ui';

const COLORS = [
  '#ffffff',
  '#0b0b12',
  '#fde68a',
  '#fca5a5',
  '#86efac',
  '#7dd3fc',
  '#c4b5fd',
  '#fb7185',
];

const POSITIONS: { value: TextPosition; label: string }[] = [
  { value: 'top-left', label: 'Kiri atas' },
  { value: 'top', label: 'Atas' },
  { value: 'top-right', label: 'Kanan atas' },
  { value: 'left', label: 'Kiri' },
  { value: 'center', label: 'Tengah' },
  { value: 'right', label: 'Kanan' },
  { value: 'bottom-left', label: 'Kiri bawah' },
  { value: 'bottom', label: 'Bawah' },
  { value: 'bottom-right', label: 'Kanan bawah' },
];

export function TextPanel({
  text,
  onChange,
  onReset,
}: {
  text: TextOverlay;
  onChange: (patch: Partial<TextOverlay>) => void;
  onReset: () => void;
}) {
  const active = text.text.trim().length > 0;

  return (
    <div className="space-y-4">
      <div>
        <SectionTitle
          right={
            active ? (
              <button
                type="button"
                onClick={onReset}
                className="text-[11px] text-slate-400 underline decoration-dotted hover:text-white"
              >
                Hapus
              </button>
            ) : undefined
          }
          hint="Teks tampil di atas foto dan ikut tersimpan saat ekspor"
        >
          Teks & watermark
        </SectionTitle>
        <input
          type="text"
          value={text.text}
          maxLength={120}
          placeholder="Contoh: Giga Studio 2026"
          onChange={(event) => onChange({ text: event.target.value })}
          className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-[13px] text-slate-100 placeholder:text-slate-600 focus:border-brand-400/60 focus:outline-none"
        />
      </div>

      <Slider
        label="Ukuran teks"
        min={2}
        max={16}
        step={0.5}
        value={text.size}
        suffix="%"
        defaultValue={DEFAULT_TEXT.size}
        onChange={(value) => onChange({ size: value })}
      />

      <div>
        <SectionTitle>Warna</SectionTitle>
        <div className="flex flex-wrap items-center gap-2">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => onChange({ color })}
              aria-label={`Warna ${color}`}
              title={color}
              className={cn(
                'h-7 w-7 rounded-lg border transition-transform hover:scale-105',
                text.color.toLowerCase() === color.toLowerCase()
                  ? 'border-white ring-2 ring-brand-400/70'
                  : 'border-white/15',
              )}
              style={{ background: color }}
            />
          ))}
          <label className="relative grid h-7 w-7 cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed border-white/25 text-[10px] text-slate-400 hover:border-white/50">
            <span className="pointer-events-none">+</span>
            <input
              type="color"
              value={text.color}
              onChange={(event) => onChange({ color: event.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="Warna khusus"
            />
          </label>
        </div>
      </div>

      <div>
        <SectionTitle>Posisi</SectionTitle>
        <div className="grid w-[132px] grid-cols-3 gap-1 rounded-xl border border-white/8 bg-black/20 p-1">
          {POSITIONS.map((position) => {
            const selected = text.position === position.value;
            return (
              <button
                key={position.value}
                type="button"
                onClick={() => onChange({ position: position.value })}
                aria-label={position.label}
                aria-pressed={selected}
                title={position.label}
                className={cn(
                  'grid h-9 place-items-center rounded-lg transition-colors',
                  selected ? 'bg-brand-500/25' : 'hover:bg-white/8',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    selected ? 'bg-brand-200' : 'bg-white/30',
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>

      <Noted>
        Satu baris teks dengan efek bayangan agar tetap terbaca di latar terang. Ukuran otomatis
        mengecil bila terlalu lebar.
      </Noted>
    </div>
  );
}
