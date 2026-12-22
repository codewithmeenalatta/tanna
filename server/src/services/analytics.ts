import { Dress } from '../models/Dress';
import { Order } from '../models/Order';
import { TryOnLook } from '../models/TryOnLook';
import { User } from '../models/User';

const TZ = 'Asia/Kolkata';
/** A size with this many pieces or fewer shows in the low-stock alerts. */
export const LOW_STOCK = 3;

function dayKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function lastDays(days: number): string[] {
  const out: string[] = [];
  const now = Date.now();
  for (let i = days - 1; i >= 0; i -= 1) out.push(dayKey(new Date(now - i * 86_400_000)));
  return out;
}

export async function analyticsOverview(days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const prevSince = new Date(Date.now() - 2 * days * 86_400_000);
  const revenueMatch = { createdAt: { $gte: since }, status: { $ne: 'cancelled' } };

  const [
    totalUsers,
    newUsers,
    tryOns,
    tryOnsPrev,
    revenueAgg,
    revenuePrevAgg,
    activePaid,
    tryOnsByDay,
    revenueByDay,
    engineMix,
    topTried,
    ordersByStatus,
    planMix,
    recentOrders,
    catalogCounts,
    paymentSplit,
    tryOnOutcomes,
    tryOnUsers,
    topSelling,
    lowStock,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ createdAt: { $gte: since } }),
    TryOnLook.countDocuments({ createdAt: { $gte: since }, status: { $ne: 'failed' } }),
    TryOnLook.countDocuments({ createdAt: { $gte: prevSince, $lt: since }, status: { $ne: 'failed' } }),
    Order.aggregate<{ revenue: number; orders: number }>([
      { $match: revenueMatch },
      { $group: { _id: null, revenue: { $sum: '$total' }, orders: { $sum: 1 } } },
    ]),
    Order.aggregate<{ revenue: number; orders: number }>([
      { $match: { createdAt: { $gte: prevSince, $lt: since }, status: { $ne: 'cancelled' } } },
      { $group: { _id: null, revenue: { $sum: '$total' }, orders: { $sum: 1 } } },
    ]),
    User.countDocuments({ 'subscription.plan': { $in: ['pro', 'studio'] } }),
    TryOnLook.aggregate<{ _id: { day: string; mode: string }; count: number }>([
      { $match: { createdAt: { $gte: since }, status: { $ne: 'failed' } } },
      { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, mode: '$mode' }, count: { $sum: 1 } } },
    ]),
    Order.aggregate<{ _id: string; revenue: number; orders: number }>([
      { $match: revenueMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, revenue: { $sum: '$total' }, orders: { $sum: 1 } } },
    ]),
    TryOnLook.aggregate<{ _id: string; count: number }>([
      { $match: { createdAt: { $gte: since }, status: 'done' } },
      { $group: { _id: '$engine', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    TryOnLook.aggregate<{ _id: unknown; tries: number }>([
      { $match: { createdAt: { $gte: since }, status: { $ne: 'failed' } } },
      { $group: { _id: '$dress', tries: { $sum: 1 } } },
      { $sort: { tries: -1 } },
      { $limit: 8 },
    ]),
    Order.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$subscription.plan', count: { $sum: 1 } } }]),
    Order.find({}).sort({ createdAt: -1 }).limit(6).populate('user', 'name email').lean(),
    Dress.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.aggregate<{ _id: 'cod' | 'online'; revenue: number; orders: number }>([
      { $match: revenueMatch },
      { $group: { _id: { $cond: [{ $eq: ['$payment.method', 'cod'] }, 'cod', 'online'] }, revenue: { $sum: '$total' }, orders: { $sum: 1 } } },
    ]),
    TryOnLook.aggregate<{ _id: string; count: number }>([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    TryOnLook.aggregate<{ users: number }>([
      { $match: { createdAt: { $gte: since }, status: 'done', user: { $ne: null } } },
      { $group: { _id: '$user' } },
      { $count: 'users' },
    ]),
    Order.aggregate<{ _id: unknown; name: string; slug: string; image: string; sold: number; revenue: number }>([
      { $match: revenueMatch },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.dress',
          name: { $first: '$items.name' },
          slug: { $first: '$items.slug' },
          image: { $first: '$items.image' },
          sold: { $sum: '$items.qty' },
          revenue: { $sum: { $multiply: ['$items.qty', '$items.unitPrice'] } },
        },
      },
      { $sort: { sold: -1, revenue: -1 } },
      { $limit: 5 },
    ]),
    Dress.aggregate<{ _id: unknown; name: string; slug: string; image?: string; sizes: { size: string; stock: number }[] }>([
      { $match: { status: 'published', 'sizes.stock': { $lte: LOW_STOCK } } },
      {
        $project: {
          name: 1,
          slug: 1,
          image: { $arrayElemAt: ['$images.url', 0] },
          sizes: { $filter: { input: '$sizes', cond: { $lte: ['$$this.stock', LOW_STOCK] } } },
        },
      },
      { $addFields: { minStock: { $min: '$sizes.stock' } } },
      { $sort: { minStock: 1, name: 1 } },
      { $limit: 8 },
    ]),
  ]);

  const dressIds = topTried.map((t) => t._id);
  const dresses = await Dress.find({ _id: { $in: dressIds } }, { name: 1, slug: 1, images: { $slice: 1 }, price: 1, type: 1 }).lean();
  const byId = new Map(dresses.map((d) => [String(d._id), d]));

  const days_ = lastDays(days);
  const tryMap = new Map<string, { photo: number; live: number }>();
  for (const row of tryOnsByDay) {
    const entry = tryMap.get(row._id.day) ?? { photo: 0, live: 0 };
    if (row._id.mode === 'photo') entry.photo += row.count;
    else entry.live += row.count;
    tryMap.set(row._id.day, entry);
  }
  const revMap = new Map(revenueByDay.map((r) => [r._id, r]));

  const revenue = revenueAgg[0]?.revenue ?? 0;
  const orders = revenueAgg[0]?.orders ?? 0;
  const split = (key: 'cod' | 'online') => {
    const row = paymentSplit.find((p) => p._id === key);
    return { revenue: row?.revenue ?? 0, orders: row?.orders ?? 0 };
  };
  const outcome = (status: string) => tryOnOutcomes.find((o) => o._id === status)?.count ?? 0;
  const [done, failed] = [outcome('done'), outcome('failed')];

  return {
    rangeDays: days,
    totals: {
      users: totalUsers,
      newUsers,
      tryOns,
      tryOnsPrev,
      orders,
      ordersPrev: revenuePrevAgg[0]?.orders ?? 0,
      revenue,
      revenuePrev: revenuePrevAgg[0]?.revenue ?? 0,
      avgOrderValue: orders > 0 ? Math.round(revenue / orders) : 0,
      activePaidPlans: activePaid,
    },
    series: days_.map((day) => ({
      day,
      photo: tryMap.get(day)?.photo ?? 0,
      live: tryMap.get(day)?.live ?? 0,
      revenue: revMap.get(day)?.revenue ?? 0,
      orders: revMap.get(day)?.orders ?? 0,
    })),
    engineMix: engineMix.map((e) => ({ engine: e._id, count: e.count })),
    topTried: topTried
      .map((t) => {
        const d = byId.get(String(t._id));
        return d ? { id: String(d._id), name: d.name, slug: d.slug, image: d.images?.[0]?.url ?? '', price: d.price, type: d.type, tries: t.tries } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    ordersByStatus: ordersByStatus.map((o) => ({ status: o._id, count: o.count })),
    planMix: planMix.map((p) => ({ plan: p._id, count: p.count })),
    catalog: catalogCounts.map((c) => ({ status: c._id, count: c.count })),
    recentOrders,
    payments: { cod: split('cod'), online: split('online') },
    /** Finished try-ons against failed ones; still-running ones count in neither. */
    tryOnHealth: { done, failed, successRate: done + failed ? Math.round((done / (done + failed)) * 100) : null, activeUsers: tryOnUsers[0]?.users ?? 0 },
    topSelling: topSelling.map(({ _id, ...p }) => ({ id: String(_id), ...p })),
    lowStock: lowStock.map((d) => ({ id: String(d._id), name: d.name, slug: d.slug, image: d.image ?? '', sizes: d.sizes })),
    lowStockThreshold: LOW_STOCK,
  };
}
