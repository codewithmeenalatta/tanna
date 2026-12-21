import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Camera } from 'lucide-react';
import { ErrorState, Spinner } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { assetUrl } from '../../lib/api';
import { formatDate, formatINR } from '../../lib/format';
import { useApi, useTitle } from '../../lib/useApi';
import { CreditMeter } from './Plan';
import { StatusBadge } from './Orders';

export default function Overview() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  useTitle(t('account.title'));
  const { data, error, loading, reload } = useApi('/account/overview');

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const stats = [
    ['account.statOrders', data.orders, '/account/orders'],
    ['account.statLooks', data.savedLooks, '/account/gallery'],
    ['account.statWishlist', data.wishlist, '/wishlist'],
    ['account.statCredits', data.credits.remaining, '/account/plan'],
  ];
  const order = data.lastOrder;

  return (
    <div>
      <h1 className="font-display text-3xl sm:text-4xl">{t('account.greeting', { name: user.name.split(' ')[0] })}</h1>
      <p className="mt-1 text-taupe">{t('account.memberSince', { date: formatDate(user.createdAt, i18n.language, { month: 'long', year: 'numeric' }) })}</p>

      <dl className="mt-8 grid grid-cols-2 divide-line rounded-2xl border border-line bg-ivory sm:grid-cols-4 sm:divide-x">
        {stats.map(([key, value, to]) => (
          <Link key={key} to={to} className="group p-5 hover:bg-sand/40">
            <dt className="text-sm text-taupe">{t(key)}</dt>
            <dd className="mt-1 font-display text-3xl group-hover:text-jade">{value}</dd>
          </Link>
        ))}
      </dl>

      <div className="mt-8 grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-line p-6" aria-labelledby="last-order">
          <h2 id="last-order" className="font-display text-xl">
            {t('account.lastOrder')}
          </h2>
          {order ? (
            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{t('orders.number', { number: order.number })}</p>
                <StatusBadge status={order.status} />
              </div>
              <p className="mt-1 text-sm text-taupe">{t('orders.placedOn', { date: formatDate(order.createdAt, i18n.language) })}</p>
              <p className="text-sm">
                {t('cart.total')}: {formatINR(order.total)}
              </p>
              <div className="mt-4 flex gap-2">
                {order.items.slice(0, 4).map((item) => (
                  <img key={`${item.slug}-${item.size}`} src={assetUrl(item.image)} alt={item.name} className="h-20 w-15 rounded-md object-cover" />
                ))}
              </div>
              <Link to={`/account/orders/${order.number}`} className="btn btn-outline mt-5">
                {t('orders.view')}
              </Link>
            </div>
          ) : (
            <div className="mt-4">
              <p className="text-taupe">{t('account.noOrders')}</p>
              <Link to="/shop" className="btn btn-outline mt-4">
                {t('cart.shop')}
              </Link>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-line p-6" aria-labelledby="plan-box">
          <h2 id="plan-box" className="font-display text-xl">
            {t(`plans.names.${data.credits.plan}`)}
          </h2>
          <CreditMeter credits={data.credits} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to="/studio" className="btn btn-primary">
              <Camera className="size-[18px]" aria-hidden />
              {t('nav.studio')}
            </Link>
            <Link to="/account/plan" className="btn btn-ghost">
              {data.credits.plan === 'free' ? t('plans.summary.upgrade') : t('plans.summary.change')}
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-line p-6 xl:col-span-2" aria-labelledby="size-box">
          <h2 id="size-box" className="font-display text-xl">
            {t('account.usualSize')}
          </h2>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
            <p className="font-display text-4xl">{user.measurements?.suggestedSize ?? <span className="text-2xl text-taupe">{t('account.sizeUnknown')}</span>}</p>
            <Link to="/account/profile" className="btn btn-outline">
              {user.measurements?.suggestedSize ? t('common.edit') : t('account.addMeasurements')}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
