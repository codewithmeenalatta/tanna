import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { SIZES, type OrderStatus, type Size } from '../config/catalog';
import { env } from '../config/env';
import { PLANS } from '../config/plans';
import { Dress } from '../models/Dress';
import { CreditTxn, EngineSettings } from '../models/misc';
import { Order } from '../models/Order';
import { TryOnLook } from '../models/TryOnLook';
import { User } from '../models/User';
import { DEFAULT_ANCHORS, renderGarmentPng } from '../services/garmentArt';
import { ensureUploadDirs, savePng, saveWebp } from '../services/storage';
import { safeFetchImage } from '../utils/safeFetch';
import { randomId } from '../utils/text';
import { careFor, pexelsUrl, SEED_DRESSES, type SeedDress } from './catalogData';

/**
 * Demo sign-ins for local development (also listed in README.md).
 * They are created by `npm run seed`, and on first start when the catalog is empty,
 * but never in production unless SEED_DEMO_ACCOUNTS=true is set.
 */
export const DEMO_ACCOUNTS = {
  admin: { name: 'Riya Kapoor', email: 'admin@taana.test', password: 'TaanaAdmin@2026' },
  user: { name: 'Aanya Sharma', email: 'user@taana.test', password: 'TaanaUser@2026' },
} as const;

export interface SeedOptions {
  log?: (line: string) => void;
  /** Re-download product photos even when they are already on disk. */
  refreshPhotos?: boolean;
}

/** Small deterministic random generator so every seed produces the same demo data. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function runPool<T>(items: T[], size: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        await worker(items[index], index);
      }
    }),
  );
}

async function productImages(item: SeedDress, refresh: boolean, log: (l: string) => void) {
  const images: { url: string; alt: string; credit: string }[] = [];
  for (const [n, id] of item.photos.entries()) {
    const name = n === 0 ? item.slug : `${item.slug}-${n + 1}`;
    const local = `/uploads/catalog/${name}.webp`;
    const alt = n === 0 ? `${item.name}, front view` : `${item.name}, alternate view`;
    if (!refresh && (await fileExists(path.join(env.paths.uploadDir, 'catalog', `${name}.webp`)))) {
      images.push({ url: local, alt, credit: 'Pexels' });
      continue;
    }
    try {
      const bytes = await safeFetchImage(pexelsUrl(id), { timeoutMs: 25_000 });
      await saveWebp(bytes, 'catalog', { name, maxWidth: 1000, maxHeight: 1500, quality: 80 });
      images.push({ url: local, alt, credit: 'Pexels' });
    } catch (err) {
      // Offline or blocked: keep the remote photo so the shop still shows something.
      log(`photo for ${item.slug} not downloaded (${err instanceof Error ? err.message : err}); using the remote URL`);
      images.push({ url: pexelsUrl(id), alt, credit: 'Pexels' });
    }
  }
  return images;
}

/**
 * Product photos and try-on layers are files on this server's disk. Hosts like Render start every
 * run on an empty disk, and the seed only runs on an empty catalog, so put back the missing ones.
 */
export async function restoreCatalogFiles(log: (line: string) => void): Promise<void> {
  await runPool(SEED_DRESSES, 4, async (item) => {
    await productImages(item, false, log);
    if (!(await fileExists(path.join(env.paths.uploadDir, 'layers', `${item.slug}-layer.png`)))) {
      await savePng(await renderGarmentPng(item.type, item.palette), 'layers', `${item.slug}-layer`);
    }
  });
}

function stockFor(item: SeedDress, index: number): { size: Size; stock: number }[] {
  const r = rng(index + 11);
  const premium = item.price >= 30000;
  return SIZES.map((size, i) => {
    const edge = i === 0 || i === SIZES.length - 1;
    const base = premium ? 1 + Math.floor(r() * 3) : 4 + Math.floor(r() * 11);
    return { size, stock: edge ? Math.max(premium ? 1 : 2, Math.floor(base / 2)) : base };
  });
}

