import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Camera, Check, Ruler } from 'lucide-react';
import ProductCard from '../components/ProductCard';
import { Price } from '../components/ui';
import { assetUrl } from '../lib/api';
import { useApi, useTitle } from '../lib/useApi';

/* Curated photos for the occasion edits (all from the seeded catalogue). */
const OCCASIONS = [
  { key: 'wedding', to: '/shop?occasion=wedding,festive', slug: 'marigold-kanjeevaram-saree', countFrom: ['wedding', 'festive'] },
  { key: 'party', to: '/shop?occasion=party', slug: 'sunset-tulle-gown', countFrom: ['party'] },
  { key: 'office', to: '/shop?occasion=office', slug: 'noir-tailored-blazer', countFrom: ['office'] },
  { key: 'casual', to: '/shop?occasion=casual', slug: 'ivory-tiered-maxi-dress', countFrom: ['casual'] },
  { key: 'ethnic', to: '/shop?style=ethnic', slug: 'ivory-chikankari-kurta-set', style: 'ethnic' },
  { key: 'western', to: '/shop?style=western', slug: 'burgundy-satin-wrap-maxi', style: 'western' },
];

function Mirror({ items }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const dress = items[index];

  // Rotate slowly until the visitor picks one themselves.
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || items.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const id = setInterval(() => setIndex((i) => (i + 1) % items.length), 4500);
    return () => clearInterval(id);
  }, [paused, items.length]);

  if (!dress) return <div className="arch aspect-[4/5] w-full animate-pulse bg-sand" />;

  return (
    <figure className="relative">
      <div className="arch relative overflow-hidden border-[10px] border-ivory bg-sand shadow-[0_30px_60px_-30px_rgba(34,30,27,0.45)] outline outline-1 outline-line">
        {items.map((d, i) => (
          <img
            key={d._id}
            src={assetUrl(d.images?.[0]?.url)}
            alt={i === index ? d.images?.[0]?.alt || d.name : ''}
            aria-hidden={i !== index}
            fetchPriority={i === 0 ? 'high' : 'low'}
            className={`aspect-[4/5] w-full object-cover transition-opacity duration-700 ${i === index ? 'relative opacity-100' : 'absolute inset-0 opacity-0'}`}
          />
        ))}
      </div>
      <figcaption className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div aria-live="polite">
          <p className="text-sm text-taupe">{t(`catalog.type.${dress.type}`)}</p>
          <p className="font-display text-xl">{dress.name}</p>
          <Price price={dress.price} mrp={dress.mrp} className="mt-1" />
        </div>
        <Link to={`/studio?dress=${dress.slug}`} className="btn btn-outline">
          <Camera className="size-[18px]" aria-hidden />
          {t('home.mirrorTry')}
        </Link>
      </figcaption>
      <div className="mt-5 flex gap-2.5" role="group" aria-label={t('home.featuredTitle')}>
        {items.map((d, i) => (
          <button
            key={d._id}
            type="button"
            onClick={() => {
              setIndex(i);
              setPaused(true);
            }}
            aria-pressed={i === index}
            aria-label={d.name}
            className={`arch h-16 w-12 overflow-hidden border-2 transition ${i === index ? 'border-jade' : 'border-transparent opacity-70 hover:opacity-100'}`}
          >
            <img src={assetUrl(d.images?.[0]?.url)} alt="" className="size-full object-cover" loading="lazy" />
          </button>
        ))}
      </div>
    </figure>
  );
}

