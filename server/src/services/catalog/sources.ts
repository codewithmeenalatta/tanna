import { safeFetchJson } from '../../utils/safeFetch';
import { retailRound } from '../../utils/text';

/** A product from any external source, normalised before it becomes a Dress. */
export interface ExternalItem {
  externalId: string;
  name: string;
  description: string;
  /** Price in rupees. */
  price: number;
  imageUrls: string[];
  rating: number;
  ratingCount: number;
  tags: string[];
  brand: string;
  /** Free text the classifier reads (title, category, tags). */
  hints: string;
}

export type SyncSource = 'dummyjson' | 'platzi' | 'feed';

export const SYNC_SOURCES: { key: SyncSource; name: string; url: string; needsUrl: boolean }[] = [
  { key: 'dummyjson', name: 'DummyJSON', url: 'https://dummyjson.com/products/category/womens-dresses', needsUrl: false },
  { key: 'platzi', name: 'Platzi Fake Store', url: 'https://api.escuelajs.co/api/v1/products?categoryId=1', needsUrl: false },
  { key: 'feed', name: 'Custom JSON feed', url: '', needsUrl: true },
];

/** USD-priced demo APIs are converted to rupees (approximate rate, rounded to retail prices). */
const USD_TO_INR = 84;

/* ------------------------------------------------------------------ */
/* DummyJSON                                                           */
/* ------------------------------------------------------------------ */

interface DummyProduct {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  rating: number;
  tags?: string[];
  brand?: string;
  images?: string[];
  thumbnail?: string;
  reviews?: unknown[];
}

export async function fetchDummyJson(): Promise<ExternalItem[]> {
  const categories = ['womens-dresses', 'tops'];
  const items: ExternalItem[] = [];
  for (const category of categories) {
    const data = await safeFetchJson<{ products: DummyProduct[] }>(`https://dummyjson.com/products/category/${category}?limit=40`);
    for (const p of data.products ?? []) {
      const imageUrls = [...(p.images ?? []), p.thumbnail ?? ''].filter((u) => u.startsWith('https://'));
      if (imageUrls.length === 0) continue;
      items.push({
        externalId: String(p.id),
        name: p.title,
        description: p.description,
        price: retailRound(p.price * USD_TO_INR),
        imageUrls,
        rating: Math.round(Math.min(5, Math.max(0, p.rating)) * 10) / 10,
        ratingCount: Array.isArray(p.reviews) ? p.reviews.length * 37 : 24,
        tags: p.tags ?? [],
        brand: p.brand ?? '',
        hints: `${p.title} ${category === 'tops' ? 'top' : 'dress'} ${(p.tags ?? []).join(' ')}`,
      });
    }
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Platzi Fake Store (public, user-editable: filter junk carefully)    */
/* ------------------------------------------------------------------ */

interface PlatziProduct {
  id: number;
  title: string;
  price: number;
  description: string;
  images?: string[];
  category?: { name?: string };
}

function cleanPlatziImage(raw: string): string {
  // Some entries are stringified arrays like '["https://..."]'.
  return raw.replace(/^\[?"?/, '').replace(/"?\]?$/, '').trim();
}

export async function fetchPlatzi(): Promise<ExternalItem[]> {
  const data = await safeFetchJson<PlatziProduct[]>('https://api.escuelajs.co/api/v1/products?categoryId=1&offset=0&limit=60');
  const items: ExternalItem[] = [];
  for (const p of Array.isArray(data) ? data : []) {
    const title = String(p.title ?? '').trim();
    if (title.length < 4 || title.length > 90 || !/[a-z]{3}/i.test(title)) continue;
    const imageUrls = (p.images ?? []).map(cleanPlatziImage).filter((u) => /^https:\/\/\S+\.(jpe?g|png|webp)(\?\S*)?$/i.test(u));
    if (imageUrls.length === 0 || !Number.isFinite(p.price) || p.price <= 0) continue;
    items.push({
      externalId: String(p.id),
      name: title,
      description: String(p.description ?? '').slice(0, 600),
      price: retailRound(p.price * USD_TO_INR * 0.6),
      imageUrls,
      rating: 4.1,
      ratingCount: 12,
      tags: [],
      brand: '',
      hints: `${title} ${p.category?.name ?? ''}`,
    });
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Custom JSON feed (array, or { products: [...] } / { items: [...] }) */
/* ------------------------------------------------------------------ */

type FeedRecord = Record<string, unknown>;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
}

export async function fetchFeed(url: string): Promise<ExternalItem[]> {
  const data = await safeFetchJson<unknown>(url);
  const list: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray((data as FeedRecord)?.products)
      ? ((data as FeedRecord).products as unknown[])
      : Array.isArray((data as FeedRecord)?.items)
        ? ((data as FeedRecord).items as unknown[])
        : [];
  const items: ExternalItem[] = [];
  list.slice(0, 80).forEach((entry, index) => {
    if (typeof entry !== 'object' || entry === null) return;
    const r = entry as FeedRecord;
    const name = str(r.name) || str(r.title);
    const images = [
      str(r.image),
      str(r.imageUrl),
      str(r.thumbnail),
      ...(Array.isArray(r.images) ? (r.images as unknown[]).map(str) : []),
    ].filter((u) => u.startsWith('https://'));
    const price = Number(r.price ?? r.priceInr ?? r.mrp);
    if (!name || images.length === 0 || !Number.isFinite(price) || price <= 0) return;
    const currency = str(r.currency).toUpperCase();
    items.push({
      externalId: str(r.id) || str(r.sku) || `${index}-${name}`.slice(0, 60),
      name: name.slice(0, 110),
      description: str(r.description).slice(0, 800),
      price: retailRound(currency === 'USD' ? price * USD_TO_INR : price),
      imageUrls: images,
      rating: Math.min(5, Math.max(0, Number(r.rating) || 4.2)),
      ratingCount: Math.max(0, Number(r.ratingCount ?? r.reviews) || 8),
      tags: Array.isArray(r.tags) ? (r.tags as unknown[]).map(str).filter(Boolean) : [],
      brand: str(r.brand),
      hints: `${name} ${str(r.category)} ${str(r.type)} ${str(r.occasion)}`,
    });
  });
  return items;
}
