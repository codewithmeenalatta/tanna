import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { del, get, onSessionLost, patch, post } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setUser(await get('/auth/me'));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // A 401 means the API has no session for this browser any more, so show the shopper signed out.
  useEffect(() => onSessionLost(() => setUser(null)), []);

  // Sign-in answers with the account even when the browser refuses the session cookie, so check
  // that the session stuck before showing the shopper as signed in.
  const keepSession = useCallback(
    async (account) => {
      if (account && !(await get('/auth/me'))) throw Object.assign(new Error('session cookie refused'), { userMessage: t('auth.cookieBlocked') });
      setUser(account);
    },
    [t],
  );

  // A signed-in shopper's saved language wins over the device's choice.
  useEffect(() => {
    if (user?.language && user.language !== i18n.language) i18n.changeLanguage(user.language);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const login = useCallback(async (email, password) => {
    const res = await post('/auth/login', { email, password });
    await keepSession(res.data);
    return res;
  }, [keepSession]);

  const register = useCallback(async (body) => {
    const res = await post('/auth/register', { ...body });
    await keepSession(res.data);
    if (i18n.language !== 'en') patch('/account/profile', { language: i18n.language }).catch(() => {});
    return res;
  }, [i18n.language, keepSession]);

  const logout = useCallback(async () => {
    await post('/auth/logout').catch(() => {});
    setUser(null);
  }, []);

  const setLanguage = useCallback(
    async (lng) => {
      await i18n.changeLanguage(lng);
      if (user) {
        const res = await patch('/account/profile', { language: lng }).catch(() => null);
        if (res?.data) setUser(res.data);
      }
    },
    [i18n, user],
  );

  /* Wishlist lives on the user, so every heart on the page stays in sync. */
  const wishlist = useMemo(() => new Set(user?.wishlist ?? []), [user?.wishlist]);
  const toggleWishlist = useCallback(
    async (dressId) => {
      if (!user) return { needsLogin: true };
      const has = wishlist.has(dressId);
      // Optimistic update, rolled back on failure.
      setUser((u) => (u ? { ...u, wishlist: has ? u.wishlist.filter((id) => id !== dressId) : [...u.wishlist, dressId] } : u));
      try {
        const res = has ? await del(`/account/wishlist/${dressId}`) : await post(`/account/wishlist/${dressId}`);
        setUser((u) => (u ? { ...u, wishlist: res.data } : u));
        return { added: !has };
      } catch (err) {
        setUser((u) => (u ? { ...u, wishlist: has ? [...u.wishlist, dressId] : u.wishlist.filter((id) => id !== dressId) } : u));
        throw err;
      }
    },
    [user, wishlist],
  );

  const value = useMemo(
    () => ({ user, setUser, loading, refresh, login, register, logout, setLanguage, wishlist, toggleWishlist, isAdmin: user?.role === 'admin' }),
    [user, loading, refresh, login, register, logout, setLanguage, wishlist, toggleWishlist],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
