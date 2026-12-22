import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import ProductCard from '../components/ProductCard';
import { CardsSkeleton, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useApi, useTitle } from '../lib/useApi';

export default function Wishlist() {
  const { t } = useTranslation();
  const { user, loading: authLoading, wishlist } = useAuth();
  useTitle(t('wishlist.title'));
  const { data, error, loading, reload } = useApi(user ? '/account/wishlist' : null);

  if (authLoading) return <Spinner className="min-h-[50vh]" />;

  // Hearts removed on this page disappear straight away.
  const items = (data ?? []).filter((d) => wishlist.has(d._id));

  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
      <PageHeader title={t('wishlist.title')} intro={user && data ? t('wishlist.count', { count: items.length }) : undefined} />
      {!user ? (
        <EmptyState
          title={t('wishlist.signInTitle')}
          body={t('wishlist.signInBody')}
          action={
            <Link to="/login?next=/wishlist" className="btn btn-primary">
              {t('nav.signIn')}
            </Link>
          }
        />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <CardsSkeleton className="grid-cols-2 md:grid-cols-4" count={4} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('wishlist.emptyTitle')}
          body={t('wishlist.emptyBody')}
          action={
            <Link to="/shop" className="btn btn-primary">
              {t('wishlist.browse')}
            </Link>
          }
        />
      ) : (
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
          {items.map((d) => (
            <ProductCard key={d._id} dress={d} />
          ))}
        </div>
      )}
    </div>
  );
}
