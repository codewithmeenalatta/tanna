import type { Types } from 'mongoose';
import { SIZES } from '../../config/catalog';
import { Dress } from '../../models/Dress';
import { SyncRun } from '../../models/misc';
import { ApiError } from '../../utils/ApiError';
import { safeFetchImage } from '../../utils/safeFetch';
import { slugify } from '../../utils/text';
import { DEFAULT_ANCHORS, renderGarmentPng, shade } from '../garmentArt';
import { estimateGarmentColour, nearestColourName } from '../imaging';
import { savePng, saveWebp } from '../storage';
import { classifyFit, classifyOccasions, classifyPattern, classifyStyle, classifyType } from './classify';
import { fetchDummyJson, fetchFeed, fetchPlatzi, type ExternalItem, type SyncSource } from './sources';

export interface SyncOptions {
  source: SyncSource;
  feedUrl?: string;
  publish: boolean;
  startedBy: Types.ObjectId | null;
}

async function runPool<T>(items: T[], size: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await worker(item);
    }
  });
  await Promise.all(lanes);
}

function defaultStock(seed: number): { size: (typeof SIZES)[number]; stock: number }[] {
  return SIZES.map((size, i) => ({ size, stock: ((seed * 7 + i * 5) % 14) + (i === 0 || i === 5 ? 2 : 6) }));
}

async function importItem(item: ExternalItem, source: SyncSource, publish: boolean, by: Types.ObjectId | null): Promise<'created' | 'updated'> {
  const existing = await Dress.findOne({ 'source.provider': source, 'source.externalId': item.externalId });
  if (existing) {
    existing.price = item.price;
    existing.mrp = Math.max(existing.mrp, item.price);
    existing.rating = { average: item.rating, count: Math.max(existing.rating.count, item.ratingCount) };
    existing.source.syncedAt = new Date();
    await existing.save();
    return 'updated';
  }

  const imageBuffer = await safeFetchImage(item.imageUrls[0], { timeoutMs: 20_000 });
  const slug = `${source}-${slugify(item.name)}-${slugify(item.externalId)}`.slice(0, 88);
  const photo = await saveWebp(imageBuffer, 'catalog', { name: slug, maxWidth: 1000 });
  const colourHex = await estimateGarmentColour(imageBuffer);

  const type = classifyType(item.hints);
  const style = classifyStyle(type, item.hints);
  const pattern = classifyPattern(`${item.hints} ${item.description}`);
  const palette = { base: colourHex, trim: shade(colourHex, -0.35), accent: shade(colourHex, 0.35), pattern };
  const layer = await savePng(await renderGarmentPng(type, palette), 'layers', `${slug}-layer`);
  const seed = Number.parseInt(item.externalId, 10) || item.name.length;

  await Dress.create({
    slug,
    name: item.name,
    description: item.description,
    style,
    type,
    occasions: classifyOccasions(type, `${item.hints} ${item.description}`),
    price: item.price,
    mrp: Math.round(item.price * 1.25),
    images: [{ url: photo.url, alt: item.name, credit: `${source === 'dummyjson' ? 'DummyJSON' : source === 'platzi' ? 'Platzi Fake Store' : 'Partner feed'}` }],
    color: { name: nearestColourName(colourHex), hex: colourHex },
    fabric: '',
    care: 'Gentle machine wash cold or dry clean.',
    fit: classifyFit(`${item.hints} ${item.description}`),
    sizes: defaultStock(seed),
    rating: { average: item.rating, count: item.ratingCount },
    tags: [...item.tags, item.brand].filter(Boolean).slice(0, 8),
    tryOn: {
      layerUrl: layer.url,
      layerGenerated: true,
      aiGarmentUrl: photo.url,
      palette,
      anchors: { ...DEFAULT_ANCHORS },
      defaults: { scale: 1, offsetY: 0 },
    },
    status: publish ? 'published' : 'draft',
    isFeatured: false,
    source: { provider: source, externalId: item.externalId, syncedAt: new Date() },
    createdBy: by,
  });
  return 'created';
}

type SyncRunDocument = InstanceType<typeof SyncRun>;

async function processRun(run: SyncRunDocument, options: SyncOptions): Promise<void> {
  try {
    let items: ExternalItem[];
    if (options.source === 'dummyjson') items = await fetchDummyJson();
    else if (options.source === 'platzi') items = await fetchPlatzi();
    else items = await fetchFeed(options.feedUrl ?? '');

    run.fetched = items.length;
    await run.save();
    await runPool(items.slice(0, 40), 4, async (item) => {
      try {
        const outcome = await importItem(item, options.source, options.publish, options.startedBy);
        if (outcome === 'created') run.created += 1;
        else run.updated += 1;
      } catch (err) {
        run.skipped += 1;
        if (run.errors.length < 15) run.errors.push(`${item.name.slice(0, 40)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
    run.status = 'done';
  } catch (err) {
    run.status = 'failed';
    run.errors.push(err instanceof Error ? err.message : String(err));
  }
  run.finishedAt = new Date();
  await run.save();
}

/** Starts an import and returns the run straight away; poll it with SyncRun.findById. */
export async function startCatalogSync(options: SyncOptions): Promise<SyncRunDocument> {
  const busy = await SyncRun.exists({ status: 'running', createdAt: { $gte: new Date(Date.now() - 10 * 60_000) } });
  if (busy) throw new ApiError(409, 'An import is already running. Wait for it to finish.');
  const run = await SyncRun.create({
    source: options.source,
    feedUrl: options.feedUrl ?? '',
    publish: options.publish,
    startedBy: options.startedBy,
  });
  void processRun(run, options).catch((err: unknown) => console.error('[sync] run crashed:', err));
  return run;
}

/** Runs an import to the end (used by tests and scripts). */
export async function runCatalogSync(options: SyncOptions): Promise<SyncRunDocument> {
  const run = await SyncRun.create({
    source: options.source,
    feedUrl: options.feedUrl ?? '',
    publish: options.publish,
    startedBy: options.startedBy,
  });
  await processRun(run, options);
  return run;
}