async function seedCatalog(options: Required<SeedOptions>): Promise<void> {
  const { log } = options;
  let done = 0;
  await runPool(SEED_DRESSES, 4, async (item, index) => {
    const images = await productImages(item, options.refreshPhotos, log);
    const layer = await savePng(await renderGarmentPng(item.type, item.palette), 'layers', `${item.slug}-layer`);
    const fields = {
      name: item.name,
      description: item.description,
      style: item.style,
      type: item.type,
      occasions: item.occasions,
      price: item.price,
      mrp: item.mrp,
      images,
      color: item.color,
      fabric: item.fabric,
      care: careFor(item.fabric),
      fit: item.fit,
      tags: [...(item.tags ?? []), item.color.name.toLowerCase()],
      status: 'published' as const,
      isFeatured: Boolean(item.featured),
      'tryOn.layerUrl': layer.url,
      'tryOn.layerGenerated': true,
      'tryOn.aiGarmentUrl': images[0]?.url ?? '',
      'tryOn.palette': item.palette,
      'tryOn.anchors': { ...DEFAULT_ANCHORS },
      'tryOn.defaults': { scale: 1, offsetY: 0 },
      source: { provider: 'seed', externalId: item.slug, syncedAt: new Date() },
    };
    await Dress.updateOne(
      { slug: item.slug },
      {
        $set: fields,
        // Stock, ratings and counters are only set the first time, so re-seeding keeps live numbers.
        $setOnInsert: {
          slug: item.slug,
          sizes: stockFor(item, index),
          rating: { average: item.rating[0], count: item.rating[1] },
          stats: { tryOns: 0, wishlisted: 0, sold: 0 },
          createdBy: null,
        },
      },
      { upsert: true },
    );
    done += 1;
    if (done % 10 === 0 || done === SEED_DRESSES.length) log(`catalog ${done}/${SEED_DRESSES.length}`);
  });
}

async function upsertAccount(spec: { name: string; email: string; password: string }, role: 'admin' | 'user') {
  const existing = await User.findOne({ email: spec.email });
  if (existing) {
    if (existing.role !== role) {
      existing.role = role;
      await existing.save();
    }
    return existing;
  }
  return User.create({ name: spec.name, email: spec.email, password: await bcrypt.hash(spec.password, 12), role, emailVerified: true });
}

function monthAfter(d: Date): Date {
  const out = new Date(d);
  out.setMonth(out.getMonth() + 1);
  return out;
}

const PROGRESS: OrderStatus[] = ['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'];

