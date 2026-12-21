import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { SlidersHorizontal, X } from 'lucide-react';
import ProductCard from '../components/ProductCard';
import { SIZES } from '../components/SizeFinder';
import { EmptyState, ErrorState, Modal } from '../components/ui';
import { formatINR } from '../lib/format';
import { useApi, useTitle } from '../lib/useApi';

const OCCASIONS = ['wedding', 'festive', 'party', 'office', 'casual'];
const TYPES = ['saree', 'lehenga', 'anarkali', 'kurta-set', 'sharara', 'gown', 'maxi', 'midi', 'mini', 'jumpsuit', 'blazer', 'co-ord', 'shirt-dress', 'top'];
const PRICE_BANDS = [
  { id: 'u3', max: 2999 },
  { id: '3-8', min: 3000, max: 7999 },
  { id: '8-20', min: 8000, max: 19999 },
  { id: 'o20', min: 20000 },
];
const SORTS = ['featured', 'newest', 'popular', 'rating', 'price-asc', 'price-desc'];
const FILTER_KEYS = ['style', 'occasion', 'type', 'size', 'color', 'minPrice', 'maxPrice', 'featured'];

const csv = (value) => (value ? value.split(',').filter(Boolean) : []);

function useShopParams() {
  const [params, setParams] = useSearchParams();
  const read = useMemo(
    () => ({
      q: params.get('q') ?? '',
      style: params.get('style') ?? '',
      occasion: csv(params.get('occasion')),
      type: csv(params.get('type')),
      size: csv(params.get('size')),
      color: params.get('color') ?? '',
      minPrice: params.get('minPrice') ?? '',
      maxPrice: params.get('maxPrice') ?? '',
      featured: params.get('featured') ?? '',
      sort: SORTS.includes(params.get('sort')) ? params.get('sort') : 'featured',
      page: Math.max(1, Number(params.get('page')) || 1),
    }),
    [params],
  );
  const update = (changes, { keepPage = false } = {}) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      const v = Array.isArray(value) ? value.join(',') : value;
      if (v === '' || v === undefined || v === null) next.delete(key);
      else next.set(key, String(v));
    }
    if (!keepPage) next.delete('page');
    setParams(next, { preventScrollReset: keepPage ? false : true });
  };
  const clear = () => {
    const next = new URLSearchParams();
    if (read.q) next.set('q', read.q);
    if (read.sort !== 'featured') next.set('sort', read.sort);
    setParams(next, { preventScrollReset: true });
  };
  return { read, update, clear };
}

