import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Banknote, CreditCard, Smartphone } from 'lucide-react';
import AddressForm, { AddressText } from '../components/AddressForm';
import { EmptyState, PageHeader, RowsSkeleton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { assetUrl, errorMessage, fieldErrors, post } from '../lib/api';
import { formatINR } from '../lib/format';
import { payOnline } from '../lib/razorpay';
import { useTitle } from '../lib/useApi';
import { OrderSummary } from './Cart';

const METHODS = [
  { id: 'cod', icon: Banknote },
  { id: 'upi', icon: Smartphone },
  { id: 'card', icon: CreditCard },
];

export default function Checkout() {
  const { t } = useTranslation();
  const { user, refresh } = useAuth();
  const { cart, ready, refresh: refreshCart } = useCart();
  const toast = useToast();
  const navigate = useNavigate();
  useTitle(t('checkout.title'));

  const addresses = user?.addresses ?? [];
  const [addressId, setAddressId] = useState(() => (addresses.find((a) => a.isDefault) ?? addresses[0])?._id ?? 'new');
  const [newAddress, setNewAddress] = useState(null);
  const [method, setMethod] = useState('cod');
  const [busy, setBusy] = useState(false);
  // One key per checkout attempt: a retried request gets the same order back instead of a second one.
  // randomUUID exists only on HTTPS and localhost; without it the server's bag lock still stops doubles.
  const [idempotencyKey] = useState(() => globalThis.crypto?.randomUUID?.());
  const [errors, setErrors] = useState({});

  // The cart may have changed in another tab; make sure totals are current.
  useEffect(() => {
    refreshCart().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!ready) {
    return (
      <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        <RowsSkeleton count={2} />
      </div>
    );
  }
  if (cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        <EmptyState
          as="h1"
          title={t('cart.emptyTitle')}
          body={t('checkout.emptyBag')}
          action={
            <Link to="/shop" className="btn btn-primary">
              {t('cart.shop')}
            </Link>
          }
        />
      </div>
    );
  }

  const placeOrder = async (typed) => {
    const address = typed ?? newAddress;
    if (addressId === 'new' && !address) {
      toast.error(t('checkout.chooseAddress'));
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const body = addressId === 'new' ? { address, paymentMethod: method, idempotencyKey } : { addressId, paymentMethod: method, idempotencyKey };
      const { data: order } = await post('/orders', body);
      if (order.checkout) {
        // The order is placed and its stock held; it is confirmed only once the server verifies the payment.
        const paid = await payOnline(order.checkout, { description: t('pay.orderDescription', { number: order.number }), user, method }).catch((err) => {
          toast.error(errorMessage(err));
          return null;
        });
        if (paid) toast.success(t('pay.orderPaid'));
      }
      await Promise.all([refreshCart(), refresh()]);
      navigate(`/account/orders/${order.number}?placed=1`, { replace: true });
    } catch (err) {
      const fe = fieldErrors(err);
      // Address field errors come back as address.fullName etc.
      setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k.replace(/^address\./, ''), v])));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
      <PageHeader title={t('checkout.title')} />
      <p className="mt-4 rounded-lg bg-sindoor-tint/70 px-4 py-3 text-sm text-ink">{t('checkout.testBanner')}</p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px]">
        <div className="space-y-10">
          <section aria-labelledby="addr-title">
            <h2 id="addr-title" className="font-display text-2xl">
              {t('checkout.address')}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-labelledby="addr-title">
              {addresses.map((a) => (
                <label
                  key={a._id}
                  className={`flex cursor-pointer gap-3 rounded-xl border p-4 text-[15px] transition-colors ${addressId === a._id ? 'border-jade bg-jade-tint/50' : 'border-line hover:border-ink/40'}`}
                >
                  <input type="radio" name="address" className="mt-1 size-4 accent-jade" checked={addressId === a._id} onChange={() => setAddressId(a._id)} />
                  <div>
                    <p className="mb-1 text-sm text-taupe">
                      {a.label === 'Work' ? t('checkout.labelWork') : t('checkout.labelHome')}
                      {a.isDefault ? ` (${t('checkout.default')})` : ''}
                    </p>
                    <AddressText address={a} />
                  </div>
                </label>
              ))}
              <label
                className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-dashed p-4 text-[15px] transition-colors ${addressId === 'new' ? 'border-jade bg-jade-tint/50' : 'border-line hover:border-ink/40'}`}
              >
                <input type="radio" name="address" className="size-4 accent-jade" checked={addressId === 'new'} onChange={() => setAddressId('new')} />
                {t('checkout.addAddress')}
              </label>
            </div>
            {addressId === 'new' ? (
              <div className="mt-6 rounded-xl border border-line bg-ivory p-5">
                <AddressForm
                  idPrefix="checkout"
                  initial={{ fullName: user?.name ?? '', phone: user?.phone ?? '', isDefault: addresses.length === 0 }}
                  errors={errors}
                  busy={busy}
                  submitLabel={busy ? t('checkout.placing') : t('checkout.place', { total: formatINR(cart.total) })}
                  onSubmit={(form) => {
                    setNewAddress(form);
                    placeOrder(form);
                  }}
                />
              </div>
            ) : null}
          </section>

          <section aria-labelledby="pay-title">
            <h2 id="pay-title" className="font-display text-2xl">
              {t('checkout.payment')}
            </h2>
            <div className="mt-4 space-y-3" role="radiogroup" aria-labelledby="pay-title">
              {METHODS.map(({ id, icon: Icon }) => (
                <label
                  key={id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${method === id ? 'border-jade bg-jade-tint/50' : 'border-line hover:border-ink/40'}`}
                >
                  <input type="radio" name="payment" className="mt-1 size-4 accent-jade" checked={method === id} onChange={() => setMethod(id)} />
                  <Icon className="mt-0.5 size-5 text-taupe" aria-hidden />
                  <span>
                    <span className="block text-[15px] font-medium">{t(`checkout.${id}`)}</span>
                    <span className="block text-sm text-taupe">{t(`checkout.${id}Hint`)}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>
        </div>

        <div className="lg:sticky lg:top-36 lg:self-start">
          <OrderSummary cart={cart}>
            <ul className="mt-5 space-y-3 border-t border-line pt-5">
              {cart.items.map((l) => (
                <li key={l._id} className="flex items-center gap-3 text-sm">
                  <img src={assetUrl(l.dress.image ?? l.dress.images?.[0]?.url)} alt="" className="h-14 w-11 rounded object-cover" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{l.dress.name}</span>
                    <span className="text-taupe">
                      {l.size} × {l.qty}
                    </span>
                  </span>
                  <span>{formatINR(l.lineTotal)}</span>
                </li>
              ))}
            </ul>
            {addressId !== 'new' ? (
              <button type="button" className="btn btn-primary mt-6 w-full" disabled={busy} onClick={() => placeOrder()}>
                {busy ? t('checkout.placing') : t('checkout.place', { total: formatINR(cart.total) })}
              </button>
            ) : (
              <p className="mt-6 text-sm text-taupe">{t('checkout.chooseAddress')}</p>
            )}
          </OrderSummary>
        </div>
      </div>
    </div>
  );
}