/** Demo shoppers, orders and try-on activity so the admin dashboard has something to show. */
async function seedActivity(log: (l: string) => void, demoUserId: Types.ObjectId | null): Promise<void> {
  if ((await Order.estimatedDocumentCount()) > 0) {
    log('orders already exist, so demo activity was skipped');
    return;
  }
  const r = rng(2026);
  const dresses = await Dress.find({ status: 'published' }, 'slug name images price mrp sizes').lean();
  if (dresses.length === 0) return;
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)];

  const shopperNames = ['Meher Kapoor', 'Ishita Rao', 'Kavya Iyer', 'Nandini Das', 'Tara Menon', 'Sana Qureshi', 'Diya Patel', 'Ritika Bose'];
  const cities: [string, string, string][] = [
    ['Pune', 'Maharashtra', '411004'],
    ['Bengaluru', 'Karnataka', '560034'],
    ['Jaipur', 'Rajasthan', '302001'],
    ['Kolkata', 'West Bengal', '700019'],
    ['Kochi', 'Kerala', '682016'],
    ['Lucknow', 'Uttar Pradesh', '226001'],
    ['Ahmedabad', 'Gujarat', '380009'],
    ['New Delhi', 'Delhi', '110024'],
  ];
  const unusable = await bcrypt.hash(randomId(16), 10);
  const now = Date.now();

  const shoppers = await User.insertMany(
    shopperNames.map((name, i) => {
      const created = new Date(now - (20 + Math.floor(r() * 70)) * 86_400_000);
      const plan = i === 1 || i === 4 ? 'pro' : i === 6 ? 'studio' : 'free';
      return {
        name,
        email: `${name.split(' ')[0].toLowerCase()}.demo@taana.test`,
        password: unusable,
        role: 'user',
        isActive: true,
        emailVerified: true,
        createdAt: created,
        lastLoginAt: new Date(now - Math.floor(r() * 6) * 86_400_000),
        subscription: { plan, status: 'active', startedAt: created, renewsAt: monthAfter(new Date()) },
        credits: { allowance: PLANS[plan].tryOnCredits, used: Math.floor(r() * 8), bonus: 0, periodStart: new Date(), periodEnd: monthAfter(new Date()) },
      };
    }),
  );

  const buyers = demoUserId ? [...shoppers.map((s) => s._id), demoUserId] : shoppers.map((s) => s._id);
  const orders = [];
  for (let n = 0; n < 34; n += 1) {
    const daysAgo = Math.floor(r() ** 1.4 * 60);
    const created = new Date(now - daysAgo * 86_400_000 - Math.floor(r() * 36_000_000));
    const userIndex = Math.floor(r() * buyers.length);
    const [city, state, pincode] = cities[userIndex % cities.length];
    const lines = 1 + (r() > 0.7 ? 1 : 0);
    const items = Array.from({ length: lines }, () => {
      const d = pick(dresses);
      return {
        dress: d._id,
        slug: d.slug,
        name: d.name,
        image: d.images[0]?.url ?? '',
        size: pick(['S', 'M', 'M', 'L', 'XL'] as const),
        qty: 1,
        unitPrice: d.price,
        mrp: d.mrp,
      };
    });
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
    const shipping = subtotal >= 1999 ? 0 : 99;
    const steps = daysAgo > 7 ? 5 : Math.min(5, Math.floor(daysAgo / 1.5));
    const cancelled = r() < 0.08;
    const timeline = PROGRESS.slice(0, steps + 1).map((status, k) => ({
      status,
      at: new Date(created.getTime() + k * 22 * 3_600_000),
      note: k === 0 ? 'Order placed.' : '',
    }));
    if (cancelled) timeline.splice(1, timeline.length, { status: 'cancelled', at: new Date(created.getTime() + 6 * 3_600_000), note: 'Cancelled by customer.' });
    const status = timeline[timeline.length - 1].status;
    const method = pick(['upi', 'upi', 'card', 'cod'] as const);
    const ymd = created.toISOString().slice(2, 10).replace(/-/g, '');
    orders.push({
      number: `TA${ymd}-${String(10000 + n * 731).slice(-5)}`,
      user: buyers[userIndex],
      items,
      address: {
        fullName: userIndex < shopperNames.length ? shopperNames[userIndex] : DEMO_ACCOUNTS.user.name,
        phone: `98${String(20000000 + Math.floor(r() * 79999999)).padStart(8, '0')}`,
        line1: `${12 + Math.floor(r() * 180)}, ${pick(['Lotus Residency', 'Palm Grove', 'Shanti Nagar', 'Green Park', 'Sai Krupa Apartments'])}`,
        line2: '',
        city,
        state,
        pincode,
      },
      subtotal,
      shipping,
      discount: 0,
      total: subtotal + shipping,
      payment: {
        method,
        status: cancelled ? (method === 'cod' ? 'pending' : 'refunded') : method === 'cod' && status !== 'delivered' ? 'pending' : 'paid',
        reference: method === 'cod' ? '' : `TEST-${method.toUpperCase()}-${randomId(4).toUpperCase()}`,
      },
      status,
      timeline,
      expectedBy: new Date(created.getTime() + 5 * 86_400_000),
      createdAt: created,
    });
  }
  await Order.insertMany(orders);

  // Live and photo try-on activity over the last 30 days (no images are stored for these).
  const looks = [];
  const tryCounts = new Map<string, number>();
  for (let n = 0; n < 420; n += 1) {
    const d = dresses[Math.floor(r() ** 1.8 * dresses.length)];
    const daysAgo = Math.floor(r() * 30);
    const photo = r() < 0.28;
    looks.push({
      user: r() < 0.6 ? pick(buyers) : null,
      dress: d._id,
      mode: photo ? 'photo' : 'live',
      engine: photo ? 'smartfit' : 'camera',
      status: 'done',
      durationMs: photo ? 1400 + Math.floor(r() * 2600) : 0,
      creditsCharged: photo ? 1 : 0,
      createdAt: new Date(now - daysAgo * 86_400_000 - Math.floor(r() * 80_000_000)),
    });
    tryCounts.set(String(d._id), (tryCounts.get(String(d._id)) ?? 0) + 1);
  }
  await TryOnLook.insertMany(looks);
  await Dress.bulkWrite(
    [...tryCounts].map(([id, count]) => ({ updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $inc: { 'stats.tryOns': count } } } })),
  );
  await Promise.all(
    orders.flatMap((o) =>
      o.status === 'cancelled' ? [] : o.items.map((i) => Dress.updateOne({ _id: i.dress }, { $inc: { 'stats.sold': i.qty } })),
    ),
  );
  log(`demo activity: ${shoppers.length} shoppers, ${orders.length} orders, ${looks.length} try-ons`);
}