export default function Home() {
  const { t } = useTranslation();
  useTitle(t('brand.tagline'));
  const featured = useApi('/dresses', { featured: 'true', limit: 12 });
  const meta = useApi('/dresses/meta');
  const items = featured.data?.items ?? [];

  const countFor = (o) => {
    if (!meta.data) return null;
    if (o.style) return meta.data.styles[o.style] ?? 0;
    return Math.max(...o.countFrom.map((k) => meta.data.occasions[k] ?? 0));
  };

  return (
    <>
      {/* Hero: the arch "trial-room mirror" is the page's one bold element. */}
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-10 sm:px-6 md:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20 lg:px-8">
        <div className="max-w-xl">
          <h1 className="font-display text-[44px] leading-[1.02] tracking-tight text-ink sm:text-6xl lg:text-[76px]">{t('home.heroTitle')}</h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-taupe">{t('home.heroBody')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/studio" className="btn btn-primary px-6">
              <Camera className="size-[18px]" aria-hidden />
              {t('home.heroPrimary')}
            </Link>
            <Link to="/shop" className="btn btn-outline px-6">
              {t('home.heroSecondary')}
            </Link>
          </div>
          <ul className="mt-10 grid gap-x-6 gap-y-3 border-t border-line pt-6 text-[15px] text-ink sm:grid-cols-2">
            {['factLive', 'factPhoto', 'factSize', 'factCod'].map((k) => (
              <li key={k} className="flex items-start gap-2.5">
                <Check className="mt-1 size-4 shrink-0 text-jade" aria-hidden />
                {t(`home.${k}`)}
              </li>
            ))}
          </ul>
        </div>
        <div className="mx-auto w-full max-w-[440px] lg:mr-0">
          <Mirror items={items.slice(0, 5)} />
        </div>
      </section>

      {/* Occasions */}
      <section className="border-y border-line bg-ivory/60 py-16 md:py-20" aria-labelledby="occasions-title">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="occasions-title" className="font-display text-3xl sm:text-4xl">
                {t('home.occasionTitle')}
              </h2>
              <p className="mt-2 text-taupe">{t('home.occasionBody')}</p>
            </div>
            <Link to="/shop" className="link text-[15px]">
              {t('nav.shopAll')}
            </Link>
          </div>
          <ul className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
            {OCCASIONS.map((o) => {
              const count = countFor(o);
              return (
                <li key={o.key}>
                  <Link to={o.to} className="group block">
                    <div className="arch overflow-hidden bg-sand">
                      <img
                        src={assetUrl(`/uploads/catalog/${o.slug}.webp`)}
                        alt=""
                        loading="lazy"
                        className="aspect-[3/4] w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                      />
                    </div>
                    <p className="mt-3 text-center font-display text-lg group-hover:text-jade">{t(`nav.${o.key}`)}</p>
                    {count !== null ? <p className="text-center text-sm text-taupe">{t('home.pieces', { count })}</p> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* How it works: a real sequence, so numbered. */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-24 lg:px-8" aria-labelledby="steps-title">
        <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="steps-title" className="font-display text-3xl sm:text-4xl">
              {t('home.stepsTitle')}
            </h2>
            <Link to="/studio" className="btn btn-primary mt-6">
              {t('home.stepsCta')}
            </Link>
          </div>
          <ol className="divide-y divide-line border-y border-line">
            {[1, 2, 3].map((n) => (
              <li key={n} className="grid grid-cols-[3rem_1fr] gap-4 py-6">
                <span className="font-display text-3xl text-jade" aria-hidden>
                  {n}
                </span>
                <div>
                  <h3 className="text-lg font-medium">{t(`home.step${n}Title`)}</h3>
                  <p className="mt-1 max-w-prose text-taupe">{t(`home.step${n}Body`)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Featured edit */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8" aria-labelledby="edit-title">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
          <div>
            <h2 id="edit-title" className="font-display text-3xl sm:text-4xl">
              {t('home.featuredTitle')}
            </h2>
            <p className="mt-2 text-taupe">{t('home.featuredBody')}</p>
          </div>
          <Link to="/shop?featured=true" className="link text-[15px]">
            {t('common.viewAll')}
          </Link>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
          {featured.loading && !items.length
            ? Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-t-[999px] bg-sand" />)
            : items.slice(0, 8).map((d) => <ProductCard key={d._id} dress={d} />)}
        </div>
      </section>

      {/* Wedding banner */}
      <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid overflow-hidden rounded-2xl bg-ink text-ivory md:grid-cols-2">
          <img src={assetUrl('/uploads/catalog/mehrunnisa-bridal-lehenga.webp')} alt="" loading="lazy" className="h-72 w-full object-cover object-[50%_20%] md:h-[520px]" />
          <div className="flex flex-col justify-center p-8 sm:p-12 lg:p-16">
            <h2 className="font-display text-3xl leading-tight sm:text-4xl">{t('home.weddingTitle')}</h2>
            <p className="mt-4 max-w-md leading-relaxed text-ivory/75">{t('home.weddingBody')}</p>
            <Link to="/shop?occasion=wedding,festive" className="btn mt-8 self-start bg-ivory text-ink hover:bg-sand">
              {t('home.weddingCta')}
            </Link>
          </div>
        </div>
      </section>

      {/* Plans and fit promise */}
      <section className="mx-auto mt-24 grid max-w-7xl gap-6 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
        <div className="rounded-2xl border border-line bg-ivory p-8 sm:p-10">
          <Camera className="size-6 text-jade" aria-hidden />
          <h2 className="mt-4 font-display text-2xl sm:text-3xl">{t('home.plansTitle')}</h2>
          <p className="mt-3 max-w-md text-taupe">{t('home.plansBody')}</p>
          <Link to="/pricing" className="btn btn-outline mt-6">
            {t('home.plansCta')}
          </Link>
        </div>
        <div className="rounded-2xl border border-line bg-sindoor-tint/60 p-8 sm:p-10">
          <Ruler className="size-6 text-sindoor" aria-hidden />
          <h2 className="mt-4 font-display text-2xl sm:text-3xl">{t('home.promiseTitle')}</h2>
          <p className="mt-3 max-w-md text-taupe">{t('home.promiseBody')}</p>
          <Link to="/shop" className="btn btn-outline mt-6">
            {t('home.heroSecondary')}
          </Link>
        </div>
      </section>
    </>
  );
}