function toggle(list, value) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function FilterGroup({ title, children }) {
  return (
    <fieldset className="border-b border-line py-5 first:pt-0">
      <legend className="mb-3 text-[15px] font-medium text-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

function CheckRow({ checked, onChange, label, count }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-3 text-[15px] text-ink">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-4 shrink-0 accent-jade" />
      <span className="flex-1">{label}</span>
      {count !== undefined ? <span className="text-sm text-taupe">{count}</span> : null}
    </label>
  );
}

function Filters({ read, update, meta }) {
  const { t } = useTranslation();
  const band = PRICE_BANDS.find((b) => String(b.min ?? '') === read.minPrice && String(b.max ?? '') === read.maxPrice)?.id ?? '';
  const bandLabel = (b) =>
    b.min === undefined
      ? t('shop.under', { value: formatINR(b.max + 1) })
      : b.max === undefined
        ? t('shop.above', { value: formatINR(b.min) })
        : t('shop.between', { min: formatINR(b.min), max: formatINR(b.max + 1) });

  return (
    <div>
      <FilterGroup title={t('shop.filterStyle')}>
        <div className="grid grid-cols-3 gap-2">
          {['', 'ethnic', 'western'].map((s) => (
            <label
              key={s || 'all'}
              className={`flex min-h-10 cursor-pointer items-center justify-center rounded-full border text-sm transition-colors ${
                read.style === s ? 'border-ink bg-ink text-ivory' : 'border-line hover:border-ink/50'
              }`}
            >
              <input type="radio" name="style" className="sr-only" checked={read.style === s} onChange={() => update({ style: s })} />
              {s ? t(`catalog.style.${s}`) : t('shop.any')}
            </label>
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title={t('shop.filterOccasion')}>
        {OCCASIONS.map((o) => (
          <CheckRow
            key={o}
            label={t(`catalog.occasion.${o}`)}
            count={meta?.occasions?.[o]}
            checked={read.occasion.includes(o)}
            onChange={() => update({ occasion: toggle(read.occasion, o) })}
          />
        ))}
      </FilterGroup>

      <FilterGroup title={t('shop.filterType')}>
        {TYPES.filter((ty) => !meta || meta.types?.[ty]).map((ty) => (
          <CheckRow
            key={ty}
            label={t(`catalog.type.${ty}`)}
            count={meta?.types?.[ty]}
            checked={read.type.includes(ty)}
            onChange={() => update({ type: toggle(read.type, ty) })}
          />
        ))}
      </FilterGroup>

      <FilterGroup title={t('shop.filterSize')}>
        <div className="grid grid-cols-6 gap-1.5">
          {SIZES.map((s) => {
            const on = read.size.includes(s);
            return (
              <label
                key={s}
                className={`flex min-h-10 cursor-pointer items-center justify-center rounded-lg border text-sm transition-colors ${on ? 'border-jade bg-jade text-ivory' : 'border-line hover:border-ink/50'}`}
              >
                <input type="checkbox" className="sr-only" checked={on} onChange={() => update({ size: toggle(read.size, s) })} />
                {s}
              </label>
            );
          })}
        </div>
      </FilterGroup>

      <FilterGroup title={t('shop.filterPrice')}>
        {PRICE_BANDS.map((b) => (
          <label key={b.id} className="flex min-h-9 cursor-pointer items-center gap-3 text-[15px]">
            <input
              type="radio"
              name="price"
              className="size-4 accent-jade"
              checked={band === b.id}
              onChange={() => update({ minPrice: b.min ?? '', maxPrice: b.max ?? '' })}
            />
            {bandLabel(b)}
          </label>
        ))}
        {band ? (
          <button type="button" className="link mt-1 text-sm text-taupe" onClick={() => update({ minPrice: '', maxPrice: '' })}>
            {t('shop.any')}
          </button>
        ) : null}
      </FilterGroup>

      {meta?.colours?.length ? (
        <FilterGroup title={t('shop.filterColour')}>
          <div className="flex flex-wrap gap-2">
            {meta.colours.map((c) => {
              const on = read.color.toLowerCase() === c.name.toLowerCase();
              return (
                <button
                  key={c.name}
                  type="button"
                  title={c.name}
                  aria-pressed={on}
                  onClick={() => update({ color: on ? '' : c.name })}
                  className={`flex min-h-9 items-center gap-2 rounded-full border py-1 pl-1.5 pr-3 text-sm transition-colors ${on ? 'border-ink bg-sand' : 'border-line hover:border-ink/50'}`}
                >
                  <span className="size-5 rounded-full border border-ink/10" style={{ background: c.hex }} aria-hidden />
                  {c.name}
                </button>
              );
            })}
          </div>
        </FilterGroup>
      ) : null}
    </div>
  );
}

export default function Shop() {
  const { t } = useTranslation();
  const { read, update, clear } = useShopParams();
  const [drawer, setDrawer] = useState(false);
  const meta = useApi('/dresses/meta');

  const query = {
    q: read.q || undefined,
    style: read.style || undefined,
    occasion: read.occasion.join(',') || undefined,
    type: read.type.join(',') || undefined,
    size: read.size.join(',') || undefined,
    color: read.color || undefined,
    minPrice: read.minPrice || undefined,
    maxPrice: read.maxPrice || undefined,
    featured: read.featured || undefined,
    sort: read.sort,
    page: read.page,
    limit: 24,
  };
  const list = useApi('/dresses', query);
  const data = list.data;

  const title = (() => {
    if (read.q) return t('shop.titleSearch', { q: read.q });
    const occ = read.occasion.join(',');
    if (occ === 'wedding,festive' || occ === 'festive,wedding') return t('shop.titleWedding');
    if (read.occasion.length === 1 && ['party', 'office', 'casual'].includes(occ)) return t(`shop.title${occ[0].toUpperCase()}${occ.slice(1)}`);
    if (read.style === 'ethnic') return t('shop.titleEthnic');
    if (read.style === 'western') return t('shop.titleWestern');
    if (read.featured === 'true') return t('home.featuredTitle');
    return t('shop.title');
  })();
  useTitle(title);

  const activeChips = [
    ...(read.style ? [{ key: 'style', label: t(`catalog.style.${read.style}`), clear: { style: '' } }] : []),
    ...read.occasion.map((o) => ({ key: `o-${o}`, label: t(`catalog.occasion.${o}`), clear: { occasion: read.occasion.filter((x) => x !== o) } })),
    ...read.type.map((ty) => ({ key: `t-${ty}`, label: t(`catalog.type.${ty}`), clear: { type: read.type.filter((x) => x !== ty) } })),
    ...read.size.map((s) => ({ key: `s-${s}`, label: s, clear: { size: read.size.filter((x) => x !== s) } })),
    ...(read.color ? [{ key: 'color', label: read.color, clear: { color: '' } }] : []),
    ...(read.minPrice || read.maxPrice
      ? [{ key: 'price', label: `${formatINR(read.minPrice || 0)}${read.maxPrice ? `–${formatINR(Number(read.maxPrice) + 1)}` : '+'}`, clear: { minPrice: '', maxPrice: '' } }]
      : []),
    ...(read.featured ? [{ key: 'featured', label: t('home.featuredTitle'), clear: { featured: '' } }] : []),
  ];
  const filterCount = FILTER_KEYS.reduce((n, k) => n + (Array.isArray(read[k]) ? read[k].length : read[k] ? 1 : 0), 0);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-8 pt-8 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
          <p className="mt-1 text-taupe" aria-live="polite">
            {data ? t('shop.count', { count: data.total }) : '\u00a0'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-outline lg:hidden" onClick={() => setDrawer(true)}>
            <SlidersHorizontal className="size-4" aria-hidden />
            {t('shop.filters')}
            {filterCount ? <span className="grid size-5 place-items-center rounded-full bg-jade text-xs text-ivory">{filterCount}</span> : null}
          </button>
          <label htmlFor="sort" className="sr-only">
            {t('shop.sortBy')}
          </label>
          <select id="sort" value={read.sort} onChange={(e) => update({ sort: e.target.value === 'featured' ? '' : e.target.value })} className="field h-11 w-auto min-w-48 py-0">
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t('shop.sortBy')}: {t(`shop.sort.${s}`)}
              </option>
            ))}
          </select>
        </div>
      </header>

      {activeChips.length ? (
        <div className="flex flex-wrap items-center gap-2 pt-4">
          {activeChips.map((c) => (
            <button key={c.key} type="button" onClick={() => update(c.clear)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-sand px-3 text-sm hover:bg-line">
              {c.label}
              <X className="size-3.5" aria-label={t('common.remove')} />
            </button>
          ))}
          <button type="button" onClick={clear} className="link ml-1 text-sm text-taupe">
            {t('shop.clearAll')}
          </button>
        </div>
      ) : null}

      <div className="mt-8 grid gap-10 lg:grid-cols-[250px_1fr]">
        <aside className="hidden lg:block" aria-label={t('shop.filters')}>
          <div className="sticky top-36 max-h-[calc(100dvh-10rem)] overflow-y-auto pb-6 pr-2">
            <Filters read={read} update={update} meta={meta.data} />
          </div>
        </aside>

        <section aria-busy={list.loading}>
          {list.error ? (
            <ErrorState message={list.error} onRetry={list.reload} />
          ) : !data ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3">
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} className="aspect-[3/4] animate-pulse rounded-t-[999px] bg-sand" />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState
              title={t('shop.emptyTitle')}
              body={t('shop.emptyBody')}
              action={
                <button type="button" className="btn btn-outline" onClick={clear}>
                  {t('shop.clearAll')}
                </button>
              }
            />
          ) : (
            <>
              <div className={`grid grid-cols-2 gap-x-4 gap-y-10 transition-opacity md:grid-cols-3 ${list.loading ? 'opacity-60' : ''}`}>
                {data.items.map((d, i) => (
                  <ProductCard key={d._id} dress={d} priority={i < 3} />
                ))}
              </div>
              {data.pages > 1 ? (
                <nav className="mt-14 flex items-center justify-center gap-4" aria-label="Pagination">
                  <button type="button" className="btn btn-outline" disabled={read.page <= 1} onClick={() => update({ page: read.page - 1 }, { keepPage: true })}>
                    {t('common.previous')}
                  </button>
                  <span className="text-sm text-taupe">{t('common.page', { page: read.page, pages: data.pages })}</span>
                  <button type="button" className="btn btn-outline" disabled={read.page >= data.pages} onClick={() => update({ page: read.page + 1 }, { keepPage: true })}>
                    {t('common.next')}
                  </button>
                </nav>
              ) : null}
            </>
          )}
        </section>
      </div>

      <Modal open={drawer} onClose={() => setDrawer(false)} title={t('shop.filters')}>
        <Filters read={read} update={update} meta={meta.data} />
        <div className="sticky bottom-0 -mx-5 mt-2 flex gap-3 border-t border-line bg-ivory px-5 pb-1 pt-4 sm:-mx-6 sm:px-6">
          <button type="button" className="btn btn-ghost flex-1" onClick={clear}>
            {t('shop.clearAll')}
          </button>
          <button type="button" className="btn btn-primary flex-[2]" onClick={() => setDrawer(false)}>
            {t('shop.showResults', { count: data?.total ?? 0 })}
          </button>
        </div>
      </Modal>
    </div>
  );
}
