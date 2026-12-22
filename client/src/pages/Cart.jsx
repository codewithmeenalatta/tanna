import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { SIZES } from '../components/SizeFinder';
import { EmptyState, PageHeader, RowsSkeleton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { assetUrl, errorMessage } from '../lib/api';
import { formatINR } from '../lib/format';
import { useTitle } from '../lib/useApi';

export function OrderSummary({ cart, children }) {
  const { t } = useTranslation();
  const remaining = cart.freeShippingFrom - cart.subtotal;
  return (
    <div className="rounded-2xl border border-line bg-ivory p-6">
      <h2 className="font-display text-xl">{t('cart.summary')}</h2>
      <dl className="mt-4 space-y-2.5 text-[15px]">
        <div className="flex justify-between">
          <dt className="text-taupe">{t('cart.subtotal')}</dt>
          <dd>{formatINR(cart.subtotal)}</dd>
        </div>
        {cart.savings > 0 ? (
          <div className="flex justify-between text-jade">
            <dt>{t('cart.savings')}</dt>
            <dd>−{formatINR(cart.savings)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between">
          <dt className="text-taupe">{t('cart.shipping')}</dt>
          <dd>{cart.shipping === 0 ? t('common.free') : formatINR(cart.shipping)}</dd>
        </div>
        <div className="flex justify-between border-t border-line pt-3 text-lg font-medium">
          <dt>{t('cart.total')}</dt>
          <dd>{formatINR(cart.total)}</dd>
        </div>
      </dl>
      {remaining > 0 && cart.subtotal > 0 ? <p className="mt-3 text-sm text-taupe">{t('cart.freeShippingHint', { amount: formatINR(remaining) })}</p> : null}
      {children}
    </div>
  );
}

function CartLine({ line }) {
  const { t } = useTranslation();
  const { update, remove } = useCart();
  const { user, wishlist, toggleWishlist } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const d = line.dress;

  const run = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      if (success) toast.success(success);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const stockFor = (size) => d.sizes?.find((s) => s.size === size)?.stock;
  const maxQty = Math.min(10, line.stock ?? 10);

  return (
    <li className={`grid grid-cols-[88px_1fr] gap-4 py-6 sm:grid-cols-[112px_1fr] ${busy ? 'opacity-60' : ''}`}>
      <Link to={`/product/${d.slug}`} className="overflow-hidden rounded-t-[999px] rounded-b-md bg-sand">
        <img src={assetUrl(d.image ?? d.images?.[0]?.url)} alt="" className="aspect-[3/4] w-full object-cover" />
      </Link>
      <div className="flex min-w-0 flex-col">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-taupe">{t(`catalog.type.${d.type}`)}</p>
            <h3 className="truncate text-[17px]">
              <Link to={`/product/${d.slug}`} className="hover:underline">
                {d.name}
              </Link>
            </h3>
          </div>
          <p className="shrink-0 font-medium">{formatINR(line.lineTotal)}</p>
        </div>

        {!line.available ? <p className="mt-1 text-sm text-sindoor">{t('cart.unavailable')}</p> : null}
        {line.available && line.stock < line.qty ? <p className="mt-1 text-sm text-sindoor">{t('cart.notEnough', { count: line.stock })}</p> : null}

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor={`size-${line._id}`}>
            {t('cart.size')}
          </label>
          <select
            id={`size-${line._id}`}
            value={line.size}
            disabled={busy}
            onChange={(e) => run(() => update(line._id, { size: e.target.value }))}
            className="field h-10 w-auto py-0 pr-8"
          >
            {SIZES.map((s) => (
              <option key={s} value={s} disabled={stockFor(s) === 0}>
                {t('cart.size')}: {s}
              </option>
            ))}
          </select>
          <div className="flex h-10 items-center rounded-lg border border-line" role="group" aria-label={t('cart.qty')}>
            <button
              type="button"
              className="grid h-full w-10 place-items-center disabled:opacity-40"
              disabled={busy || line.qty <= 1}
              onClick={() => run(() => update(line._id, { qty: line.qty - 1 }))}
              aria-label={t('cart.decrease')}
            >
              <Minus className="size-4" aria-hidden />
            </button>
            <span className="w-8 text-center tabular-nums" aria-live="polite">
              {line.qty}
            </span>
            <button
              type="button"
              className="grid h-full w-10 place-items-center disabled:opacity-40"
              disabled={busy || line.qty >= maxQty}
              onClick={() => run(() => update(line._id, { qty: line.qty + 1 }))}
              aria-label={t('cart.increase')}
            >
              <Plus className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="mt-auto flex flex-wrap gap-x-5 gap-y-1 pt-3 text-sm">
          {user && !wishlist.has(d._id) ? (
            <button
              type="button"
              className="min-h-9 text-taupe underline-offset-4 hover:text-ink hover:underline"
              onClick={() =>
                run(async () => {
                  await toggleWishlist(d._id);
                  await remove(line._id);
                }, t('toast.wishlistAdded'))
              }
            >
              {t('cart.moveToWishlist')}
            </button>
          ) : null}
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 text-taupe underline-offset-4 hover:text-sindoor hover:underline"
            onClick={() => run(() => remove(line._id), t('cart.removed'))}
          >
            <Trash2 className="size-4" aria-hidden />
            {t('common.remove')}
          </button>
        </div>
      </div>
    </li>
  );
}

export default function Cart() {
  const { t } = useTranslation();
  const { cart, ready } = useCart();
  const { user } = useAuth();
  useTitle(t('cart.title'));
  const blocked = cart.items.some((l) => !l.available || l.stock < l.qty);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
      <PageHeader title={t('cart.title')} intro={cart.count ? t('cart.count', { count: cart.count }) : undefined} />
      {!ready ? (
        <RowsSkeleton count={2} />
      ) : cart.items.length === 0 ? (
        <EmptyState
          title={t('cart.emptyTitle')}
          body={t('cart.emptyBody')}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/shop" className="btn btn-primary">
                {t('cart.shop')}
              </Link>
              <Link to="/studio" className="btn btn-outline">
                {t('nav.studio')}
              </Link>
            </div>
          }
        />
      ) : (
        <div className="mt-2 grid gap-10 lg:grid-cols-[1fr_380px]">
          <ul className="divide-y divide-line">
            {cart.items.map((line) => (
              <CartLine key={line._id} line={line} />
            ))}
          </ul>
          <div className="lg:sticky lg:top-36 lg:self-start lg:pt-6">
            <OrderSummary cart={cart}>
              {user ? (
                <Link to="/checkout" className={`btn btn-primary mt-6 w-full ${blocked ? 'pointer-events-none opacity-50' : ''}`} aria-disabled={blocked}>
                  {t('cart.checkout')}
                </Link>
              ) : (
                <>
                  <Link to="/login?next=/checkout" className="btn btn-primary mt-6 w-full">
                    {t('cart.signInToCheckout')}
                  </Link>
                  <p className="mt-3 text-sm text-taupe">{t('cart.guestNote')}</p>
                </>
              )}
            </OrderSummary>
          </div>
        </div>
      )}
    </div>
  );
}
