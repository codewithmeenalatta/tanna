import type { Request, Response } from 'express';
import type { FilterQuery, SortOrder } from 'mongoose';
import type { z } from 'zod';
import { queryOf } from '../middlewares/validate';
import { Dress, type IDress } from '../models/Dress';
import { User } from '../models/User';
import { recommendSize } from '../services/sizeFinder';
import { DRESS_CARD_FIELDS } from '../services/views';
import { ApiError } from '../utils/ApiError';
import { ok } from '../utils/respond';
import { escapeRegex } from '../utils/text';
import type { dressListQuery, sizeFinderSchema } from '../validators/schemas';

const SORTS: Record<string, Record<string, SortOrder>> = {
  featured: { isFeatured: -1, 'rating.count': -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
  'price-asc': { price: 1, _id: 1 },
  'price-desc': { price: -1, _id: 1 },
  rating: { 'rating.average': -1, 'rating.count': -1, _id: 1 },
  popular: { 'stats.tryOns': -1, 'rating.count': -1, _id: 1 },
};

export async function listDresses(_req: Request, res: Response) {
  const q = queryOf<typeof dressListQuery>(res);
  const filter: FilterQuery<IDress> = { status: 'published' };
  if (q.style) filter.style = q.style;
  if (q.occasion?.length) filter.occasions = { $in: q.occasion };
  if (q.type?.length) filter.type = { $in: q.type };
  if (q.size?.length) filter.sizes = { $elemMatch: { size: { $in: q.size }, stock: { $gt: 0 } } };
  if (q.color) filter['color.name'] = new RegExp(`^${escapeRegex(q.color)}$`, 'i');
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.price = { ...(q.minPrice !== undefined ? { $gte: q.minPrice } : {}), ...(q.maxPrice !== undefined ? { $lte: q.maxPrice } : {}) };
  }
  if (q.featured === 'true') filter.isFeatured = true;
  if (q.exclude) filter.slug = { $ne: q.exclude };
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ name: rx }, { tags: rx }, { fabric: rx }, { type: rx }, { 'color.name': rx }, { description: rx }];
  }

  const [items, total] = await Promise.all([
    Dress.find(filter)
      .select(DRESS_CARD_FIELDS)
      .sort(SORTS[q.sort])
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    Dress.countDocuments(filter),
  ]);
  return ok(res, { items, total, page: q.page, pages: Math.max(1, Math.ceil(total / q.limit)) });
}

/** Counts and ranges for the shop filters. */
export async function catalogMeta(_req: Request, res: Response) {
  const [facets] = await Dress.aggregate<{
    styles: { _id: string; count: number }[];
    occasions: { _id: string; count: number }[];
    types: { _id: string; count: number }[];
    colours: { _id: string; hex: string; count: number }[];
    price: { min: number; max: number }[];
    total: { n: number }[];
  }>([
    { $match: { status: 'published' } },
    {
      $facet: {
        styles: [{ $group: { _id: '$style', count: { $sum: 1 } } }],
        occasions: [{ $unwind: '$occasions' }, { $group: { _id: '$occasions', count: { $sum: 1 } } }],
        types: [{ $group: { _id: '$type', count: { $sum: 1 } } }],
        colours: [{ $group: { _id: '$color.name', hex: { $first: '$color.hex' }, count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 18 }],
        price: [{ $group: { _id: null, min: { $min: '$price' }, max: { $max: '$price' } } }],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const toMap = (rows: { _id: string; count: number }[]) => Object.fromEntries(rows.map((r) => [r._id, r.count]));
  return ok(res, {
    total: facets?.total[0]?.n ?? 0,
    styles: toMap(facets?.styles ?? []),
    occasions: toMap(facets?.occasions ?? []),
    types: toMap(facets?.types ?? []),
    colours: (facets?.colours ?? []).map((c) => ({ name: c._id, hex: c.hex, count: c.count })),
    price: { min: facets?.price[0]?.min ?? 0, max: facets?.price[0]?.max ?? 0 },
  });
}

export async function getDress(req: Request, res: Response) {
  const slug = String(req.params.slug ?? '');
  const dress = await Dress.findOne({ slug, status: 'published' }).select('-createdBy -__v').lean();
  if (!dress) throw ApiError.notFound('This outfit is not in the collection any more.');
  const related = await Dress.find({
    status: 'published',
    _id: { $ne: dress._id },
    $or: [{ type: dress.type }, { style: dress.style, occasions: { $in: dress.occasions } }],
  })
    .select(DRESS_CARD_FIELDS)
    .sort({ 'rating.count': -1 })
    .limit(16)
    .lean();
  // Same type first, then the rest of the style.
  related.sort((a, b) => Number(b.type === dress.type) - Number(a.type === dress.type));
  return ok(res, { dress, related: related.slice(0, 8) });
}

export async function sizeFinder(req: Request, res: Response) {
  const body = req.body as z.infer<typeof sizeFinderSchema>;
  const dress = body.dressId ? await Dress.findById(body.dressId).select('fit sizes name').lean() : null;
  const recommendation = recommendSize({ ...body, garmentFit: dress?.fit });

  if (body.save && req.user) {
    await User.updateOne(
      { _id: req.user._id },
      {
        $set: {
          'measurements.heightCm': body.heightCm,
          'measurements.weightKg': body.weightKg,
          'measurements.bustCm': body.bustCm ?? null,
          'measurements.waistCm': body.waistCm ?? null,
          'measurements.hipCm': body.hipCm ?? null,
          'measurements.fitPreference': body.fitPreference,
          'measurements.suggestedSize': recommendation.size,
        },
      },
    );
  }

  const stock = dress ? Object.fromEntries(dress.sizes.map((s) => [s.size, s.stock])) : null;
  return ok(res, { ...recommendation, stock, saved: Boolean(body.save && req.user) });
}
