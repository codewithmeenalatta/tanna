import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { EmptyState, ErrorState, RowsSkeleton } from '../../components/ui';
import { assetUrl } from '../../lib/api';
import { formatDate, formatINR } from '../../lib/format';
import { useApi, useTitle } from '../../lib/useApi';

const TONE = {
  placed: 'bg-sand text-ink',
  confirmed: 'bg-sand text-ink',
  packed: 'bg-sand text-ink',
  shipped: 'bg-jade-tint text-jade',
  out_for_delivery: 'bg-jade-tint text-jade',
  delivered: 'bg-jade text-ivory',
  cancelled: 'bg-sindoor-tint text-sindoor',
};

export function StatusBadge({ status }) {
  const { t } = useTranslation();
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${TONE[status] ?? 'bg-sand'}`}>{t(`orders.status.${status}`)}</span>;
}

export default function Orders() {
  const { t, i18n } = useTranslation();
  useTitle(t('orders.title'));
  const { data, error, loading, reload } = useApi('/orders');

  if (loading && !data) return <RowsSkeleton />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div>
      <h1 className="font-display text-3xl sm:text-4xl">{t('orders.title')}</h1>
      {data.length === 0 ? (
        <EmptyState
          title={t('orders.emptyTitle')}
          body={t('orders.emptyBody')}
          action={
            <Link to="/shop" className="btn btn-primary">
              {t('cart.shop')}
            </Link>
          }
        />
      ) : (
        <ul className="mt-6 space-y-4">
          {data.map((order) => {
            const count = order.items.reduce((n, i) => n + i.qty, 0);
            return (
              <li key={order._id} className="rounded-2xl border border-line p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{t('orders.number', { number: order.number })}</p>
                    <p className="text-sm text-taupe">{t('orders.placedOn', { date: formatDate(order.createdAt, i18n.language) })}</p>
                  </div>
                  <StatusBadge status={order.status} />
                </div>
                <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
                  <div className="flex gap-2">
                    {order.items.slice(0, 4).map((item) => (
                      <img key={`${item.slug}-${item.size}`} src={assetUrl(item.image)} alt={item.name} className="h-20 w-15 rounded-md object-cover" />
                    ))}
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-taupe">{t('orders.items', { count })}</p>
                    <p className="font-medium">{formatINR(order.total)}</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <p className="text-sm text-taupe">
                    {order.status === 'delivered'
                      ? t('orders.deliveredOn')
                      : order.status === 'cancelled'
                        ? t('orders.status.cancelled')
                        : t('orders.expected', { date: formatDate(order.expectedBy, i18n.language) })}
                  </p>
                  <Link to={`/account/orders/${order.number}`} className="btn btn-outline min-h-10">
                    {t('orders.view')}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
