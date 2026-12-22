import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { LoaderCircle, Star, X } from 'lucide-react';
import { discountPercent, formatINR } from '../lib/format';

export function Price({ price, mrp, size = 'md', className = '' }) {
  const { t } = useTranslation();
  const off = discountPercent(price, mrp);
  const big = size === 'lg';
  return (
    <p className={`flex flex-wrap items-baseline gap-x-2 ${className}`}>
      <span className={big ? 'text-2xl font-medium text-ink' : 'font-medium text-ink'}>{formatINR(price)}</span>
      {off > 0 ? (
        <>
          <span className={`text-taupe line-through ${big ? 'text-base' : 'text-sm'}`}>
            <span className="sr-only">{t('common.mrp')} </span>
            {formatINR(mrp)}
          </span>
          <span className={`font-medium text-sindoor ${big ? 'text-base' : 'text-sm'}`}>{t('common.off', { value: off })}</span>
        </>
      ) : null}
    </p>
  );
}

export function Rating({ value, count, compact = false }) {
  const { t } = useTranslation();
  if (!value) return null;
  return (
    <span className="inline-flex items-center gap-1 text-sm text-taupe" title={t('common.rated', { value })}>
      <Star className="size-3.5 fill-gold text-gold" aria-hidden />
      <span className="text-ink">{value.toFixed(1)}</span>
      {!compact && count ? <span>({t('common.reviews', { count })})</span> : null}
      <span className="sr-only">{t('common.rated', { value })}</span>
    </span>
  );
}

export function Spinner({ label, className = '' }) {
  const { t } = useTranslation();
  return (
    <div role="status" className={`flex items-center justify-center gap-2 py-16 text-taupe ${className}`}>
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}

/** A grey block in the shape of content that is still loading. */
export function Skeleton({ className = '' }) {
  return <div className={`bg-sand motion-safe:animate-pulse ${className}`} aria-hidden />;
}

/** Placeholder product cards while a grid loads; `className` sets the columns. */
export function CardsSkeleton({ count = 6, className = 'grid-cols-2 md:grid-cols-3' }) {
  const { t } = useTranslation();
  return (
    <div role="status" className={`mt-6 grid gap-x-4 gap-y-10 ${className}`}>
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[3/4] rounded-t-[999px] rounded-b-md" />
          <Skeleton className="mt-3 h-3 w-1/3 rounded" />
          <Skeleton className="mt-2 h-4 w-3/4 rounded" />
          <Skeleton className="mt-2 h-4 w-1/4 rounded" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder rows (orders, bag lines) while a list loads. */
export function RowsSkeleton({ count = 3 }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="mt-6 space-y-4">
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex gap-4 rounded-2xl border border-line p-5">
          <Skeleton className="h-24 w-18 shrink-0 rounded-md" />
          <div className="flex-1 space-y-2.5 pt-1">
            <Skeleton className="h-4 w-1/2 rounded" />
            <Skeleton className="h-3 w-1/3 rounded" />
            <Skeleton className="h-4 w-1/5 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** `as="h1"` when the empty state is the whole page (404, empty checkout). */
export function EmptyState({ title, body, action, as: Heading = 'h2' }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="arch mx-auto mb-6 h-24 w-16 border border-line bg-sand/60" aria-hidden />
      <Heading className="font-display text-2xl text-ink">{title}</Heading>
      {body ? <p className="mt-2 text-taupe">{body}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mx-auto max-w-md py-16 text-center">
      <h2 className="font-display text-2xl">{t('common.errorTitle')}</h2>
      <p className="mt-2 text-taupe">{message}</p>
      {onRetry ? (
        <button type="button" className="btn btn-outline mt-6" onClick={onRetry}>
          {t('common.retry')}
        </button>
      ) : null}
    </div>
  );
}

/** Accessible dialog: focus moves in, Escape closes, focus returns to the opener. */
export function Modal({ open, onClose, title, children, wide = false, labelledBy }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const autoId = useId();
  const titleId = labelledBy ?? autoId;

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const node = ref.current;
    const focusable = () => node?.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? [];
    (focusable()[1] ?? focusable()[0])?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        const items = [...focusable()].filter((el) => !el.disabled);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`max-h-[92dvh] w-full animate-rise overflow-y-auto rounded-t-2xl bg-ivory shadow-xl sm:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line bg-ivory px-5 py-4 sm:px-6">
          <h2 id={titleId} className="font-display text-xl">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="-mr-2 rounded-full p-2 text-taupe hover:bg-sand hover:text-ink" aria-label={t('common.close')}>
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="px-5 py-5 sm:px-6">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, error, hint, children, id, optional }) {
  const { t } = useTranslation();
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
        {optional ? <span className="ml-1 font-normal text-taupe">({t('common.optional')})</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-sindoor">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-taupe">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function PageHeader({ title, intro, children }) {
  return (
    <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">{title}</h1>
        {intro ? <p className="mt-2 text-taupe">{intro}</p> : null}
      </div>
      {children}
    </header>
  );
}

export function TextLink({ to, children, className = '' }) {
  return (
    <Link to={to} className={`link ${className}`}>
      {children}
    </Link>
  );
}
