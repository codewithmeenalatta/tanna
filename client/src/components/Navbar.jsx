import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Camera, ChevronDown, Heart, LayoutDashboard, LogOut, Menu, Package, Search, ShoppingBag, Sparkles, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import LanguageSwitch, { LanguageToggle } from './LanguageSwitch';

export const SECTIONS = [
  { key: 'ethnic', to: '/shop?style=ethnic' },
  { key: 'western', to: '/shop?style=western' },
  { key: 'wedding', to: '/shop?occasion=wedding,festive' },
  { key: 'party', to: '/shop?occasion=party' },
  { key: 'office', to: '/shop?occasion=office' },
  { key: 'casual', to: '/shop?occasion=casual' },
  { key: 'newIn', to: '/shop?sort=newest' },
];

export function Logo({ className = '' }) {
  return (
    <Link to="/" className={`inline-flex items-center gap-2 ${className}`} aria-label="Taana home">
      <svg viewBox="0 0 64 64" className="size-7" aria-hidden>
        <path d="M10 62V30a22 22 0 0 1 44 0v32z" fill="#1F5A47" />
        <path d="M22 26h20M32 26v26" stroke="#F6F1E8" strokeWidth="5" strokeLinecap="round" />
      </svg>
      <span className="font-display text-[26px] font-semibold leading-none tracking-tight text-ink">Taana</span>
    </Link>
  );
}

function SearchBox({ onDone, autoFocus = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  return (
    <form
      role="search"
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        const value = q.trim();
        navigate(value ? `/shop?q=${encodeURIComponent(value)}` : '/shop');
        onDone?.();
      }}
    >
      <label htmlFor={autoFocus ? 'search-mobile' : 'search-desktop'} className="sr-only">
        {t('nav.search')}
      </label>
      <input
        id={autoFocus ? 'search-mobile' : 'search-desktop'}
        type="search"
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('nav.searchPlaceholder')}
        className="h-11 w-full rounded-full border border-line bg-ivory pl-11 pr-4 text-[15px] placeholder:text-taupe/80 focus:border-jade focus:outline-none focus:ring-2 focus:ring-jade/20"
      />
      <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-taupe" aria-hidden />
    </form>
  );
}