async function prepareDemoUser(userId: Types.ObjectId): Promise<void> {
  const user = await User.findById(userId);
  if (!user || user.addresses.length > 0) return;
  const picks = await Dress.find({ slug: { $in: ['ivory-chikankari-kurta-set', 'burgundy-satin-wrap-maxi', 'basant-teal-lehenga', 'noir-tailored-blazer'] } }, '_id').lean();
  user.phone = '9823012345';
  user.measurements = { heightCm: 163, weightKg: 56, bustCm: 86, waistCm: 70, hipCm: 94, fitPreference: 'regular', suggestedSize: 'S' };
  user.addresses.push({
    label: 'Home',
    fullName: user.name,
    phone: '9823012345',
    line1: 'Flat 302, Lotus Residency, Prabhat Road',
    line2: 'Near Deccan Gymkhana',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411004',
    isDefault: true,
  } as (typeof user.addresses)[number]);
  user.wishlist = picks.map((p) => p._id as Types.ObjectId);
  await user.save();
  await CreditTxn.create({ user: user._id, kind: 'reset', amount: user.credits.allowance, reason: 'Free plan started' });
}

export async function runSeed(options: SeedOptions = {}): Promise<void> {
  const opts: Required<SeedOptions> = { log: options.log ?? ((l) => console.log(l)), refreshPhotos: options.refreshPhotos ?? false };
  const started = Date.now();
  await ensureUploadDirs();

  await EngineSettings.updateOne({ key: 'global' }, { $setOnInsert: { key: 'global', mode: 'auto' } }, { upsert: true });
  await seedCatalog(opts);

  const includeDemoAccounts = !env.isProduction || process.env.SEED_DEMO_ACCOUNTS === 'true';
  let demoUserId: Types.ObjectId | null = null;
  if (includeDemoAccounts) {
    const admin = await upsertAccount(DEMO_ACCOUNTS.admin, 'admin');
    if (admin.subscription.plan === 'free') {
      await User.updateOne(
        { _id: admin._id },
        { $set: { 'subscription.plan': 'studio', 'credits.allowance': PLANS.studio.tryOnCredits } },
      );
    }
    const user = await upsertAccount(DEMO_ACCOUNTS.user, 'user');
    demoUserId = user._id;
    await prepareDemoUser(user._id);
    opts.log(`demo accounts ready: ${DEMO_ACCOUNTS.admin.email} (admin), ${DEMO_ACCOUNTS.user.email} (shopper); passwords are in README.md`);
  }
  await seedActivity(opts.log, demoUserId);
  opts.log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
}
