import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { del, get, patch, post } from '../lib/api';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);
const GUEST_KEY = 'taana.bag';
const FREE_SHIPPING_FROM = 1999;
const SHIPPING_FEE = 99;

function readGuest() {
  try {
    const items = JSON.parse(localStorage.getItem(GUEST_KEY) ?? '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function writeGuest(items) {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(items));
  } catch {
    // storage full or blocked
  }
}

/** Same shape as the server's cart view, computed from what the guest added. */
function guestView(items) {
  const lines = items.map((i) => ({
    _id: `${i.dress._id}:${i.size}`,
    size: i.size,
    qty: i.qty,
    stock: i.stock ?? 10,
    available: true,
    lineTotal: i.dress.price * i.qty,
    dress: i.dress,
  }));
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const mrpTotal = lines.reduce((s, l) => s + (l.dress.mrp || l.dress.price) * l.qty, 0);
  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
  return {
    items: lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    subtotal,
    savings: Math.max(0, mrpTotal - subtotal),
    shipping,
    total: subtotal + shipping,
    freeShippingFrom: FREE_SHIPPING_FROM,
  };
}

const EMPTY = guestView([]);

function snapshot(dress) {
  return {
    _id: dress._id,
    slug: dress.slug,
    name: dress.name,
    image: dress.images?.[0]?.url ?? dress.image ?? '',
    price: dress.price,
    mrp: dress.mrp,
    type: dress.type,
    color: dress.color,
    sizes: dress.sizes,
  };
}

export function CartProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [cart, setCart] = useState(EMPTY);
  const [guestItems, setGuestItems] = useState(readGuest);
  const [busy, setBusy] = useState(false);
  // False until the bag for the current visitor has loaded, so the page never flashes "empty".
  const [ready, setReady] = useState(false);
  const mergedFor = useRef(null);

  // Load the account bag on sign-in, moving anything from the guest bag into it once.
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      mergedFor.current = null;
      setCart(guestView(guestItems));
      setReady(true);
      return;
    }
    if (mergedFor.current === user.id) return;
    mergedFor.current = user.id;
    setReady(false);
    (async () => {
      try {
        const pending = readGuest();
        const next = pending.length
          ? (await post('/cart/merge', { items: pending.map((i) => ({ dressId: i.dress._id, size: i.size, qty: i.qty })) })).data
          : await get('/cart');
        if (pending.length) {
          writeGuest([]);
          setGuestItems([]);
        }
        setCart(next);
      } catch {
        setCart(EMPTY);
      }
      setReady(true);
    })();
    // guestItems intentionally excluded: merging happens once per sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authLoading]);

  const updateGuest = useCallback((updater) => {
    setGuestItems((current) => {
      const next = updater(current);
      writeGuest(next);
      setCart(guestView(next));
      return next;
    });
  }, []);

  const add = useCallback(
    async (dress, size, qty = 1) => {
      if (!user) {
        const stock = dress.sizes?.find((s) => s.size === size)?.stock ?? 10;
        updateGuest((items) => {
          const existing = items.find((i) => i.dress._id === dress._id && i.size === size);
          if (existing) return items.map((i) => (i === existing ? { ...i, qty: Math.min(10, stock, i.qty + qty) } : i));
          return [...items, { dress: snapshot(dress), size, qty: Math.min(qty, stock), stock }];
        });
        return;
      }
      setBusy(true);
      try {
        setCart((await post('/cart/items', { dressId: dress._id, size, qty })).data);
      } finally {
        setBusy(false);
      }
    },
    [user, updateGuest],
  );

  const update = useCallback(
    async (lineId, changes) => {
      if (!user) {
        updateGuest((items) => {
          const target = items.find((i) => `${i.dress._id}:${i.size}` === lineId);
          if (!target) return items;
          const size = changes.size ?? target.size;
          const qty = changes.qty ?? target.qty;
          const merged = items.find((i) => i !== target && i.dress._id === target.dress._id && i.size === size);
          if (merged) return items.filter((i) => i !== target).map((i) => (i === merged ? { ...i, qty: Math.min(10, i.qty + qty) } : i));
          const stock = target.dress.sizes?.find((s) => s.size === size)?.stock ?? target.stock;
          return items.map((i) => (i === target ? { ...i, size, qty: Math.min(qty, stock ?? 10), stock } : i));
        });
        return;
      }
      setCart((await patch(`/cart/items/${lineId}`, changes)).data);
    },
    [user, updateGuest],
  );

  const remove = useCallback(
    async (lineId) => {
      if (!user) {
        updateGuest((items) => items.filter((i) => `${i.dress._id}:${i.size}` !== lineId));
        return;
      }
      setCart((await del(`/cart/items/${lineId}`)).data);
    },
    [user, updateGuest],
  );

  const refresh = useCallback(async () => {
    if (user) setCart(await get('/cart'));
  }, [user]);

  const value = useMemo(() => ({ cart, add, update, remove, refresh, busy, ready }), [cart, add, update, remove, refresh, busy, ready]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
