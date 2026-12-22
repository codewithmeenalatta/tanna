import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { isValidObjectId, type FilterQuery } from 'mongoose';
import sharp from 'sharp';
import type { z } from 'zod';
import { idmCategory } from '../config/catalog';
import { currentUser } from '../middlewares/auth';
import { queryOf } from '../middlewares/validate';
import { Dress } from '../models/Dress';
import { TryOnLook, type ITryOnLook } from '../models/TryOnLook';
import { User } from '../models/User';
import { creditSummary, logCredit, refreshCreditPeriod, releaseCredit, reserveCredit, type CreditSource } from '../services/credits';
import { removeUpload, saveJpeg, writeUpload } from '../services/storage';
import { cropPersonForAi, currentPhotoEngine, engineStatus, runPhotoTryOn } from '../services/tryon/engine';
import { failStaleLook, STALE_AFTER_MS, startPhotoJob } from '../services/tryon/jobs';
import { parseAdjustments, parsePose } from '../services/tryon/fit';
import { ApiError } from '../utils/ApiError';
import { created, ok } from '../utils/respond';
import { randomId } from '../utils/text';
import type { lookListQuery, lookUpdateSchema, trackSchema } from '../validators/schemas';

const LOOK_DRESS_FIELDS = 'name slug images price mrp type style color';

/** Public: which engine photo try-ons use right now (the studio shows it as a badge). */
export async function engineInfo(_req: Request, res: Response) {
  const status = await engineStatus();
  return ok(res, { effective: status.effective, ai: status.effective !== 'smartfit' });
}

async function findTryableDress(id: unknown, isAdmin: boolean) {
  if (typeof id !== 'string' || !isValidObjectId(id)) throw ApiError.badRequest('Choose an outfit first.', { dressId: 'Choose an outfit.' });
  const dress = await Dress.findById(id);
  if (!dress || dress.status === 'archived' || (dress.status !== 'published' && !isAdmin)) {
    throw ApiError.notFound('This outfit is no longer available.');
  }
  return dress;
}

