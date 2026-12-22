import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { MailCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import LanguageSwitch from './LanguageSwitch';
import Navbar, { Logo, SECTIONS } from './Navbar';
import { Spinner } from './ui';

function Footer() {
  const { t } = useTranslation();
  const columns = [
    { title: t('footer.shop'), links: SECTIONS.slice(0, 6).map((s) => [s.to, t(`nav.${s.key}`)]) },
    {
      title: t('footer.tryOn'),
      links: [
        ['/studio?mode=live', t('footer.liveCamera')],
        ['/studio?mode=photo', t('footer.photoTryOn')],
        ['/lookbook', t('footer.compare')],
        ['/pricing', t('footer.plans')],
      ],
    },
    {
      title: t('footer.help'),
      links: [
        ['/account/orders', t('footer.orders')],
        ['/account/gallery', t('footer.gallery')],
        ['/account/profile', t('footer.profile')],
        ['/wishlist', t('nav.wishlist')],
      ],
    },
  ];
  return (
    <footer className="mt-24 border-t border-line bg-sand/50">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)] lg:px-8">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-4 text-[15px] leading-relaxed text-taupe">{t('footer.about')}</p>
          <LanguageSwitch className="mt-5 inline-flex" />
        </div>
        {columns.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <h2 className="text-sm font-medium text-ink">{col.title}</h2>
            <ul className="mt-3 space-y-2">
              {col.links.map(([to, label]) => (
                <li key={to}>
                  <Link to={to} className="text-[15px] text-taupe transition-colors hover:text-ink">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-5 text-sm text-taupe sm:flex-row sm:justify-between sm:px-6 lg:px-8">
          <p>{t('footer.rights', { year: new Date().getFullYear() })}</p>
          <p>
            {t('footer.photoCredit')} {t('footer.testMode')}
          </p>
        </div>
      </div>
    </footer>
  );
}

/** Until the email is confirmed, orders and photo try-ons are closed; this says so on every page. */
function VerifyBanner() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  if (!user || user.emailVerified || pathname === '/verify-email') return null;
  return (
    <div role="status" className="border-b border-gold/40 bg-gold/15 px-4 py-2.5 text-center text-sm">
      <MailCheck className="mr-2 inline size-4 align-[-3px] text-gold" aria-hidden />
      {t('verify.banner', { email: user.email })}{' '}
      <Link to={`/verify-email?next=${encodeURIComponent(pathname + search)}`} className="link font-medium text-ink">
        {t('verify.bannerAction')}
      </Link>
    </div>
  );
}

export default function Layout() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only z-[70] rounded bg-ink px-4 py-2 text-ivory focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        {t('common.skip')}
      </a>
      <p className="bg-jade px-4 py-2 text-center text-[13px] text-ivory sm:text-sm">{t('announce')}</p>
      <Navbar />
      <VerifyBanner />
      <main id="main" className="flex-1">
        <Suspense fallback={<Spinner className="min-h-[50vh]" />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      {/* A fresh page load always has the key "default"; key those by URL so one page's scroll is not reused on another. */}
      <ScrollRestoration getKey={(loc) => (loc.key === 'default' ? loc.pathname + loc.search : loc.key)} />
    </div>
  );
}
