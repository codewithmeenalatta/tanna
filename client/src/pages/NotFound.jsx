import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { EmptyState } from '../components/ui';
import { useTitle } from '../lib/useApi';

export default function NotFound() {
  const { t } = useTranslation();
  useTitle(t('notFound.title'));
  return (
    <div className="px-4 py-10">
      <EmptyState
        as="h1"
        title={t('notFound.title')}
        body={t('notFound.body')}
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/" className="btn btn-primary">
              {t('notFound.home')}
            </Link>
            <Link to="/shop" className="btn btn-outline">
              {t('nav.shopAll')}
            </Link>
          </div>
        }
      />
    </div>
  );
}
