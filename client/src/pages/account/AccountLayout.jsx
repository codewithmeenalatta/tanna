import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { CreditCard, Images, LayoutGrid, MapPin, Package, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const LINKS = [
  { to: '/account', end: true, icon: LayoutGrid, key: 'account.overview' },
  { to: '/account/orders', icon: Package, key: 'account.orders' },
  { to: '/account/gallery', icon: Images, key: 'account.gallery' },
  { to: '/account/profile', icon: UserRound, key: 'account.profile' },
  { to: '/account/addresses', icon: MapPin, key: 'account.addresses' },
  { to: '/account/plan', icon: CreditCard, key: 'account.plan' },
];

export default function AccountLayout() {
  const { t } = useTranslation();
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
        <aside className="min-w-0">
          <p className="hidden font-display text-2xl lg:block">{t('account.title')}</p>
          <p className="mt-1 hidden truncate text-sm text-taupe lg:block">{user?.email}</p>
          <nav aria-label={t('account.title')} className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:mt-6 lg:overflow-visible lg:px-0">
            <ul className="flex gap-1 border-b border-line lg:flex-col lg:border-b-0">
              {LINKS.map(({ to, end, icon: Icon, key }) => (
                <li key={to} className="shrink-0">
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      `flex min-h-11 items-center gap-3 whitespace-nowrap px-3 text-[15px] transition-colors lg:rounded-lg ${
                        isActive ? 'border-b-2 border-jade text-jade lg:border-b-0 lg:bg-jade-tint' : 'border-b-2 border-transparent text-taupe hover:text-ink lg:border-b-0 lg:hover:bg-sand'
                      }`
                    }
                  >
                    <Icon className="hidden size-[18px] lg:block" aria-hidden />
                    {t(key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
