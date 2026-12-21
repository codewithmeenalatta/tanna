import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';

/** Chart colours, validated for colour-blind separation and contrast on the ivory card surface. */
export const CHART = { live: '#0E8A62', photo: '#B8691A', grid: '#E8DFD1', axis: '#6E645B', surface: '#FBF8F2' };

export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export function AdminHeader({ title, intro, children }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl leading-tight md:text-4xl">{title}</h1>
        {intro && <p className="mt-1 max-w-prose text-taupe">{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-3">{children}</div>}
    </header>
  );
}

const TONES = {
  jade: 'bg-jade-tint text-jade-dark',
  sindoor: 'bg-sindoor-tint text-sindoor',
  gold: 'bg-[#f3e9d2] text-[#7a5d1f]',
  neutral: 'bg-sand text-ink',
};

export function Pill({ tone = 'neutral', children }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

export const DRESS_STATUS_TONE = { published: 'jade', draft: 'gold', archived: 'neutral' };
export const ORDER_STATUS_TONE = {
  placed: 'gold',
  confirmed: 'gold',
  packed: 'neutral',
  shipped: 'neutral',
  out_for_delivery: 'neutral',
  delivered: 'jade',
  cancelled: 'sindoor',
};

export function SearchInput({ value, onChange, placeholder, label }) {
  return (
    <label className="relative block w-full sm:w-72">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-taupe" aria-hidden />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="field pl-9" />
    </label>
  );
}

/** Filter tabs with counts, e.g. All / Draft (3) / Published (38). */
export function FilterTabs({ value, onChange, options, label }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value || 'all'}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-9 rounded-full border px-3.5 text-sm transition-colors ${
            value === o.value ? 'border-ink bg-ink text-ivory' : 'border-line text-ink hover:border-ink'
          }`}
        >
          {o.label}
          {o.count !== undefined && <span className={`ml-1.5 tabular-nums ${value === o.value ? 'text-ivory/70' : 'text-taupe'}`}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Pager({ page, pages, onChange }) {
  const { t } = useTranslation();
  if (!pages || pages <= 1) return null;
  return (
    <nav aria-label={t('common.page')} className="mt-4 flex items-center justify-end gap-2 text-sm">
      <button type="button" onClick={() => onChange(page - 1)} disabled={page <= 1} className="btn btn-ghost min-h-9 px-3" aria-label={t('common.previous')}>
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span className="tabular-nums text-taupe">{t('admin.common.page', { page, pages })}</span>
      <button type="button" onClick={() => onChange(page + 1)} disabled={page >= pages} className="btn btn-ghost min-h-9 px-3" aria-label={t('common.next')}>
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </nav>
  );
}

/** A bordered table shell that scrolls sideways on small screens. */
export function TableShell({ children, label, minWidth = 'min-w-[640px]' }) {
  return (
    <div className="relative overflow-x-auto rounded-xl border border-line bg-ivory" role="region" aria-label={label} tabIndex={0}>
      <table className={`w-full ${minWidth} border-collapse text-sm`}>{children}</table>
    </div>
  );
}

export const th = 'whitespace-nowrap border-b border-line px-4 py-3 text-left font-medium text-taupe';
export const td = 'border-b border-line/70 px-4 py-3 align-middle';

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-line bg-ivory p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-baseline justify-between gap-3">
          {title && <h2 className="text-[15px] font-medium">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
