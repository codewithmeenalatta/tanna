import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, ScrollRestoration } from 'react-router';
import { ArrowUpRight, BarChart3, Cpu, DownloadCloud, Package, Shirt, Users } from 'lucide-react';
import { Logo } from '../../components/Navbar';
import LanguageSwitch from '../../components/LanguageSwitch';
import { Spinner } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';

const LINKS = [
  { to: '/admin', end: true, key: 'overview', Icon: BarChart3 },
  { to: '/admin/products', key: 'products', Icon: Shirt },
  { to: '/admin/sync', key: 'sync', Icon: DownloadCloud },
  { to: '/admin/orders', key: 'orders', Icon: Package },
  { to: '/admin/users', key: 'users', Icon: Users },
  { to: '/admin/engine', key: 'engine', Icon: Cpu },
];

export default function AdminLayout() {
  const { t } = useTranslation();
  const { user } = useAuth();

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-ivory">
        {t('common.skip')}
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="flex h-16 items-center justify-between gap-4 px-4 md:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Logo />
            <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs text-ivory">{t('admin.title')}</span>
          </div>
          <div className="flex items-center gap-3">
            <LanguageSwitch />
            <span className="hidden text-sm text-taupe md:inline">{user?.email}</span>
            <Link to="/" className="btn btn-outline min-h-9 px-3 text-sm" aria-label={t('admin.nav.store')}>
              <span className="hidden sm:inline">{t('admin.nav.store')}</span>
              <ArrowUpRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
      </header>

      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label={t('admin.nav.label')} className="border-b border-line lg:sticky lg:top-16 lg:h-[calc(100dvh-4rem)] lg:border-b-0 lg:border-r">
          <ul className="flex gap-1 overflow-x-auto px-4 py-2 lg:flex-col lg:px-3 lg:py-6">
            {LINKS.map(({ to, end, key, Icon }) => (
              <li key={key} className="shrink-0">
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-[15px] transition-colors ${
                      isActive ? 'bg-jade-tint font-medium text-jade-dark' : 'text-ink hover:bg-sand'
                    }`
                  }
                >
                  <Icon className="size-4" aria-hidden />
                  {t(`admin.nav.${key}`)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <main id="admin-main" className="min-w-0 px-4 py-6 md:px-8 md:py-8">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <ScrollRestoration />
    </div>
  );
}
