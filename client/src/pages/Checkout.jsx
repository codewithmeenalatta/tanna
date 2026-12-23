import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Banknote, CreditCard, Smartphone } from 'lucide-react';
import AddressForm, { AddressText } from '../components/AddressForm';
import { EmptyState, Field, Modal, PageHeader, RowsSkeleton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { assetUrl, errorCode, errorMessage, fieldErrors, post } from '../lib/api';
import { formatINR } from '../lib/format';
import { payOnline } from '../lib/razorpay';
import { useTitle } from '../lib/useApi';
import { OrderSummary } from './Cart';
import { CodeInput } from './VerifyEmail';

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
  // What the page is waiting for: '' | 'code' (the email) | 'order'. The ref also stops a second
  // click that lands before the buttons are drawn disabled.
  const [busy, setBusy] = useState('');
  const running = useRef(false);
  // Why the last try failed, and the address it used, for the "Try again" button.
  const [problem, setProblem] = useState(null);
  // One key per checkout attempt: a retried request gets the same order back instead of a second one.
  // randomUUID exists only on HTTPS and localhost; without it the server's bag lock still stops doubles.
  const [idempotencyKey] = useState(() => globalThis.crypto?.randomUUID?.());
  const [errors, setErrors] = useState({});
  // Cash on delivery waits for the code emailed to the shopper: { address } while that dialog is open.
  // It opens only once the server says the email went out.
  const [cod, setCod] = useState(null);
  const [code, setCode] = useState('');
  const [codError, setCodError] = useState('');
  const [sending, setSending] = useState(false);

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

  // The API gives an email 10 seconds. Allow a minute more in case it has to wake up first, then stop
  // waiting, so no button stays on "Sending".
  const requestCode = () => post('/orders/cod-code', undefined, { timeout: 75_000 });

  /** Runs one checkout step at a time; clicks during it are ignored. */
  const once = async (step, action) => {
    if (running.current) return;
    running.current = true;
    setBusy(step);
    setProblem(null);
    setErrors({});
    setCodError('');
    try {
      await action();
    } finally {
      running.current = false;
      setBusy('');
    }
  };

  const placeOrder = (typed) => {
    const address = typed ?? newAddress;
    if (addressId === 'new' && !address) {
      toast.error(t('checkout.chooseAddress'));
      return undefined;
    }
    return method === 'cod' ? askForCode(address) : submitOrder(address);
  };

  const askForCode = (address) =>
    once('code', async () => {
      try {
        await requestCode();
      } catch (err) {
        // A working code from less than a minute ago is as good as a new one.
        if (errorCode(err) !== 'CODE_ALREADY_SENT') {
          setProblem({ message: errorMessage(err), address });
          return;
        }
      }
      setCode('');
      setCod({ address });
    });

  const resendCode = async () => {
    setSending(true);
    setCodError('');
    try {
      await requestCode();
      setCode('');
      toast.success(t('verify.sent', { email: user?.email }));
    } catch (err) {
      setCodError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const submitOrder = (address, codCode) => once('order', () => createOrder(address, codCode));

  const createOrder = async (address, codCode) => {
    try {
      const where = addressId === 'new' ? { address } : { addressId };
      const body = { ...where, paymentMethod: method, idempotencyKey, ...(codCode ? { codCode } : {}) };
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
      // A wrong or expired code keeps the dialog open; anything else closes it and shows on the page.
      if (codCode && (fe.code || fe.codCode)) {
        setCodError(errorMessage(err));
        return;
      }
      setCod(null);
      // Address field errors come back as address.fullName etc.
      setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k.replace(/^address\./, ''), v])));
      // Sending the same address again would fail the same way, so those are fixed in the form instead.
      setProblem({ message: errorMessage(err), address, fixForm: Object.keys(fe).length > 0 });
    }
  };

  const placeLabel =
    busy === 'code' ? t('checkout.sendingCode') : busy ? t('checkout.placing') : t('checkout.place', { total: formatINR(cart.total) });

  // Shown beside the order button, wherever that is.
  const notice = problem ? (
    <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-x-3 rounded-lg bg-sindoor-tint px-4 py-3 text-sm text-sindoor">
      <p className="flex-1 basis-52">{problem.message}</p>
      {problem.fixForm ? null : (
        <button type="button" className="link min-h-11 font-medium" onClick={() => placeOrder(problem.address)}>
          {t('common.retry')}
        </button>
      )}
    </div>
  ) : null;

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
                  busy={Boolean(busy)}
                  submitLabel={placeLabel}
                  onSubmit={(form) => {
                    setNewAddress(form);
                    placeOrder(form);
                  }}
                />
                {notice}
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
                  <input
                    type="radio"
                    name="payment"
                    className="mt-1 size-4 accent-jade"
                    checked={method === id}
                    disabled={Boolean(busy)}
                    onChange={() => {
                      setMethod(id);
                      setProblem(null);
                    }}
                  />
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
              <>
                {notice}
                <button type="button" className="btn btn-primary mt-6 w-full" disabled={Boolean(busy)} onClick={() => placeOrder()}>
                  {placeLabel}
                </button>
              </>
            ) : (
              <p className="mt-6 text-sm text-taupe">{t('checkout.chooseAddress')}</p>
            )}
          </OrderSummary>
        </div>
      </div>

      <Modal open={Boolean(cod)} onClose={() => setCod(null)} title={t('checkout.codTitle')}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitOrder(cod.address, code);
          }}
          className="space-y-5"
          noValidate
        >
          <p className="text-[15px] text-taupe">{t('checkout.codBody', { email: user?.email })}</p>
          {codError ? (
            <p role="alert" className="rounded-lg bg-sindoor-tint px-4 py-3 text-sm text-sindoor">
              {codError}
            </p>
          ) : null}
          <Field id="cod-code" label={t('verify.code')} hint={t('checkout.codCodeHint')}>
            <CodeInput id="cod-code" value={code} onChange={setCode} />
          </Field>
          <button type="submit" className="btn btn-primary w-full" disabled={Boolean(busy) || code.length !== 6}>
            {busy ? t('checkout.placing') : t('checkout.codConfirm', { total: formatINR(cart.total) })}
          </button>
        </form>
        <p className="mt-4 text-[15px] text-taupe">
          {t('verify.noCode')}{' '}
          <button type="button" className="link min-h-11 text-ink" onClick={resendCode} disabled={sending || Boolean(busy)}>
            {sending ? t('verify.sending') : t('verify.resend')}
          </button>
        </p>
      </Modal>
    </div>
  );
}