function AccountMenu() {
  const { t } = useTranslation();
  const { user, logout, isAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!user) {
    return (
      <Link to="/login" className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[15px] hover:bg-sand">
        <User className="size-[18px]" aria-hidden />
        <span className="hidden xl:inline">{t('nav.signIn')}</span>
        <span className="sr-only xl:hidden">{t('nav.signIn')}</span>
      </Link>
    );
  }

  const items = [
    { to: '/account', icon: User, label: t('nav.account') },
    { to: '/account/orders', icon: Package, label: t('nav.myOrders') },
    { to: '/account/gallery', icon: Sparkles, label: t('nav.myLooks') },
    ...(isAdmin ? [{ to: '/admin', icon: LayoutDashboard, label: t('nav.admin') }] : []),
  ];

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[15px] hover:bg-sand"
      >
        <span className="grid size-7 place-items-center rounded-full bg-jade text-sm font-medium text-ivory" aria-hidden>
          {user.name.charAt(0).toUpperCase()}
        </span>
        <span className="hidden max-w-28 truncate xl:inline">{user.name.split(' ')[0]}</span>
        <span className="sr-only">{t('nav.account')}</span>
        <ChevronDown className="size-4 text-taupe" aria-hidden />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-60 animate-fade rounded-xl border border-line bg-ivory p-1.5 shadow-lg">
          <p className="truncate px-3 pb-2 pt-1.5 text-sm text-taupe">{user.email}</p>
          {items.map(({ to, icon: Icon, label }) => (
            <Link key={to} role="menuitem" to={to} className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-[15px] hover:bg-sand">
              <Icon className="size-4 text-taupe" aria-hidden />
              {label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              await logout();
              toast.success(t('toast.signedOut'));
              navigate('/');
            }}
            className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] hover:bg-sand"
          >
            <LogOut className="size-4 text-taupe" aria-hidden />
            {t('nav.signOut')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function CountBadge({ count }) {
  if (!count) return null;
  return (
    <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-sindoor px-1 text-[11px] font-medium leading-[18px] text-ivory">
      {count > 99 ? '99+' : count}
    </span>
  );
}

export default function Navbar() {
  const { t } = useTranslation();
  const { user, wishlist, logout, isAdmin } = useAuth();
  const { cart } = useCart();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const fullPath = location.pathname + location.search;

  useEffect(() => {
    setDrawer(false);
    setMobileSearch(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!drawer) return undefined;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && setDrawer(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
    };
  }, [drawer]);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur supports-[backdrop-filter]:bg-paper/85">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:h-[72px] lg:gap-6 lg:px-8">
        <button type="button" className="-ml-2 grid size-11 place-items-center rounded-full hover:bg-sand lg:hidden" onClick={() => setDrawer(true)} aria-label={t('nav.menu')}>
          <Menu className="size-5" aria-hidden />
        </button>
        <Logo />
        <div className="mx-auto hidden w-full max-w-md lg:block">
          <SearchBox />
        </div>
        <nav aria-label="Shortcuts" className="ml-auto flex items-center gap-0.5 lg:ml-0">
          <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-sand lg:hidden" onClick={() => setMobileSearch((v) => !v)} aria-label={t('nav.search')} aria-expanded={mobileSearch}>
            <Search className="size-5" aria-hidden />
          </button>
          <Link
            to="/studio"
            className="mr-1 hidden min-h-10 items-center gap-2 rounded-full border border-jade px-4 text-[15px] font-medium text-jade transition-colors hover:bg-jade hover:text-ivory md:inline-flex"
          >
            <Camera className="size-[18px]" aria-hidden />
            {t('nav.studio')}
          </Link>
          <LanguageToggle className="sm:hidden" />
          <LanguageSwitch className="mr-1 hidden sm:inline-flex" />
          <div className="hidden sm:block">
            <AccountMenu />
          </div>
          <Link to="/wishlist" className="relative grid size-11 place-items-center rounded-full hover:bg-sand" aria-label={`${t('nav.wishlist')} (${wishlist.size})`}>
            <Heart className="size-5" aria-hidden />
            <CountBadge count={wishlist.size} />
          </Link>
          <Link to="/bag" className="relative grid size-11 place-items-center rounded-full hover:bg-sand" aria-label={`${t('nav.bag')} (${cart.count})`}>
            <ShoppingBag className="size-5" aria-hidden />
            <CountBadge count={cart.count} />
          </Link>
        </nav>
      </div>

      {mobileSearch ? (
        <div className="border-t border-line px-4 py-3 lg:hidden">
          <SearchBox autoFocus onDone={() => setMobileSearch(false)} />
        </div>
      ) : null}

      <nav aria-label={t('nav.shopAll')} className="hidden border-t border-line lg:block">
        <ul className="mx-auto flex h-12 max-w-7xl items-center gap-8 px-8 text-[15px]">
          {SECTIONS.map((s) => {
            const active = fullPath === s.to;
            return (
              <li key={s.key}>
                <Link to={s.to} aria-current={active ? 'page' : undefined} className={`relative py-3 transition-colors hover:text-jade ${active ? 'text-jade after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-jade' : 'text-ink'}`}>
                  {t(`nav.${s.key}`)}
                </Link>
              </li>
            );
          })}
          <li className="ml-auto">
            <NavLink to="/lookbook" className={({ isActive }) => `hover:text-jade ${isActive ? 'text-jade' : 'text-taupe'}`}>
              {t('nav.lookbook')}
            </NavLink>
          </li>
          <li>
            <NavLink to="/pricing" className={({ isActive }) => `hover:text-jade ${isActive ? 'text-jade' : 'text-taupe'}`}>
              {t('nav.pricing')}
            </NavLink>
          </li>
        </ul>
      </nav>

      {drawer
        ? createPortal(
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t('nav.menu')}>
          <button type="button" className="absolute inset-0 bg-ink/40" onClick={() => setDrawer(false)} aria-label={t('nav.closeMenu')} tabIndex={-1} />
          <div className="absolute inset-y-0 left-0 flex w-[86%] max-w-sm animate-fade flex-col overflow-y-auto bg-paper shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              <Logo />
              <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-sand" onClick={() => setDrawer(false)} aria-label={t('nav.closeMenu')}>
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <div className="p-4">
              <Link to="/studio" className="btn btn-primary w-full">
                <Camera className="size-[18px]" aria-hidden />
                {t('nav.studio')}
              </Link>
            </div>
            <ul className="border-y border-line px-2 py-2">
              {SECTIONS.map((s) => (
                <li key={s.key}>
                  <Link to={s.to} className="flex min-h-12 items-center rounded-lg px-3 text-[17px] hover:bg-sand">
                    {t(`nav.${s.key}`)}
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="px-2 py-2 text-[15px]">
              {[
                ['/lookbook', 'nav.lookbook'],
                ['/pricing', 'nav.pricing'],
                ...(user ? [['/account', 'nav.account'], ['/account/orders', 'nav.myOrders'], ['/account/gallery', 'nav.myLooks']] : [['/login', 'nav.signIn']]),
                ...(isAdmin ? [['/admin', 'nav.admin']] : []),
              ].map(([to, key]) => (
                <li key={to}>
                  <Link to={to} className="flex min-h-11 items-center rounded-lg px-3 text-taupe hover:bg-sand hover:text-ink">
                    {t(key)}
                  </Link>
                </li>
              ))}
              {user ? (
                <li>
                  <button type="button" onClick={logout} className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-taupe hover:bg-sand hover:text-ink">
                    {t('nav.signOut')}
                  </button>
                </li>
              ) : null}
            </ul>
            <div className="mt-auto flex items-center justify-between border-t border-line p-4">
              <span className="text-sm text-taupe">{t('nav.language')}</span>
              <LanguageSwitch />
            </div>
          </div>
        </div>
      , document.body)
        : null}
    </header>
  );
}
