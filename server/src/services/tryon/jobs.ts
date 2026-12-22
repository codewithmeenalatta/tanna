import type { Types } from 'mongoose';
import type { EngineKey } from '../../config/catalog';
import type { DressDocument } from '../../models/Dress';
import { Dress } from '../../models/Dress';
import { TryOnLook, type ILookProgress } from '../../models/TryOnLook';
import { logCredit, releaseCredit, type CreditSource } from '../credits';
import { removeUpload, writeUpload } from '../storage';
import { randomId } from '../../utils/text';
import { AI_HEIGHT, AI_WIDTH, runPhotoTryOn } from './engine';
import { toFailure } from './failures';
import type { Adjustments, PoseLandmarks } from './fit';
import type { SpaceProgress } from './hfSpaces';
import { extendToFullBody } from './outpaint';

/**
 * AI photo try-ons run in the background: a Hugging Face render can wait in a GPU queue for
 * minutes, longer than a browser should hold a request open. The look document is the job: the
 * studio polls it for progress, and it ends as "done" (with the result) or "failed" (with a reason
 * and the credit returned).
 */

export interface PhotoJob {
  lookId: Types.ObjectId;
  userId: Types.ObjectId;
  creditSource: CreditSource;
  engine: EngineKey;
  dress: DressDocument;
  person: Buffer;
  width: number;
  height: number;
  pose: PoseLandmarks | null;
  adjust: Adjustments;
  /** Paint the legs below a waist-up photo first. */
  extend: boolean;
}

/** A render with no progress for this long is treated as lost (the API restarted mid-render). */
export const STALE_AFTER_MS = 3 * 60_000;

function progressKey(p: SpaceProgress): string {
  return `${p.phase}|${p.model}|${p.queuePosition ?? ''}`;
}

export function startPhotoJob(job: PhotoJob): void {
  void runPhotoJob(job).catch((err: unknown) => {
    console.error('[tryon] background job crashed:', err instanceof Error ? err.message : err);
  });
}

async function runPhotoJob(job: PhotoJob): Promise<void> {
  const started = Date.now();
  // Write progress when something visible changes, at most once a second, always ending on the latest.
  let lastKey = '';
  let lastWrite = 0;
  let pending: ILookProgress | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    if (!pending) return;
    const progress = pending;
    pending = null;
    lastWrite = Date.now();
    void TryOnLook.updateOne({ _id: job.lookId, status: 'processing' }, { $set: { progress } }).catch(() => {});
  };
  const onProgress = (p: SpaceProgress) => {
    const key = progressKey(p);
    if (key === lastKey) return;
    lastKey = key;
    pending = { ...p };
    if (!timer) timer = setTimeout(flush, Math.max(0, 1000 - (Date.now() - lastWrite)));
  };
  const stopProgress = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };

  try {
    let person = { data: job.person, width: job.width, height: job.height };
    if (job.extend) {
      person = { data: await extendToFullBody(job.person, onProgress), width: AI_WIDTH, height: AI_HEIGHT };
      // The extended photo becomes the "before" picture, so the before/after slider lines up.
      const url = await writeUpload('people', `${randomId()}.jpg`, person.data);
      const before = await TryOnLook.findOneAndUpdate({ _id: job.lookId }, { $set: { personImageUrl: url } });
      await removeUpload(before?.personImageUrl);
    }
    const result = await runPhotoTryOn(
      { person: person.data, width: person.width, height: person.height, dress: job.dress, pose: job.pose, adjust: job.adjust },
      job.engine,
      onProgress,
    );
    stopProgress();
    const resultUrl = await writeUpload('results', `${randomId()}.jpg`, result.image);
    await TryOnLook.updateOne(
      { _id: job.lookId },
      {
        $set: {
          status: 'done',
          engine: result.engine,
          model: result.model,
          usedFallback: result.usedFallback,
          resultImageUrl: resultUrl,
          durationMs: Date.now() - started,
          progress: null,
        },
      },
    );
    await Promise.all([
      logCredit({ user: job.userId, kind: 'use', amount: -1, reason: `Photo try-on: ${job.dress.name}`, look: job.lookId }),
      Dress.updateOne({ _id: job.dress._id }, { $inc: { 'stats.tryOns': 1 } }),
    ]);
  } catch (err) {
    stopProgress();
    const failure = toFailure(err);
    console.warn(`[tryon] photo try-on failed (${failure.code}): ${failure.message.slice(0, 300)}`);
    await releaseCredit(job.userId, job.creditSource);
    const before = await TryOnLook.findOneAndUpdate(
      { _id: job.lookId },
      {
        $set: {
          status: 'failed',
          errorCode: failure.code,
          error: failure.message.slice(0, 500),
          retryAfterSec: failure.retryAfterSec,
          model: failure.model,
          creditsCharged: 0,
          durationMs: Date.now() - started,
          progress: null,
          personImageUrl: '',
        },
      },
    );
    // A failed look never reaches the gallery, so the shopper could not delete their photo there.
    await removeUpload(before?.personImageUrl);
  }
}

/** Marks a lost render as failed and returns its credit. Safe to call twice: only one call wins. */
export async function failStaleLook(lookId: Types.ObjectId): Promise<boolean> {
  const look = await TryOnLook.findOneAndUpdate(
    { _id: lookId, status: 'processing' },
    {
      $set: {
        status: 'failed',
        errorCode: 'unavailable',
        error: 'The render was interrupted because the server restarted.',
        creditsCharged: 0,
        progress: null,
        personImageUrl: '',
      },
    },
  );
  if (!look) return false;
  if (look.user && look.creditsCharged > 0 && look.creditSource) await releaseCredit(look.user, look.creditSource);
  await removeUpload(look.personImageUrl);
  return true;
}

/** On start-up, closes renders that a previous run of the API left unfinished. */
export async function recoverStaleLooks(): Promise<number> {
  const stale = await TryOnLook.find({ status: 'processing', mode: 'photo', updatedAt: { $lt: new Date(Date.now() - 60_000) } }, { _id: 1 }).lean();
  let count = 0;
  for (const look of stale) if (await failStaleLook(look._id)) count += 1;
  return count;
}
