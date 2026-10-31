import {
  useCallback,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { CheckIcon, SpinnerIcon, UploadIcon } from './icons';

export function cn(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ');
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  const variants = {
    primary:
      'bg-linear-to-r from-brand-500 to-brand-400 text-white shadow-[0_10px_30px_-10px_rgba(124,92,255,0.9)] hover:from-brand-400 hover:to-brand-300',
    secondary: 'bg-white/8 text-slate-100 hover:bg-white/14 border border-white/10',
    outline: 'border border-white/15 text-slate-200 hover:bg-white/6',
    ghost: 'text-slate-300 hover:bg-white/8 hover:text-white',
  };
  const sizes = {
    sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg',
    md: 'h-10 px-4 text-sm gap-2 rounded-xl',
    lg: 'h-12 px-5 text-[15px] gap-2 rounded-xl',
  };

  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        'inline-flex select-none items-center justify-center font-medium transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400',
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? <SpinnerIcon className="h-4 w-4" /> : icon}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'brand',
  className,
}: {
  children: ReactNode;
  tone?: 'brand' | 'mint' | 'neutral' | 'warn';
  className?: string;
}) {
  const tones = {
    brand: 'bg-brand-500/15 text-brand-300 border-brand-400/25',
    mint: 'bg-emerald-400/12 text-emerald-300 border-emerald-400/25',
    neutral: 'bg-white/6 text-slate-300 border-white/10',
    warn: 'bg-amber-400/12 text-amber-300 border-amber-400/25',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tracking-wide',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
  suffix = '',
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (value: number) => void;
  suffix?: string;
  hint?: string;
}) {
  const id = useId();
  const progress = ((value - min) / (max - min)) * 100;
  const modified = defaultValue !== undefined && value !== defaultValue;

  return (
    <div className="group">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-slate-300">
          {label}
        </label>
        <button
          type="button"
          onClick={() => defaultValue !== undefined && onChange(defaultValue)}
          className={cn(
            'rounded-md px-1.5 py-0.5 text-[12px] font-semibold tabular-nums transition-colors',
            modified ? 'text-brand-300 hover:bg-white/10' : 'text-slate-400',
          )}
          title={modified ? 'Klik untuk reset' : undefined}
        >
          {value}
          {suffix}
        </button>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ ['--range-progress' as string]: `${progress}%` }}
        aria-label={label}
      />
      {hint ? <p className="-mt-0.5 text-[11px] leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  wrap = false,
}: {
  options: { value: T; label: ReactNode; title?: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  /** Let the options flow onto a second row when they do not fit. */
  wrap?: boolean;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex w-full items-center gap-1 rounded-xl border border-white/8 bg-black/25 p-1',
        wrap && 'flex-wrap',
        size === 'sm' ? 'text-[12px]' : 'text-[13px]',
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            role="tab"
            aria-selected={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 font-medium transition-all',
              wrap && 'min-w-[28%]',
              size === 'sm' ? 'py-1.5' : 'py-2',
              active
                ? 'bg-white/12 text-white shadow-sm ring-1 ring-white/10'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all',
        checked
          ? 'border-brand-400/40 bg-brand-500/10'
          : 'border-white/8 bg-white/3 hover:bg-white/6',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-slate-100">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">{description}</span>
        ) : null}
      </span>
      <span
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors',
          checked ? 'bg-brand-500' : 'bg-white/15',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
            checked ? 'left-[18px]' : 'left-0.5',
          )}
        />
      </span>
    </button>
  );
}

export function ProgressBar({ ratio, label }: { ratio: number; label?: string }) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="truncate">{label}</span>
          <span className="tabular-nums">{Math.round(ratio * 100)}%</span>
        </div>
      ) : null}
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-linear-to-r from-brand-500 to-accent-400 transition-[width] duration-200"
          style={{ width: `${Math.max(2, Math.min(100, ratio * 100))}%` }}
        />
      </div>
    </div>
  );
}

export function Dropzone({
  accept,
  onFile,
  title,
  subtitle,
  compact = false,
  icon,
  hint,
}: {
  accept: string;
  onFile: (file: File) => void;
  title: string;
  subtitle?: string;
  compact?: boolean;
  icon?: ReactNode;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file) onFile(file);
    },
    [onFile],
  );

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        handleFiles(event.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
      }}
      role="button"
      tabIndex={0}
      className={cn(
        'group flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed text-center transition-all duration-200',
        compact ? 'px-4 py-6' : 'px-6 py-12',
        dragging
          ? 'border-brand-400 bg-brand-500/12'
          : 'border-white/15 bg-white/2 hover:border-brand-400/60 hover:bg-white/5',
      )}
    >
      <span
        className={cn(
          'grid place-items-center rounded-2xl border border-white/10 bg-linear-to-br from-brand-500/25 to-accent-400/10 text-brand-200 transition-transform group-hover:scale-105',
          compact ? 'h-10 w-10' : 'h-14 w-14',
        )}
      >
        {icon ?? <UploadIcon className={compact ? 'h-5 w-5' : 'h-6 w-6'} />}
      </span>
      <div className="space-y-1">
        <p className={cn('font-semibold text-slate-100', compact ? 'text-sm' : 'text-base')}>
          {title}
        </p>
        {subtitle ? <p className="text-[12px] text-slate-400">{subtitle}</p> : null}
        {hint ? <p className="text-[11px] text-slate-500">{hint}</p> : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          handleFiles(event.target.files);
          event.target.value = '';
        }}
      />
    </div>
  );
}

export function SectionTitle({
  children,
  right,
  hint,
}: {
  children: ReactNode;
  right?: ReactNode;
  hint?: string;
}) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <div>
        <h3 className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
          {children}
        </h3>
        {hint ? <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p> : null}
      </div>
      {right}
    </div>
  );
}

export function Noted({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'warn' | 'brand';
  children: ReactNode;
}) {
  const tones = {
    neutral: 'border-white/8 bg-white/3 text-slate-400',
    warn: 'border-amber-400/20 bg-amber-400/8 text-amber-200/90',
    brand: 'border-brand-400/25 bg-brand-500/8 text-brand-200',
  };
  return (
    <div className={cn('rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed', tones[tone])}>
      {children}
    </div>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/8 px-3 py-2 text-[12px] text-emerald-200">
      <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
