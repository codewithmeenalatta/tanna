import type { Request, Response } from 'express';
import { isValidObjectId, type FilterQuery } from 'mongoose';
import sharp from 'sharp';
import { z } from 'zod';
import { currentUser } from '../middlewares/auth';
import { queryOf } from '../middlewares/validate';
import { Dress, type DressDocument, type IDress } from '../models/Dress';
import { SyncRun } from '../models/misc';
import { Order } from '../models/Order';
import { startCatalogSync } from '../services/catalog/sync';
import { SYNC_SOURCES } from '../services/catalog/sources';
import { DEFAULT_ANCHORS, LAYER_HEIGHT, LAYER_WIDTH, renderGarmentPng, shade } from '../services/garmentArt';
import { removeUpload, savePng, saveWebp } from '../services/storage';
import { ApiError } from '../utils/ApiError';
import { created, ok } from '../utils/respond';
import { escapeRegex, randomId, slugify } from '../utils/text';
import { adminDressListQuery, adminDressSchema, syncSchema } from '../validators/schemas';

type DressInput = z.infer<typeof adminDressSchema>;
type UploadedFiles = Record<string, Express.Multer.File[] | undefined>;

/* ------------------------------- Dresses ----------------------------- */

export async function adminListDresses(_req: Request, res: Response) {
  const q = queryOf<typeof adminDressListQuery>(res);
  const filter: FilterQuery<IDress> = {};
  if (q.status) filter.status = q.status;
  if (q.style) filter.style = q.style;
  if (q.source) filter['source.provider'] = q.source;
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ name: rx }, { slug: rx }, { type: rx }, { tags: rx }];
  }
  const [items, total, counts] = await Promise.all([
    Dress.find(filter)
      .select('slug name style type price mrp images color sizes status isFeatured source stats tryOn.layerUrl rating updatedAt')
      .sort({ updatedAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    Dress.countDocuments(filter),
    Dress.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  return ok(res, {
    items,
    total,
    page: q.page,
    pages: Math.max(1, Math.ceil(total / q.limit)),
    counts: Object.fromEntries(counts.map((c) => [c._id, c.count])),
  });
}

export async function adminGetDress(req: Request, res: Response) {
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Product not found.');
  const dress = await Dress.findById(id).lean();
  if (!dress) throw ApiError.notFound('Product not found.');
  return ok(res, dress);
}

/** Multipart bodies carry the product as JSON in a "data" field next to the image files. */
function parseDressBody(req: Request): DressInput {
  const raw = (req.body as Record<string, unknown> | undefined)?.data;
  let json: unknown;
  try {
    json = typeof raw === 'string' ? JSON.parse(raw) : req.body;
  } catch {
    throw ApiError.badRequest('The product form could not be read.');
  }
  return adminDressSchema.parse(json);
}

async function uniqueSlug(base: string, excludeId?: string): Promise<string> {
  const root = slugify(base).slice(0, 80) || `dress-${randomId(3)}`;
  let candidate = root;
  for (let n = 2; await Dress.exists({ slug: candidate, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }); n += 1) {
    candidate = `${root}-${n}`;
  }
  return candidate;
}

async function saveProductImages(files: Express.Multer.File[] | undefined, slug: string, alt: string) {
  const images: { url: string; alt: string; credit: string }[] = [];
  for (const file of files ?? []) {
    try {
      const saved = await saveWebp(file.buffer, 'dresses', { name: `${slug}-${randomId(3)}`, maxWidth: 1200 });
      images.push({ url: saved.url, alt, credit: '' });
    } catch {
      throw ApiError.badRequest(`"${file.originalname}" could not be read as an image.`);
    }
  }
  return images;
}

/** An uploaded cut-out is fitted onto the standard 600 x 1000 transparent canvas. */
async function saveUploadedLayer(file: Express.Multer.File, slug: string): Promise<string> {
  try {
    const fitted = await sharp(file.buffer)
      .rotate()
      .ensureAlpha()
      .resize(LAYER_WIDTH, LAYER_HEIGHT, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    return (await savePng(fitted, 'layers', `${slug}-${randomId(3)}`)).url;
  } catch {
    throw ApiError.badRequest('The try-on layer could not be read. Upload a PNG with a transparent background.');
  }
}

async function drawLayer(dress: Pick<IDress, 'type' | 'tryOn'>, slug: string): Promise<string> {
  return (await savePng(await renderGarmentPng(dress.type, dress.tryOn.palette), 'layers', `${slug}-${randomId(3)}`)).url;
}

/**
 * Deletes upload files that nothing references any more. A photo can be shared between products
 * (keepImages accepts any upload URL) and order lines keep a copy of the product photo URL, so a
 * file is only removed once no product and no order uses it.
 */
async function removeUnreferenced(urls: string[]): Promise<void> {
  for (const url of new Set(urls.filter((u) => u.startsWith('/uploads/')))) {
    const [inProduct, inOrder] = await Promise.all([
      Dress.exists({ $or: [{ 'images.url': url }, { 'tryOn.layerUrl': url }, { 'tryOn.aiGarmentUrl': url }] }),
      Order.exists({ 'items.image': url }),
    ]);
    if (!inProduct && !inOrder) await removeUpload(url);
  }
}

function paletteFor(input: DressInput) {
  return input.palette ?? { base: input.color.hex, trim: shade(input.color.hex, -0.35), accent: shade(input.color.hex, 0.35), pattern: 'plain' as const };
}

type ProductImage = { url: string; alt: string; credit: string };

/** Rejects an AI try-on photo that is not one of the product's photos, before anything is saved. */
function checkAiPhoto(choice: DressInput['aiPhoto'], keptUrls: string[], uploadCount: number): void {
  const valid = !choice || ('url' in choice ? keptUrls.includes(choice.url) : choice.upload < uploadCount);
  if (!valid) throw ApiError.badRequest('The AI try-on photo must be one of this product\'s photos.', { aiPhoto: 'Pick one of the photos.' });
}

/**
 * The photo the AI try-on drapes: the admin's choice, else the current photo while the product
 * keeps it, else the main photo.
 */
function pickAiPhoto(choice: DressInput['aiPhoto'], images: ProductImage[], uploaded: ProductImage[], current = ''): string {
  if (choice) return 'url' in choice ? choice.url : uploaded[choice.upload].url;
  return images.some((img) => img.url === current) ? current : images[0].url;
}

function validatePrices(input: DressInput): void {
  if (input.mrp < input.price) throw ApiError.badRequest('MRP cannot be lower than the selling price.', { mrp: 'Must be at least the price.' });
}

export async function adminCreateDress(req: Request, res: Response) {
  const input = parseDressBody(req);
  validatePrices(input);
  if (!input.sizes) throw ApiError.badRequest('Add at least one size.', { sizes: 'Add at least one size.' });
  const files = (req.files ?? {}) as UploadedFiles;
  const slug = await uniqueSlug(input.slug ?? input.name);
  const keptUrls = (input.keepImages ?? []).filter((u) => u.startsWith('https://') || u.startsWith('/uploads/'));
  checkAiPhoto(input.aiPhoto, keptUrls, files.images?.length ?? 0);
  const uploaded = await saveProductImages(files.images, slug, input.name);
  const images = [...keptUrls.map((url) => ({ url, alt: input.name, credit: '' })), ...uploaded];
  if (images.length === 0) throw ApiError.badRequest('Add at least one product photo.', { images: 'Add a photo.' });
  const aiGarmentUrl = pickAiPhoto(input.aiPhoto, images, uploaded);

  const palette = paletteFor(input);
  const layerFile = files.layer?.[0];
  const tryOn = {
    layerUrl: '',
    layerGenerated: !layerFile,
    aiGarmentUrl,
    palette,
    anchors: input.anchors ?? { ...DEFAULT_ANCHORS },
    defaults: { scale: 1, offsetY: 0 },
  };
  tryOn.layerUrl = layerFile ? await saveUploadedLayer(layerFile, slug) : await drawLayer({ type: input.type, tryOn }, slug);

  const dress = await Dress.create({
    ...input,
    slug,
    images,
    tryOn,
    source: { provider: 'admin', externalId: '', syncedAt: null },
    createdBy: currentUser(req)._id,
  });
  return created(res, dress, 'Product created.');
}

export async function adminUpdateDress(req: Request, res: Response) {
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Product not found.');
  const dress: DressDocument | null = await Dress.findById(id);
  if (!dress) throw ApiError.notFound('Product not found.');
  const input = parseDressBody(req);
  validatePrices(input);
  const files = (req.files ?? {}) as UploadedFiles;

  const slug = input.slug && input.slug !== dress.slug ? await uniqueSlug(input.slug, id) : dress.slug;
  const keep = input.keepImages ?? dress.images.map((i) => i.url);
  const kept = dress.images.filter((img) => keep.includes(img.url));
  const removed = dress.images.filter((img) => !keep.includes(img.url));
  checkAiPhoto(input.aiPhoto, kept.map((img) => img.url), files.images?.length ?? 0);
  const uploaded = await saveProductImages(files.images, slug, input.name);
  const images = [...kept.map((i) => ({ url: i.url, alt: i.alt || input.name, credit: i.credit })), ...uploaded];
  if (images.length === 0) throw ApiError.badRequest('Keep or add at least one product photo.', { images: 'Add a photo.' });
  const aiGarmentUrl = pickAiPhoto(input.aiPhoto, images, uploaded, dress.tryOn.aiGarmentUrl);

  const typeChanged = input.type !== dress.type;
  const palette = input.palette ?? dress.tryOn.palette;
  const paletteChanged = JSON.stringify(palette) !== JSON.stringify(dress.tryOn.palette);
  const layerFile = files.layer?.[0];
  const oldLayer = dress.tryOn.layerUrl;

  dress.set({
    name: input.name,
    slug,
    description: input.description,
    style: input.style,
    type: input.type,
    occasions: input.occasions,
    price: input.price,
    mrp: input.mrp,
    color: input.color,
    fabric: input.fabric,
    care: input.care,
    fit: input.fit,
    ...(input.sizes ? { sizes: input.sizes } : {}),
    tags: input.tags,
    status: input.status,
    isFeatured: input.isFeatured,
    images,
    'tryOn.palette': palette,
    'tryOn.aiGarmentUrl': aiGarmentUrl,
  });
  if (input.anchors) dress.set('tryOn.anchors', input.anchors);

  if (layerFile) {
    dress.set({ 'tryOn.layerUrl': await saveUploadedLayer(layerFile, slug), 'tryOn.layerGenerated': false });
  } else if (input.regenerateLayer || (dress.tryOn.layerGenerated && (typeChanged || paletteChanged)) || !oldLayer) {
    dress.set({ 'tryOn.layerUrl': await drawLayer(dress, slug), 'tryOn.layerGenerated': true });
  }
  await dress.save();

  await removeUnreferenced([...removed.map((img) => img.url), ...(dress.tryOn.layerUrl !== oldLayer ? [oldLayer] : [])]);
  return ok(res, dress, 200, 'Product saved.');
}

export async function adminDeleteDress(req: Request, res: Response) {
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Product not found.');
  const dress = await Dress.findById(id);
  if (!dress) throw ApiError.notFound('Product not found.');
  if (await Order.exists({ 'items.dress': dress._id })) {
    throw ApiError.conflict('This product appears in orders, so it cannot be deleted. Archive it instead to hide it from the shop.');
  }
  await dress.deleteOne();
  await removeUnreferenced([...dress.images.map((i) => i.url), dress.tryOn.layerUrl]);
  return ok(res, { id }, 200, 'Product deleted.');
}

/* ----------------------------- Catalog sync -------------------------- */

export async function syncOverview(_req: Request, res: Response) {
  const runs = await SyncRun.find({}).sort({ createdAt: -1 }).limit(12).populate('startedBy', 'name').lean();
  const imported = await Dress.aggregate<{ _id: string; count: number; drafts: number }>([
    { $match: { 'source.provider': { $in: ['dummyjson', 'platzi', 'feed'] } } },
    { $group: { _id: '$source.provider', count: { $sum: 1 }, drafts: { $sum: { $cond: [{ $eq: ['$status', 'draft'] }, 1, 0] } } } },
  ]);
  return ok(res, { sources: SYNC_SOURCES, runs, imported });
}

export async function startSync(req: Request, res: Response) {
  const body = syncSchema.parse(req.body ?? {});
  const run = await startCatalogSync({ ...body, startedBy: currentUser(req)._id });
  return ok(res, run, 202, 'Import started.');
}

export async function getSyncRun(req: Request, res: Response) {
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Import not found.');
  const run = await SyncRun.findById(id).lean();
  if (!run) throw ApiError.notFound('Import not found.');
  return ok(res, run);
}

/** Publishes every draft that came from an import (after the admin has reviewed them). */
export async function publishImported(_req: Request, res: Response) {
  const result = await Dress.updateMany(
    { status: 'draft', 'source.provider': { $in: ['dummyjson', 'platzi', 'feed'] } },
    { $set: { status: 'published' } },
  );
  return ok(res, { published: result.modifiedCount }, 200, `${result.modifiedCount} imported products are now in the shop.`);
}
