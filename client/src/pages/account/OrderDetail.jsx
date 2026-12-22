import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Check, CircleCheck, Copy, FileDown, X } from 'lucide-react';
import { AddressText } from '../../components/AddressForm';
import { ErrorState, RowsSkeleton } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { assetUrl, errorMessage, post } from '../../lib/api';
import { downloadFile } from '../../lib/download';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { payOnline } from '../../lib/razorpay';
import { useApi, useTitle } from '../../lib/useApi';
import { StatusBadge } from './Orders';

const FLOW = ['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'];
/** Statuses with a GST invoice (server: INVOICED in order.controller.ts). */
const INVOICED = FLOW.slice(1);

function Tracker({ order }) {
  const { t, i18n } = useTranslation();
  const reached = Object.fromEntries(order.timeline.map((e) => [e.status, e]));
  const steps = order.status === 'cancelled' ? [...order.timeline.map((e) => e.status)] : FLOW;
  const currentIndex = steps.indexOf(order.status);
  const upcoming = {
    shipped: order.estimatedShipDate ? t('orders.shipBy', { date: formatDate(order.estimatedShipDate, i18n.language) }) : '',
    delivered: t('orders.deliveryBy', { date: formatDate(order.expectedBy, i18n.language) }),
  };

  return (
    <ol className="relative">
      {steps.map((status, i) => {
        const event = reached[status];
        const done = i <= currentIndex;
        const last = i === steps.length - 1;
        return (
          <li key={status} className="relative grid grid-cols-[28px_1fr] gap-4 pb-6 last:pb-0">
            {!last ? <span className={`absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 ${i < currentIndex ? 'bg-jade' : 'bg-line'}`} aria-hidden /> : null}
            <span
              className={`relative z-10 mt-0.5 grid size-7 place-items-center rounded-full border-2 text-ivory ${
                status === 'cancelled' ? 'border-sindoor bg-sindoor' : done ? 'border-jade bg-jade' : 'border-line bg-paper'
              }`}
              aria-hidden
            >
              {status === 'cancelled' ? <X className="size-4" strokeWidth={3} /> : done ? <Check className="size-4" strokeWidth={3} /> : null}
            </span>
            <div>
              <p className={`font-medium ${done ? 'text-ink' : 'text-taupe'}`}>
                {t(`orders.status.${status}`)}
                {i === currentIndex ? <span className="sr-only"> (current)</span> : null}
              </p>
              {event ? (
                <>
                  <p className="text-sm tabular-nums">
                    {formatDateTime(event.at, i18n.language)}
                    {event.location ? `, ${event.location}` : ''}
                  </p>
                  {event.note ? <p className="text-sm text-taupe">{event.note}</p> : null}
                </>
              ) : !done && upcoming[status] ? (
                <p className="text-sm text-taupe">{upcoming[status]}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function OrderDetail() {
  const { number } = useParams();
  const [params] = useSearchParams();
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const { data: order, error, loading, reload, setData } = useApi(`/orders/${number}`);
  const [busy, setBusy] = useState(false);
  useTitle(t('orders.number', { number }));
  // Coming back to the tab shows any step an admin added meanwhile.
  useEffect(() => {
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  if (loading && !order) return <RowsSkeleton count={2} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const cancel = async () => {
    if (!window.confirm(t('orders.cancelConfirm'))) return;
    setBusy(true);
    try {
      const res = await post(`/orders/${number}/cancel`);
      setData(res.data);
      toast.success(t('toast.orderCancelled'));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const awaitingPayment = order.status === 'placed' && order.payment.method !== 'cod' && order.payment.status === 'pending';
  const pay = async () => {
    setBusy(true);
    try {
      const { data: checkout } = await post(`/orders/${number}/pay`);
      const paid = await payOnline(checkout, { description: t('pay.orderDescription', { number }), user, method: order.payment.method });
      if (paid) {
        setData(paid.data.order);
        toast.success(t('pay.orderPaid'));
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = (text, done) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success(done),
      () => toast.error(t('toast.copyFailed')),
    );
  const { method, status: paid, reference } = order.payment;
  const paymentLine =
    method === 'cod'
      ? t('orders.payment.cod')
      : paid === 'paid'
        ? t(reference.startsWith('pay_') ? 'orders.paidRazorpay' : 'orders.paidOnline')
        : paid === 'refunded'
          ? t('orders.paymentStatus.refunded')
          : t('orders.paymentDue');
  const deliveredAt = order.timeline.find((e) => e.status === 'delivered')?.at;
  const fact = 'text-sm text-taupe';

  return (
    <div>
      <Link to="/account/orders" className="inline-flex min-h-10 items-center gap-2 text-sm text-taupe hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden />
        {t('orders.title')}
      </Link>

      {params.get('placed') ? (
        <div role="status" className="mt-3 flex gap-3 rounded-2xl border border-jade/30 bg-jade-tint/60 p-5">
          <CircleCheck className="mt-0.5 size-6 shrink-0 text-jade" aria-hidden />
          <div className="flex-1">
            <p className="font-display text-2xl">{t('orders.placed')}</p>
            <p className="text-taupe">{t('orders.placedBody')}</p>
            <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-3">
              <div>
                <dt className={fact}>{t('orders.orderId')}</dt>
                <dd className="font-medium">{order.number}</dd>
              </div>
              {order.estimatedShipDate ? (
                <div>
                  <dt className={fact}>{t('orders.shipsBy')}</dt>
                  <dd className="font-medium">{formatDate(order.estimatedShipDate, i18n.language)}</dd>
                </div>
              ) : null}
              <div>
                <dt className={fact}>{t('orders.expectedDelivery')}</dt>
                <dd className="font-medium">{formatDate(order.expectedBy, i18n.language)}</dd>
              </div>
            </dl>
            <a href="#tracking" className="btn btn-primary mt-4">
              {t('orders.view')}
            </a>
          </div>
        </div>
      ) : null}

      {awaitingPayment ? (
        <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gold/40 bg-gold/15 p-5">
          <div>
            <p className="font-medium">{t('pay.pendingTitle')}</p>
            <p className="text-sm text-taupe">{t('pay.pendingBody', { amount: formatINR(order.total) })}</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={pay} disabled={busy}>
            {busy ? t('pay.paying') : t('pay.payNow', { amount: formatINR(order.total) })}
          </button>
        </div>
      ) : null}

      <section aria-labelledby="order-title" className="mt-6 rounded-2xl border border-line bg-paper p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-1">
              <h1 id="order-title" className="font-display text-3xl">
                {t('orders.number', { number: order.number })}
              </h1>
              <button
                type="button"
                onClick={() => copy(order.number, t('toast.orderCopied', { number: order.number }))}
                className="grid size-10 place-items-center rounded-full text-taupe hover:bg-sand hover:text-ink"
                aria-label={t('orders.copyNumber')}
                title={t('orders.copyNumber')}
              >
                <Copy className="size-[18px]" aria-hidden />
              </button>
            </div>
            <p className="mt-1 text-taupe">{t('orders.placedOn', { date: formatDateTime(order.createdAt, i18n.language) })}</p>
          </div>
          <StatusBadge status={order.status} />
        </div>
        <dl className="mt-5 grid gap-x-8 gap-y-4 border-t border-line pt-5 sm:grid-cols-2 lg:grid-cols-4">
          {order.trackingNumber ? (
            <>
              <div>
                <dt className={fact}>{t('orders.courier')}</dt>
                <dd>{order.courierName}</dd>
              </div>
              <div>
                <dt className={fact}>{t('orders.trackingId')}</dt>
                <dd className="flex items-center gap-1">
                  <span className="whitespace-nowrap font-medium tabular-nums">{order.trackingNumber}</span>
                  <button
                    type="button"
                    onClick={() => copy(order.trackingNumber, t('toast.trackingCopied', { id: order.trackingNumber }))}
                    className="-my-2 grid size-10 place-items-center rounded-full text-taupe hover:bg-sand hover:text-ink"
                    aria-label={t('orders.copyTracking')}
                    title={t('orders.copyTracking')}
                  >
                    <Copy className="size-4" aria-hidden />
                  </button>
                </dd>
              </div>
            </>
          ) : order.status === 'placed' ? (
            <div className="sm:col-span-2">
              <dt className={fact}>{t('orders.trackingPending')}</dt>
              <dd>{t('orders.trackingPendingBody')}</dd>
            </div>
          ) : null}
          <div>
            <dt className={fact}>{t('orders.paymentInfo')}</dt>
            <dd>{paymentLine}</dd>
          </div>
          {deliveredAt ? (
            <div>
              <dt className={fact}>{t('orders.deliveredOn')}</dt>
              <dd className="font-medium text-jade">{formatDate(deliveredAt, i18n.language)}</dd>
            </div>
          ) : order.status !== 'cancelled' ? (
            <div>
              <dt className={fact}>{t('orders.expectedDelivery')}</dt>
              <dd className="font-medium text-jade">{formatDate(order.expectedBy, i18n.language)}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <div className="mt-8 grid gap-8 xl:grid-cols-[1.2fr_1fr]">
        <section id="tracking" aria-labelledby="track-title" className="scroll-mt-24 rounded-2xl border border-line p-6">
          <h2 id="track-title" className="font-display text-xl">
            {t('orders.tracking')}
          </h2>
          {!['delivered', 'cancelled'].includes(order.status) ? (
            <p className="mt-1 text-sm text-jade">{t('orders.expected', { date: formatDate(order.expectedBy, i18n.language) })}</p>
          ) : null}
          <div className="mt-6">
            <Tracker order={order} />
          </div>
          {['placed', 'confirmed'].includes(order.status) ? (
            <button type="button" className="btn btn-ghost mt-6 text-sindoor hover:bg-sindoor-tint" onClick={cancel} disabled={busy}>
              {t('orders.cancel')}
            </button>
          ) : null}
        </section>

        <div className="space-y-6">
          <section aria-labelledby="items-title" className="rounded-2xl border border-line p-6">
            <h2 id="items-title" className="font-display text-xl">
              {t('checkout.items')}
            </h2>
            <ul className="mt-4 space-y-4">
              {order.items.map((item) => (
                <li key={`${item.slug}-${item.size}`} className="flex gap-4">
                  <Link to={`/product/${item.slug}`} className="shrink-0">
                    <img src={assetUrl(item.image)} alt="" className="h-24 w-18 rounded-md object-cover" />
                  </Link>
                  <div className="min-w-0 flex-1 text-[15px]">
                    <Link to={`/product/${item.slug}`} className="hover:underline">
                      {item.name}
                    </Link>
                    <p className="text-sm text-taupe">
                      {t('cart.size')} {item.size}, {t('cart.qty')} {item.qty}
                    </p>
                  </div>
                  <p className="text-[15px]">{formatINR(item.unitPrice * item.qty)}</p>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-[15px]">
              <div className="flex justify-between">
                <dt className="text-taupe">{t('cart.subtotal')}</dt>
                <dd>{formatINR(order.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-taupe">{t('cart.shipping')}</dt>
                <dd>{order.shipping ? formatINR(order.shipping) : t('common.free')}</dd>
              </div>
              <div className="flex justify-between font-medium">
                <dt>{t('cart.total')}</dt>
                <dd>{formatINR(order.total)}</dd>
              </div>
            </dl>
          </section>

          <section className="grid gap-6 rounded-2xl border border-line p-6 sm:grid-cols-2">
            <div>
              <h2 className="mb-2 text-sm font-medium text-taupe">{t('orders.deliverTo')}</h2>
              <AddressText address={order.address} />
            </div>
            <div>
              <h2 className="mb-2 text-sm font-medium text-taupe">{t('orders.paymentInfo')}</h2>
              <p>{t(`orders.payment.${order.payment.method}`)}</p>
              <p className="text-sm text-taupe">{t(`orders.paymentStatus.${order.payment.status}`)}</p>
              {order.payment.reference ? <p className="mt-1 text-sm text-taupe">{t('orders.reference', { ref: order.payment.reference })}</p> : null}
            </div>
            {INVOICED.includes(order.status) ? (
              <button
                type="button"
                onClick={() => downloadFile(`/orders/${order.number}/invoice`, `Taana-invoice-${order.number}.pdf`).catch((err) => toast.error(errorMessage(err)))}
                className="btn btn-outline sm:col-span-2"
              >
                <FileDown className="size-4" aria-hidden />
                {t('orders.invoice')}
              </button>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
