import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Camera, Plus, Search, X } from 'lucide-react';
import { SIZES } from '../components/SizeFinder';
import { Modal, PageHeader, Price, Rating, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { assetUrl } from '../lib/api';
import { formatINR } from '../lib/format';
import { useApi, useTitle } from '../lib/useApi';

function PickerGrid({ items, onPick, imageOf }) {
  const { t } = useTranslation();
  if (!items) return <Spinner />;
  if (items.length === 0) return <p className="py-10 text-center text-taupe">{t('lookbook.nothingHere')}</p>;
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
      {items.map((item) => (
        <li key={item._id}>
          <button type="button" onClick={() => onPick(item)} className="group block w-full text-left">
            <img src={assetUrl(imageOf(item))} alt="" className="aspect-[3/4] w-full rounded-t-[999px] rounded-b-md object-cover ring-jade group-hover:ring-2" loading="lazy" />
            <span className="mt-1.5 line-clamp-2 text-sm leading-snug">{item.name ?? item.dress?.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Picker({ open, onClose, onPick }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [tab, setTab] = useState('shop');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const shop = useApi(open && tab === 'shop' ? '/dresses' : null, { q: query || undefined, limit: 16, sort: 'popular' });
  const wishlist = useApi(open && tab === 'wishlist' && user ? '/account/wishlist' : null);
  const canCompareLooks = user && user.credits?.plan !== 'free';
  const looks = useApi(open && tab === 'looks' && canCompareLooks ? '/tryon/looks' : null, { saved: 'true', limit: 24 });

  const tabs = [['shop', t('lookbook.fromShop')], ...(user ? [['wishlist', t('lookbook.fromWishlist')], ['looks', t('lookbook.fromLooks')]] : [])];

  return (
    <Modal open={open} onClose={onClose} title={t('lookbook.choose')} wide>
      <div role="tablist" aria-label={t('lookbook.from')} className="mb-5 flex gap-1 rounded-full bg-sand p-1">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`min-h-9 flex-1 rounded-full text-sm transition-colors ${tab === key ? 'bg-ivory font-medium shadow-sm' : 'text-taupe hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'shop' ? (
        <>
          <form
            role="search"
            className="relative mb-4"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(q.trim());
            }}
          >
            <label htmlFor="lb-search" className="sr-only">
              {t('lookbook.searchShop')}
            </label>
            <input id="lb-search" type="search" className="field pl-10" placeholder={t('lookbook.searchShop')} value={q} onChange={(e) => setQ(e.target.value)} />
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-taupe" aria-hidden />
          </form>
          <PickerGrid items={shop.data?.items} imageOf={(d) => d.images?.[0]?.url} onPick={(d) => onPick({ slug: d.slug })} />
        </>
      ) : tab === 'wishlist' ? (
        <PickerGrid items={wishlist.data} imageOf={(d) => d.images?.[0]?.url} onPick={(d) => onPick({ slug: d.slug })} />
      ) : canCompareLooks ? (
        <PickerGrid
          items={looks.data?.items?.filter((l) => l.dress)}
          imageOf={(l) => l.resultImageUrl}
          onPick={(l) => onPick({ slug: l.dress.slug, lookImage: l.resultImageUrl })}
        />
      ) : (
        <div className="py-10 text-center">
          <p className="text-taupe">{t('lookbook.looksLocked')}</p>
          <Link to="/pricing" className="btn btn-primary mt-5">
            {t('lookbook.seePlans')}
          </Link>
        </div>
      )}
    </Modal>
  );
}

function Slot({ label, slug, lookImage, onChoose, onClear }) {
  const { t } = useTranslation();
  const { data, loading } = useApi(slug ? `/dresses/${slug}` : null);
  const dress = data?.dress;

  if (!slug) {
    return (
      <button
        type="button"
        onClick={onChoose}
        className="arch flex aspect-[3/4] w-full flex-col items-center justify-center gap-3 border-2 border-dashed border-line bg-ivory/60 text-taupe transition-colors hover:border-jade hover:text-jade"
      >
        <Plus className="size-7" aria-hidden />
        <span className="text-[15px]">{label}</span>
        <span className="text-sm">{t('lookbook.choose')}</span>
      </button>
    );
  }
  if (loading || !dress) return <div className="arch aspect-[3/4] w-full animate-pulse bg-sand" />;

  return (
    <div>
      <div className="relative">
        <div className="arch overflow-hidden bg-sand">
          <img src={assetUrl(lookImage || dress.images?.[0]?.url)} alt={dress.name} className="aspect-[3/4] w-full object-cover" />
        </div>
        {lookImage ? <span className="absolute bottom-3 left-3 rounded-full bg-ivory/95 px-3 py-1 text-xs">{t('lookbook.yourLook')}</span> : null}
        <button type="button" onClick={onClear} className="absolute right-2 top-[40%] grid size-10 place-items-center rounded-full bg-ivory/95 shadow-sm hover:bg-ivory" aria-label={t('lookbook.clear')}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <p className="mt-3 text-sm text-taupe">{t(`catalog.type.${dress.type}`)}</p>
      <h2 className="font-display text-xl leading-snug">{dress.name}</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={`/product/${dress.slug}`} className="btn btn-outline min-h-10 px-4 text-sm">
          {t('lookbook.view')}
        </Link>
        <Link to={`/studio?dress=${dress.slug}`} className="btn btn-ghost min-h-10 px-3 text-sm">
          <Camera className="size-4" aria-hidden />
          {t('lookbook.tryOn')}
        </Link>
        <button type="button" onClick={onChoose} className="btn btn-ghost min-h-10 px-3 text-sm">
          {t('lookbook.change')}
        </button>
      </div>
    </div>
  );
}

function CompareTable({ a, b }) {
  const { t } = useTranslation();
  const A = useApi(a ? `/dresses/${a}` : null).data?.dress;
  const B = useApi(b ? `/dresses/${b}` : null).data?.dress;
  if (!A || !B) return null;

  const inStock = (d) => SIZES.filter((s) => d.sizes.find((x) => x.size === s)?.stock > 0).join(', ') || '—';
  const diff = A.price - B.price;
  const rows = [
    [t('lookbook.price'), <Price key="a" price={A.price} mrp={A.mrp} />, <Price key="b" price={B.price} mrp={B.mrp} />],
    [t('lookbook.fabric'), A.fabric || '—', B.fabric || '—'],
    [t('lookbook.fit'), t(`catalog.fit.${A.fit}`), t(`catalog.fit.${B.fit}`)],
    [t('lookbook.occasions'), A.occasions.map((o) => t(`catalog.occasion.${o}`)).join(', '), B.occasions.map((o) => t(`catalog.occasion.${o}`)).join(', ')],
    [t('lookbook.sizes'), inStock(A), inStock(B)],
    [t('lookbook.rating'), <Rating key="a" value={A.rating?.average} count={A.rating?.count} />, <Rating key="b" value={B.rating?.average} count={B.rating?.count} />],
  ];

  return (
    <div className="relative mt-12 overflow-x-auto">
      <table className="w-full min-w-[560px] border-t border-line text-left text-[15px]">
        <tbody>
          {rows.map(([label, va, vb]) => (
            <tr key={label} className="border-b border-line align-top">
              <th scope="row" className="w-40 py-4 pr-4 font-medium text-taupe">
                {label}
              </th>
              <td className="py-4 pr-4">{va}</td>
              <td className="py-4">{vb}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {diff !== 0 ? (
        <p className="mt-4 text-sm text-taupe">
          {diff > 0 ? B.name : A.name}: {t('lookbook.cheaper', { amount: formatINR(Math.abs(diff)) })}
        </p>
      ) : null}
    </div>
  );
}

export default function Lookbook() {
  const { t } = useTranslation();
  useTitle(t('lookbook.title'));
  const [params, setParams] = useSearchParams();
  const [looks, setLooks] = useState({ a: '', b: '' });
  const [picking, setPicking] = useState(null);
  const slots = { a: params.get('a') ?? '', b: params.get('b') ?? '' };

  const setSlot = (key, value) => {
    const next = new URLSearchParams(params);
    if (value?.slug) next.set(key, value.slug);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
    setLooks((l) => ({ ...l, [key]: value?.lookImage ?? '' }));
  };

  return (
    <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 lg:px-8">
      <PageHeader title={t('lookbook.title')} intro={t('lookbook.intro')} />
      <div className="mt-10 grid grid-cols-2 gap-4 sm:gap-10">
        {['a', 'b'].map((key) => (
          <Slot
            key={key}
            label={key === 'a' ? t('lookbook.slotA') : t('lookbook.slotB')}
            slug={slots[key]}
            lookImage={looks[key]}
            onChoose={() => setPicking(key)}
            onClear={() => setSlot(key, null)}
          />
        ))}
      </div>
      {slots.a && slots.b ? <CompareTable a={slots.a} b={slots.b} /> : null}
      <Picker
        open={Boolean(picking)}
        onClose={() => setPicking(null)}
        onPick={(value) => {
          setSlot(picking, value);
          setPicking(null);
        }}
      />
    </div>
  );
}
