import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { Camera, ImageUp, Ruler, Truck } from 'lucide-react';
import ProductCard, { WishlistButton } from '../components/ProductCard';
import SizeFinder, { SIZES } from '../components/SizeFinder';
import { EmptyState, ErrorState, Price, Rating, Skeleton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { assetUrl, errorMessage, get } from '../lib/api';
import { formatDate } from '../lib/format';
import { useApi, useTitle } from '../lib/useApi';

function Gallery({ images, name }) {
  const { t } = useTranslation();
  const [active, setActive] = useState(0);
  const list = images?.length ? images : [{ url: '', alt: name }];
  const current = list[Math.min(active, list.length - 1)];
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row">
      {list.length > 1 ? (
        <div className="flex gap-3 sm:flex-col" role="group" aria-label={name}>
          {list.map((img, i) => (
            <button
              key={img.url}
              type="button"
              onClick={() => setActive(i)}
              aria-pressed={i === active}
              aria-label={t('product.photos', { index: i + 1, total: list.length })}
              className={`h-24 w-[72px] overflow-hidden rounded-lg border-2 ${i === active ? 'border-jade' : 'border-transparent opacity-70 hover:opacity-100'}`}
            >
              <img src={assetUrl(img.url)} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      <div className="arch flex-1 overflow-hidden bg-sand">
        <img src={assetUrl(current.url)} alt={current.alt || name} className="aspect-[4/5] w-full object-cover" fetchPriority="high" />
      </div>
    </div>
  );
}

/** "Delivery by <date>" for a PIN code; the last code checked is remembered on this device. */
function DeliveryCheck() {
  const { t, i18n } = useTranslation();
  const [pincode, setPincode] = useState(() => localStorage.getItem('taana_pincode') ?? '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const check = async (e) => {
    e.preventDefault();
    if (!/^[1-9]\d{5}$/.test(pincode)) {
      setError(t('product.pincodeInvalid'));
      return;
    }
    setChecking(true);
    setError('');
    try {
      setResult(await get(`/delivery/${pincode}`));
      localStorage.setItem('taana_pincode', pincode);
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <form onSubmit={check} noValidate className="mt-3">
      <label htmlFor="pincode" className="text-sm text-taupe">
        {t('product.pincode')}
      </label>
      <div className="mt-1.5 flex max-w-xs gap-2">
        <input
          id="pincode"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          value={pincode}
          onChange={(e) => {
            setPincode(e.target.value.replace(/\D/g, ''));
            setResult(null);
            setError('');
          }}
          aria-invalid={Boolean(error)}
          aria-describedby="pincode-result"
          className="field min-h-11 flex-1"
        />
        <button type="submit" className="btn btn-outline min-h-11" disabled={checking}>
          {t('product.check')}
        </button>
      </div>
      <p id="pincode-result" className="mt-2 min-h-5 text-sm" aria-live="polite">
        {error ? (
          <span className="text-sindoor">{error}</span>
        ) : result ? (
          <span className="text-jade">
            {t('product.deliveryBy', { date: formatDate(result.by, i18n.language, { weekday: 'short', day: 'numeric', month: 'short' }), pincode: result.pincode })}
          </span>
        ) : null}
      </p>
    </form>
  );
}

function ProductSkeleton() {
  const { t } = useTranslation();
  return (
    <div role="status" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <span className="sr-only">{t('common.loading')}</span>
      <Skeleton className="h-4 w-48 rounded" />
      <div className="mt-6 grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <Skeleton className="arch aspect-[4/5]" />
        <div className="lg:pt-4">
          <Skeleton className="h-9 w-3/4 rounded" />
          <Skeleton className="mt-3 h-4 w-1/3 rounded" />
          <Skeleton className="mt-8 h-7 w-1/4 rounded" />
          <div className="mt-10 grid grid-cols-6 gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))}
          </div>
          <Skeleton className="mt-4 h-12 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export default function Product() {
  const { slug } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { add } = useCart();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(`/dresses/${slug}`);
  const dress = data?.dress;
  const [size, setSize] = useState('');
  const [sizeError, setSizeError] = useState('');
  const [finder, setFinder] = useState(false);
  const [adding, setAdding] = useState(false);
  useTitle(dress?.name);

  // Preselect the shopper's usual size when it is in stock.
  useEffect(() => {
    setSize('');
    setSizeError('');
  }, [slug]);
  useEffect(() => {
    const usual = user?.measurements?.suggestedSize;
    if (dress && usual && !size && dress.sizes.find((s) => s.size === usual)?.stock > 0) setSize(usual);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dress?._id, user?.measurements?.suggestedSize]);

  if (loading && !dress) return <ProductSkeleton />;
  if (error) {
    return error.includes('collection') ? (
      <EmptyState
        title={t('product.notFound')}
        action={
          <Link to="/shop" className="btn btn-primary">
            {t('product.backToShop')}
          </Link>
        }
      />
    ) : (
      <ErrorState message={error} onRetry={reload} />
    );
  }
  if (!dress) return null;

  const stockOf = (s) => dress.sizes.find((x) => x.size === s)?.stock ?? 0;
  const selectedStock = size ? stockOf(size) : null;
  const soldOut = SIZES.every((s) => stockOf(s) === 0);

  const onAdd = async () => {
    if (!size) {
      setSizeError(t('product.pickSizeFirst'));
      document.getElementById('size-picker')?.focus();
      return;
    }
    setAdding(true);
    try {
      await add(dress, size, 1);
      toast.success(t('cart.added'), { label: t('product.goToBag'), onClick: () => navigate('/bag') });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  const details = [
    [t('product.fabric'), dress.fabric],
    [t('product.fit'), t(`catalog.fit.${dress.fit}`)],
    [t('product.colour'), dress.color?.name],
    [t('product.occasions'), dress.occasions.map((o) => t(`catalog.occasion.${o}`)).join(', ')],
    [t('product.care'), dress.care],
  ].filter(([, v]) => v);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="text-sm text-taupe">
        <ol className="flex flex-wrap gap-1.5">
          <li>
            <Link to="/" className="hover:text-ink">
              {t('nav.home')}
            </Link>
            <span aria-hidden> /</span>
          </li>
          <li>
            <Link to={`/shop?style=${dress.style}`} className="hover:text-ink">
              {t(`catalog.style.${dress.style}`)}
            </Link>
            <span aria-hidden> /</span>
          </li>
          <li>
            <Link to={`/shop?type=${dress.type}`} className="hover:text-ink">
              {t(`catalog.type.${dress.type}`)}
            </Link>
          </li>
        </ol>
      </nav>

      <div className="mt-6 grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <Gallery images={dress.images} name={dress.name} />

        <div className="lg:pt-4">
          <h1 className="font-display text-3xl leading-tight sm:text-4xl">{dress.name}</h1>
          <div className="mt-3">
            <Rating value={dress.rating?.average} count={dress.rating?.count} />
          </div>
          <div className="mt-5 border-t border-line pt-5">
            <Price price={dress.price} mrp={dress.mrp} size="lg" />
            <p className="mt-1 text-sm text-taupe">{t('common.inclTax')}</p>
          </div>

          <div className="mt-7">
            <div className="flex items-center justify-between">
              <p id="size-label" className="text-[15px] font-medium">
                {t('product.selectSize')}
              </p>
              <button type="button" onClick={() => setFinder(true)} className="inline-flex min-h-10 items-center gap-1.5 text-[15px] text-jade hover:underline">
                <Ruler className="size-4" aria-hidden />
                {t('product.sizeGuide')}
              </button>
            </div>
            <div id="size-picker" tabIndex={-1} role="radiogroup" aria-labelledby="size-label" className="mt-2 grid grid-cols-6 gap-2">
              {SIZES.map((s) => {
                const stock = stockOf(s);
                const out = stock === 0;
                const usual = user?.measurements?.suggestedSize === s;
                return (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={size === s}
                    disabled={out}
                    onClick={() => {
                      setSize(s);
                      setSizeError('');
                    }}
                    title={out ? t('product.outOfStock', { size: s }) : usual ? t('product.yourSize') : undefined}
                    className={`relative min-h-12 rounded-lg border text-[15px] transition-colors ${
                      size === s ? 'border-ink bg-ink text-ivory' : out ? 'cursor-not-allowed border-line text-taupe/50 line-through' : 'border-line hover:border-ink'
                    }`}
                  >
                    {s}
                    {stock > 0 && stock <= 3 ? (
                      <span className={`block text-xs leading-tight ${size === s ? 'text-ivory/80' : 'text-sindoor'}`}>{t('product.sizeLeft', { count: stock })}</span>
                    ) : null}
                    {usual && !out ? <span className="absolute -top-1.5 right-1 size-2.5 rounded-full bg-jade ring-2 ring-paper" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 min-h-5 text-sm" aria-live="polite">
              {sizeError ? (
                <span className="text-sindoor">{sizeError}</span>
              ) : selectedStock !== null && selectedStock <= 3 ? (
                <span className="text-sindoor">{t('product.lowStock', { count: selectedStock, size })}</span>
              ) : user?.measurements?.suggestedSize ? (
                <span className="text-taupe">
                  <span className="mr-1.5 inline-block size-2 rounded-full bg-jade align-middle" aria-hidden />
                  {t('product.yourSize')}: {user.measurements.suggestedSize}
                </span>
              ) : null}
            </p>
          </div>

          <div className="mt-4 flex gap-3">
            <button type="button" className="btn btn-primary flex-1" onClick={onAdd} disabled={adding || soldOut}>
              {soldOut ? t('shop.soldOut') : adding ? t('product.adding') : t('product.addToBag')}
            </button>
            <WishlistButton dressId={dress._id} withLabel className="btn btn-outline min-w-32" />
          </div>

          <div className="mt-6 rounded-xl border border-jade/30 bg-jade-tint/50 p-5">
            <p className="font-display text-xl">{t('product.tryOn')}</p>
            <p className="mt-1 text-[15px] text-taupe">{t('product.tryOnHint')}</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <Link to={`/studio?dress=${dress.slug}&mode=live`} className="btn btn-primary">
                <Camera className="size-[18px]" aria-hidden />
                {t('footer.liveCamera')}
              </Link>
              <Link to={`/studio?dress=${dress.slug}&mode=photo`} className="btn btn-outline">
                <ImageUp className="size-[18px]" aria-hidden />
                {t('footer.photoTryOn')}
              </Link>
            </div>
          </div>

          <section className="mt-8" aria-labelledby="details-title">
            <h2 id="details-title" className="font-display text-xl">
              {t('product.details')}
            </h2>
            {dress.description ? <p className="mt-3 max-w-prose leading-relaxed text-taupe">{dress.description}</p> : null}
            <dl className="mt-4 divide-y divide-line border-y border-line text-[15px]">
              {details.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[8rem_1fr] gap-4 py-3">
                  <dt className="text-taupe">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="mt-6 flex gap-3 text-[15px]">
            <Truck className="mt-0.5 size-5 shrink-0 text-taupe" aria-hidden />
            <div>
              <p className="font-medium">{t('product.delivery')}</p>
              <p className="text-taupe">{t('product.deliveryBody')}</p>
              <DeliveryCheck />
            </div>
          </div>
        </div>
      </div>

      {data.related?.length ? (
        <section className="mt-24" aria-labelledby="related-title">
          <h2 id="related-title" className="border-b border-line pb-4 font-display text-2xl sm:text-3xl">
            {t('product.related')}
          </h2>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4">
            {data.related.slice(0, 4).map((d) => (
              <ProductCard key={d._id} dress={d} />
            ))}
          </div>
        </section>
      ) : null}

      {finder ? <SizeFinder open={finder} onClose={() => setFinder(false)} dress={dress} onChoose={setSize} /> : null}
    </div>
  );
}
