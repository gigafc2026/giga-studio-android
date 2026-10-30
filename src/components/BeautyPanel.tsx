import { DEFAULT_ADJUSTMENTS, PRESETS, type Adjustments } from '../lib/editor';
import { Button, SectionTitle, Slider, cn } from './ui';
import { CheckIcon, ResetIcon, SparklesIcon } from './icons';

export function BeautyPanel({
  adjustments,
  presetId,
  onChange,
  onPreset,
  onAuto,
  autoBusy,
  sharpeningNote,
}: {
  adjustments: Adjustments;
  presetId: string | null;
  onChange: (patch: Partial<Adjustments>) => void;
  onPreset: (presetId: string) => void;
  onAuto?: () => void;
  autoBusy?: boolean;
  sharpeningNote?: string;
}) {
  return (
    <div className="space-y-4">
      {onAuto ? (
        <div className="relative overflow-hidden rounded-xl border border-brand-400/25 bg-linear-to-br from-brand-500/18 via-brand-500/6 to-accent-400/10 p-3">
          <div className="flex items-start gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-brand-200">
              <SparklesIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-white">Auto percantik</p>
              <p className="text-[11px] leading-snug text-slate-300/80">
                Menganalisis cahaya & warna, lalu menyetel koreksi terbaik secara otomatis.
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            className="mt-2.5 w-full"
            loading={autoBusy}
            onClick={onAuto}
          >
            {autoBusy ? 'Menganalisis…' : 'Terapkan auto percantik'}
          </Button>
        </div>
      ) : null}

      <div>
        <SectionTitle
          right={
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[11px]"
              onClick={() => onPreset('natural')}
              icon={<ResetIcon className="h-3 w-3" />}
            >
              Reset
            </Button>
          }
        >
          Gaya cepat
        </SectionTitle>
        <div className="grid grid-cols-2 gap-1.5">
          {PRESETS.map((preset) => {
            const active = preset.id === presetId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onPreset(preset.id)}
                className={cn(
                  'group relative overflow-hidden rounded-xl border px-2.5 py-2 text-left transition-all',
                  active
                    ? 'border-brand-400/60 bg-brand-500/12'
                    : 'border-white/8 bg-white/3 hover:border-white/20 hover:bg-white/6',
                )}
              >
                <span className="flex items-center gap-1 text-[12.5px] font-medium text-slate-100">
                  {preset.name}
                  {active ? (
                    <CheckIcon className="h-3 w-3 text-brand-300" />
                  ) : null}
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-tight text-slate-400">
                  {preset.hint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3.5">
        <SectionTitle>Penyesuaian manual</SectionTitle>
        <Slider
          label="Cahaya"
          min={40}
          max={170}
          value={adjustments.brightness}
          defaultValue={DEFAULT_ADJUSTMENTS.brightness}
          suffix="%"
          onChange={(brightness) => onChange({ brightness })}
        />
        <Slider
          label="Kontras"
          min={40}
          max={170}
          value={adjustments.contrast}
          defaultValue={DEFAULT_ADJUSTMENTS.contrast}
          suffix="%"
          onChange={(contrast) => onChange({ contrast })}
        />
        <Slider
          label="Saturasi"
          min={0}
          max={220}
          value={adjustments.saturation}
          defaultValue={DEFAULT_ADJUSTMENTS.saturation}
          suffix="%"
          onChange={(saturation) => onChange({ saturation })}
        />
        <Slider
          label="Kehangatan"
          min={-100}
          max={100}
          value={adjustments.warmth}
          defaultValue={DEFAULT_ADJUSTMENTS.warmth}
          onChange={(warmth) => onChange({ warmth })}
          hint="Negatif = dingin/kebiruan, positif = hangat/keemasan"
        />
        <Slider
          label="Ketajaman"
          min={0}
          max={100}
          value={adjustments.sharpen}
          defaultValue={DEFAULT_ADJUSTMENTS.sharpen}
          onChange={(sharpen) => onChange({ sharpen })}
          hint={sharpeningNote}
        />
        <Slider
          label="Kelembutan kulit"
          min={0}
          max={100}
          value={adjustments.smooth}
          defaultValue={DEFAULT_ADJUSTMENTS.smooth}
          onChange={(smooth) => onChange({ smooth })}
          hint="Menghaluskan tekstur sambil menjaga detail"
        />
        <Slider
          label="Vignette"
          min={0}
          max={100}
          value={adjustments.vignette}
          defaultValue={DEFAULT_ADJUSTMENTS.vignette}
          onChange={(vignette) => onChange({ vignette })}
          hint="Menggelapkan sudut untuk kesan sinematik"
        />
      </div>
    </div>
  );
}