export async function photoTryOn(req: Request, res: Response) {
  const user = await refreshCreditPeriod(currentUser(req));
  if (!req.file) throw ApiError.badRequest('Add a photo to try the outfit on.', { photo: 'Add a photo.' });
  const body = (req.body ?? {}) as Record<string, unknown>;
  const dress = await findTryableDress(body.dressId, user.role === 'admin');
  const pose = parsePose(body.pose);
  const adjust = parseAdjustments(body.adjustments);
  // Only outfits that reach below the waist need legs painted in.
  const extend = body.extend === 'true' && idmCategory(dress.type) !== 'upper_body';

  let person: { data: Buffer; info: sharp.OutputInfo };
  try {
    person = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1200, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw ApiError.badRequest('This image could not be read. Try a JPG or PNG photo.', { photo: 'Unreadable image.' });
  }
  if (person.info.width < 320 || person.info.height < 400) {
    throw ApiError.badRequest('Use a photo at least 320 × 400 pixels that shows you from the shoulders to the knees.', {
      photo: 'Photo is too small.',
    });
  }

  const engine = await currentPhotoEngine();
  if (extend && engine === 'smartfit') {
    throw ApiError.badRequest('Extending a photo to full body needs the AI try-on, which is switched off right now. Use a full-body photo instead.');
  }
  // The same photo with the same outfit photo already rendered by AI: hand it back, free and at once.
  const photoHash =
    engine === 'smartfit'
      ? ''
      : createHash('sha256')
          .update(req.file.buffer)
          .update(`|${dress.tryOn.aiGarmentUrl || dress.images[0]?.url || ''}|${engine}${extend ? '|extend' : ''}`)
          .digest('hex');
  if (photoHash) {
    const cached = await TryOnLook.findOne({ user: user._id, dress: dress._id, photoHash, status: 'done' })
      .sort({ createdAt: -1 })
      .populate('dress', LOOK_DRESS_FIELDS)
      .lean();
    if (cached) return ok(res, { look: cached, credits: creditSummary(user), cached: true }, 200, 'You tried this on with this photo before.');
  }

  const source: CreditSource | null = await reserveCredit(user._id);
  if (!source) {
    throw new ApiError(
      402,
      'You have used all photo try-ons for this month. Upgrade your plan, or keep using the live camera, which is unlimited.',
    );
  }

  // AI engines: crop to 3:4, answer at once, and render in the background (the studio polls the look).
  if (engine !== 'smartfit') {
    let look: InstanceType<typeof TryOnLook>;
    let crop: Awaited<ReturnType<typeof cropPersonForAi>>;
    let personUrl = '';
    try {
      crop = await cropPersonForAi(person.data, pose);
      personUrl = await writeUpload('people', `${randomId()}.jpg`, crop.data);
      look = await TryOnLook.create({
        user: user._id,
        dress: dress._id,
        mode: 'photo',
        engine,
        personImageUrl: personUrl,
        photoHash,
        extended: extend,
        status: 'processing',
        creditsCharged: 1,
        creditSource: source,
        adjustments: adjust,
        progress: { phase: 'connecting', model: '', attempt: 1, queuePosition: null, queueSize: null, etaSec: null },
      });
    } catch (err) {
      await releaseCredit(user._id, source);
      await removeUpload(personUrl);
      throw err;
    }
    startPhotoJob({
      lookId: look._id,
      userId: user._id,
      creditSource: source,
      engine,
      dress,
      person: crop.data,
      width: crop.width,
      height: crop.height,
      pose,
      adjust,
      extend,
    });
    const fresh = (await User.findById(user._id)) ?? user;
    const populated = await TryOnLook.findById(look._id).populate('dress', LOOK_DRESS_FIELDS).lean();
    return ok(res, { look: populated, credits: creditSummary(fresh) }, 202, 'Your try-on is being made.');
  }

  // Smart Pose-Fit is quick, so it is made right away.
  const started = Date.now();
  let look: InstanceType<typeof TryOnLook> | null = null;
  try {
    const personUrl = await writeUpload('people', `${randomId()}.jpg`, person.data);
    look = await TryOnLook.create({
      user: user._id,
      dress: dress._id,
      mode: 'photo',
      engine: 'smartfit',
      personImageUrl: personUrl,
      status: 'processing',
      creditsCharged: 1,
      creditSource: source,
      adjustments: adjust,
    });
    const result = await runPhotoTryOn({ person: person.data, width: person.info.width, height: person.info.height, dress, pose, adjust }, 'smartfit');
    const resultUrl = await writeUpload('results', `${randomId()}.jpg`, result.image);
    look.set({ engine: result.engine, resultImageUrl: resultUrl, status: 'done', durationMs: Date.now() - started });
    await look.save();
    await Promise.all([
      logCredit({ user: user._id, kind: 'use', amount: -1, reason: `Photo try-on: ${dress.name}`, look: look._id }),
      Dress.updateOne({ _id: dress._id }, { $inc: { 'stats.tryOns': 1 } }),
    ]);
  } catch (err) {
    await releaseCredit(user._id, source);
    const message = err instanceof Error ? err.message : String(err);
    console.error('[tryon] photo try-on failed:', message);
    if (look) {
      await removeUpload(look.personImageUrl);
      look.set({ status: 'failed', errorCode: 'failed', error: message.slice(0, 500), creditsCharged: 0, durationMs: Date.now() - started, personImageUrl: '' });
      await look.save();
    }
    if (err instanceof ApiError) throw err;
    throw new ApiError(500, 'The try-on could not be created, and your credit was returned. Try a different photo.');
  }

  const fresh = (await User.findById(user._id)) ?? user;
  const populated = await TryOnLook.findById(look._id).populate('dress', LOOK_DRESS_FIELDS).lean();
  return created(res, { look: populated, credits: creditSummary(fresh) });
}

