import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useApi, useTitle } from '../../lib/useApi';
import { assetUrl, errorMessage, patch } from '../../lib/api';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import { ErrorState, Modal, Spinner } from '../../components/ui';
import { AddressText } from '../../components/AddressForm';
import { AdminHeader, FilterTabs, ORDER_STATUS_TONE, Pager, Pill, SearchInput, TableShell, td, th, useDebounced } from './adminUi';

const STATUSES = ['', 'placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'];

function OrderPanel({ order, nextStatus, onUpdated }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState('');
  const next = nextStatus?.[order.status] ?? [];

  const move = async (status) => {
    setBusy(status);
    try {
      const res = await patch(`/admin/orders/${order._id}/status`, { status, note: note.trim(), location: location.trim() });
      toast.success(t('admin.orders.updated'));
      setNote('');
      setLocation('');
      onUpdated(res.data);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Pill tone={ORDER_STATUS_TONE[order.status]}>{t(`orders.status.${order.status}`)}</Pill>
        <span className="text-sm text-taupe">{formatDateTime(order.createdAt, i18n.language)}</span>
        {order.trackingNumber ? (
          <span className="text-sm">
            {t('admin.orders.tracking')}: {order.courierName} <span className="font-medium tabular-nums">{order.trackingNumber}</span>
          </span>
        ) : null}
      </div>

      <section>
        <h3 className="mb-2 text-[15px] font-medium">{t('admin.orders.update')}</h3>
        {next.length ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="order-location" className="label">
                  {t('admin.orders.location')}
                </label>
                <input id="order-location" className="field" value={location} maxLength={100} onChange={(e) => setLocation(e.target.value)} aria-describedby="order-location-hint" />
              </div>
              <div>
                <label htmlFor="order-note" className="label">
                  {t('admin.orders.note')}
                </label>
                <input id="order-note" className="field" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
            <p id="order-location-hint" className="mt-1.5 text-sm text-taupe">
              {t('admin.orders.locationHint')}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {next.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => move(s)}
                  className={s === 'cancelled' ? 'btn btn-ghost text-sindoor' : 'btn btn-primary'}
                >
                  {busy === s ? t('admin.common.saving') : t('admin.orders.moveTo', { status: t(`orders.status.${s}`) })}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-taupe">{t('admin.orders.final', { status: t(`orders.status.${order.status}`).toLowerCase() })}</p>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-[15px] font-medium">{t('admin.orders.itemsTitle')}</h3>
        <ul className="divide-y divide-line">
          {order.items.map((it) => (
            <li key={`${it.slug}-${it.size}`} className="flex items-center gap-3 py-2.5">
              <img src={assetUrl(it.image)} alt="" className="h-14 w-11 rounded-t-[999px] rounded-b object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate">{it.name}</p>
                <p className="text-sm text-taupe">{t('admin.orders.line', { size: it.size, qty: it.qty })}</p>
              </div>
              <span className="tabular-nums">{formatINR(it.unitPrice * it.qty)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-taupe">{t('admin.orders.payment')}</dt>
            <dd>
              {t(`orders.payment.${order.payment.method}`)}, {t(`orders.paymentStatus.${order.payment.status}`).toLowerCase()}
            </dd>
          </div>
          <div className="flex justify-between font-medium">
            <dt>{t('admin.orders.total')}</dt>
            <dd className="tabular-nums">{formatINR(order.total)}</dd>
          </div>
        </dl>
      </section>

      <section>
        <h3 className="mb-2 text-[15px] font-medium">{t('admin.orders.address')}</h3>
        <AddressText address={order.address} />
      </section>

      <section>
        <h3 className="mb-2 text-[15px] font-medium">{t('admin.orders.timeline')}</h3>
        <ol className="space-y-2 text-sm">
          {[...order.timeline].reverse().map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-jade" aria-hidden />
              <div>
                <p>
                  {t(`orders.status.${step.status}`)} <span className="text-taupe">{formatDateTime(step.at, i18n.language)}</span>
                </p>
                {step.location && <p>{step.location}</p>}
                {step.note && <p className="text-taupe">{step.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

export default function AdminOrders() {
  const { t, i18n } = useTranslation();
  useTitle(t('admin.orders.title'));
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [open, setOpen] = useState(null);
  const { data, error, loading, reload, setData } = useApi('/admin/orders', { status: status || undefined, q: query || undefined, page, limit: 20 });

  const set = (key, value) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    });

  const onUpdated = (order) => {
    setOpen(order);
    setData((d) => ({ ...d, items: d.items.map((o) => (o._id === order._id ? order : o)) }));
    reload();
  };

  const counts = data?.counts ?? {};
  const all = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div>
      <AdminHeader title={t('admin.orders.title')} intro={t('admin.orders.intro')}>
        <SearchInput value={q} onChange={setQ} label={t('admin.common.search')} placeholder={t('admin.orders.searchPlaceholder')} />
      </AdminHeader>
      <div className="mb-4">
        <FilterTabs
          label={t('admin.common.status')}
          value={status}
          onChange={(v) => set('status', v)}
          options={STATUSES.map((s) => ({ value: s, label: s ? t(`orders.status.${s}`) : t('admin.common.all'), count: s ? counts[s] ?? 0 : all }))}
        />
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Spinner />
      ) : !data.items.length ? (
        <p className="rounded-xl border border-dashed border-line px-6 py-12 text-center text-taupe">{t('admin.common.none')}</p>
      ) : (
        <>
          <TableShell label={t('admin.orders.title')}>
            <thead>
              <tr>
                <th className={th}>{t('admin.orders.order')}</th>
                <th className={th}>{t('admin.orders.customer')}</th>
                <th className={th}>{t('admin.common.date')}</th>
                <th className={th}>{t('admin.orders.payment')}</th>
                <th className={th}>{t('admin.common.status')}</th>
                <th className={`${th} text-right`}>{t('admin.orders.total')}</th>
              </tr>
            </thead>
            <tbody className={loading ? 'opacity-60' : ''}>
              {data.items.map((o) => (
                <tr key={o._id} className="hover:bg-paper">
                  <td className={td}>
                    <button type="button" onClick={() => setOpen(o)} className="font-medium text-jade hover:underline">
                      {o.number}
                    </button>
                    <p className="text-xs text-taupe">{t('admin.orders.items', { count: o.items.reduce((n, i) => n + i.qty, 0) })}</p>
                  </td>
                  <td className={td}>
                    <p>{o.user?.name ?? o.address?.fullName}</p>
                    <p className="text-xs text-taupe">{o.address?.city}</p>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{formatDate(o.createdAt, i18n.language)}</td>
                  <td className={td}>{t(`orders.payment.${o.payment.method}`)}</td>
                  <td className={td}>
                    <Pill tone={ORDER_STATUS_TONE[o.status]}>{t(`orders.status.${o.status}`)}</Pill>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{formatINR(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <Pager page={data.page} pages={data.pages} onChange={(p) => set('page', String(p))} />
        </>
      )}

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open ? t('admin.orders.orderTitle', { number: open.number }) : ''} wide>
        {open && <OrderPanel order={open} nextStatus={data?.nextStatus} onUpdated={onUpdated} />}
      </Modal>
    </div>
  );
}