/** One of the shopper's looks. The studio polls this while an AI render is in progress. */
export async function getLook(req: Request, res: Response) {
  const user = currentUser(req);
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Look not found.');
  let look = await TryOnLook.findOne({ _id: id, user: user._id }).populate('dress', LOOK_DRESS_FIELDS).lean();
  if (!look) throw ApiError.notFound('Look not found.');
  if (look.status === 'processing' && Date.now() - new Date(look.updatedAt).getTime() > STALE_AFTER_MS) {
    await failStaleLook(look._id);
    look = (await TryOnLook.findById(look._id).populate('dress', LOOK_DRESS_FIELDS).lean()) ?? look;
  }
  const fresh = (await User.findById(user._id)) ?? user;
  return ok(res, { look, credits: creditSummary(fresh) });
}

/** Saves a frame captured from the live camera (free, unlimited). */
export async function liveSnapshot(req: Request, res: Response) {
  const user = currentUser(req);
  if (!req.file) throw ApiError.badRequest('No snapshot was received.');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const dress = await findTryableDress(body.dressId, user.role === 'admin');
  let saved;
  try {
    saved = await saveJpeg(req.file.buffer, 'looks', { maxWidth: 1280, maxHeight: 1280, quality: 88 });
  } catch {
    throw ApiError.badRequest('The snapshot could not be read.');
  }
  const look = await TryOnLook.create({
    user: user._id,
    dress: dress._id,
    mode: 'live',
    engine: 'camera',
    resultImageUrl: saved.url,
    status: 'done',
    savedToGallery: true,
    adjustments: parseAdjustments(body.adjustments),
  });
  const populated = await TryOnLook.findById(look._id).populate('dress', LOOK_DRESS_FIELDS).lean();
  return created(res, { look: populated }, 'Saved to your gallery.');
}

/** Counts a live-camera try-on (used for "most tried" analytics). Works for guests too. */
export async function trackLiveTryOn(req: Request, res: Response) {
  const { dressId } = req.body as z.infer<typeof trackSchema>;
  const updated = await Dress.updateOne({ _id: dressId, status: 'published' }, { $inc: { 'stats.tryOns': 1 } });
  if (updated.matchedCount === 1) {
    await TryOnLook.create({ user: req.user?._id ?? null, dress: dressId, mode: 'live', engine: 'camera', status: 'done' });
  }
  return ok(res, { counted: updated.matchedCount === 1 });
}

export async function listLooks(req: Request, res: Response) {
  const user = currentUser(req);
  const q = queryOf<typeof lookListQuery>(res);
  const filter: FilterQuery<ITryOnLook> = { user: user._id, status: 'done', resultImageUrl: { $ne: '' } };
  if (q.saved === 'true') filter.savedToGallery = true;
  if (q.mode) filter.mode = q.mode;
  const [items, total] = await Promise.all([
    TryOnLook.find(filter)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate('dress', LOOK_DRESS_FIELDS)
      .lean(),
    TryOnLook.countDocuments(filter),
  ]);
  return ok(res, { items, total, page: q.page, pages: Math.max(1, Math.ceil(total / q.limit)) });
}

export async function updateLook(req: Request, res: Response) {
  const user = currentUser(req);
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Look not found.');
  const body = req.body as z.infer<typeof lookUpdateSchema>;
  const look = await TryOnLook.findOneAndUpdate({ _id: id, user: user._id, status: 'done' }, { $set: body }, { new: true })
    .populate('dress', LOOK_DRESS_FIELDS)
    .lean();
  if (!look) throw ApiError.notFound('Look not found.');
  return ok(res, look, 200, body.savedToGallery === true ? 'Saved to your gallery.' : undefined);
}

export async function deleteLook(req: Request, res: Response) {
  const user = currentUser(req);
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Look not found.');
  const look = await TryOnLook.findOneAndDelete({ _id: id, user: user._id });
  if (!look) throw ApiError.notFound('Look not found.');
  await Promise.all([removeUpload(look.personImageUrl), removeUpload(look.resultImageUrl)]);
  return ok(res, { id }, 200, 'Look deleted.');
}
