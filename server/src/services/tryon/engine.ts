import sharp from 'sharp';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import type { EngineKey, EngineMode } from '../../config/catalog';
import type { DressDocument } from '../../models/Dress';
import { EngineSettings } from '../../models/misc';
import { renderGarmentPng } from '../garmentArt';
import { readImageSource } from '../storage';
import type { Adjustments, PoseLandmarks } from './fit';
import { toFailure, TryOnFailure } from './failures';
import { spaceChain } from './hfSpaces';
import { FashnProvider, HuggingFaceProvider, ReplicateProvider, type ProgressListener, type TryOnProvider } from './providers';
import { renderSmartFit } from './smartFit';

export type AiEngine = 'fashn' | 'replicate' | 'huggingface';

export interface EngineSettingsView {
  mode: EngineMode;
}

let cache: { value: EngineSettingsView; at: number } | null = null;

export async function getEngineSettings(): Promise<EngineSettingsView> {
  if (cache && Date.now() - cache.at < 5_000) return cache.value;
  const doc = await EngineSettings.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global', mode: 'auto' } },
    { upsert: true, new: true },
  ).lean();
  const value: EngineSettingsView = { mode: doc?.mode ?? 'auto' };
  cache = { value, at: Date.now() };
  return value;
}

export async function updateEngineSettings(update: EngineSettingsView, by: Types.ObjectId): Promise<EngineSettingsView> {
  await EngineSettings.updateOne({ key: 'global' }, { $set: { ...update, updatedBy: by } }, { upsert: true });
  cache = null;
  return getEngineSettings();
}

/** Whether an engine has the credentials it needs in server/.env. */
export function isConfigured(engine: AiEngine): boolean {
  if (engine === 'fashn') return env.tryOn.fashnKey !== '';
  if (engine === 'replicate') return env.tryOn.replicateToken !== '';
  return true; // Hugging Face Spaces run without a token (a token only raises the free quota).
}

/**
 * Which engine a photo try-on will use.
 * auto: FASHN key -> Replicate token -> Hugging Face (only when HF_TOKEN is set) -> Smart Pose-Fit.
 * An explicitly chosen engine without its key falls back to Smart Pose-Fit.
 */
export function effectiveEngine(mode: EngineMode): EngineKey {
  if (mode === 'smartfit') return 'smartfit';
  if (mode === 'auto') {
    if (isConfigured('fashn')) return 'fashn';
    if (isConfigured('replicate')) return 'replicate';
    if (env.tryOn.hfToken !== '') return 'huggingface';
    return 'smartfit';
  }
  return isConfigured(mode) ? mode : 'smartfit';
}

function providerFor(engine: AiEngine): TryOnProvider {
  if (engine === 'fashn') return new FashnProvider(env.tryOn.fashnKey);
  if (engine === 'replicate') return new ReplicateProvider(env.tryOn.replicateToken, env.tryOn.replicateVersion);
  return new HuggingFaceProvider();
}

export interface EngineStatus extends EngineSettingsView {
  effective: EngineKey;
  providers: { key: AiEngine | 'smartfit'; configured: boolean; envVar: string }[];
  /** Hugging Face Spaces in the order they are tried (main first). */
  hfSpaces: string[];
}

/** The engine the next photo try-on will use. */
export async function currentPhotoEngine(): Promise<EngineKey> {
  return effectiveEngine((await getEngineSettings()).mode);
}

export async function engineStatus(): Promise<EngineStatus> {
  const settings = await getEngineSettings();
  return {
    ...settings,
    effective: effectiveEngine(settings.mode),
    providers: [
      { key: 'fashn', configured: isConfigured('fashn'), envVar: 'FASHN_API_KEY' },
      { key: 'replicate', configured: isConfigured('replicate'), envVar: 'REPLICATE_API_TOKEN' },
      { key: 'huggingface', configured: env.tryOn.hfToken !== '', envVar: 'HF_TOKEN' },
      { key: 'smartfit', configured: true, envVar: '' },
    ],
    hfSpaces: spaceChain(),
  };
}

/* ------------------------------------------------------------------ */
/* Garment sources                                                     */
/* ------------------------------------------------------------------ */

export async function loadGarmentLayer(dress: DressDocument): Promise<Buffer> {
  if (dress.tryOn.layerUrl) {
    try {
      return await readImageSource(dress.tryOn.layerUrl);
    } catch {
      // fall through and redraw it
    }
  }
  return renderGarmentPng(dress.type, dress.tryOn.palette);
}

/** The outfit photo the AI drapes. Never a drawn garment: a cartoon on a real body is worse than an error. */
async function loadAiGarment(dress: DressDocument): Promise<Buffer> {
  const source = dress.tryOn.aiGarmentUrl || dress.images[0]?.url;
  try {
    if (!source) throw new Error('no photo');
    const raw = await readImageSource(source);
    return await sharp(raw)
      .rotate()
      .resize({ width: 768, height: 1024, fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer();
  } catch {
    throw new TryOnFailure('failed', `The photo of ${dress.name} could not be loaded for the AI try-on.`);
  }
}

/* ------------------------------------------------------------------ */
/* Photo try-on                                                        */
/* ------------------------------------------------------------------ */

export interface PhotoTryOnInput {
  /** Normalised person photo (JPEG) and its size. For AI engines it is already cropped to 3:4. */
  person: Buffer;
  width: number;
  height: number;
  dress: DressDocument;
  pose: PoseLandmarks | null;
  adjust: Adjustments;
}

export interface PhotoTryOnResult {
  image: Buffer;
  engine: EngineKey;
  model: string;
  usedFallback: boolean;
}

/** The size AI try-on models work at (3:4). */
export const AI_WIDTH = 768;
export const AI_HEIGHT = 1024;

/**
 * Crops a person photo to the 3:4 frame the AI models expect, centred on the body when the pose is
 * known. Sending the crop ourselves keeps the before/after images aligned and stops the Spaces from
 * stretching the photo.
 */
export async function cropPersonForAi(photo: Buffer, pose: PoseLandmarks | null): Promise<{ data: Buffer; width: number; height: number }> {
  const meta = await sharp(photo).metadata();
  const w = meta.width ?? AI_WIDTH;
  const h = meta.height ?? AI_HEIGHT;
  if (h * 3 > w * 4) {
    // Taller than 3:4 (a phone story or screenshot): pad the sides with white rather than cut off the head.
    const { data, info } = await sharp(photo)
      .resize({ width: AI_WIDTH, height: AI_HEIGHT, fit: 'contain', background: '#ffffff' })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  }
  let cropW = w;
  let cropH = Math.round((w * 4) / 3);
  if (cropH > h) {
    cropH = h;
    cropW = Math.round((h * 3) / 4);
  }
  const centreX = pose ? ((pose.leftShoulder.x + pose.rightShoulder.x) / 2) * w : w / 2;
  const left = Math.max(0, Math.min(w - cropW, Math.round(centreX - cropW / 2)));
  const top = Math.max(0, Math.round((h - cropH) / 2));
  const { data, info } = await sharp(photo)
    .extract({ left, top, width: cropW, height: cropH })
    .resize({ width: AI_WIDTH, height: AI_HEIGHT, fit: 'fill', withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function runSmartFit(input: PhotoTryOnInput): Promise<Buffer> {
  return renderSmartFit({
    person: input.person,
    width: input.width,
    height: input.height,
    layer: await loadGarmentLayer(input.dress),
    anchors: input.dress.tryOn.anchors,
    pose: input.pose,
    adjust: input.adjust,
  });
}

/**
 * Makes a photo try-on with the engine the admin chose. AI failures are never replaced by a
 * Smart Pose-Fit render: they throw a TryOnFailure so the shopper sees why and can retry.
 */
export async function runPhotoTryOn(input: PhotoTryOnInput, engine: EngineKey, onProgress?: ProgressListener): Promise<PhotoTryOnResult> {
  if (engine === 'smartfit' || engine === 'camera') {
    return { image: await runSmartFit(input), engine: 'smartfit', model: '', usedFallback: false };
  }
  try {
    const personJpeg = await sharp(input.person).resize({ width: AI_WIDTH, height: AI_HEIGHT, fit: 'cover' }).jpeg({ quality: 92 }).toBuffer();
    const result = await providerFor(engine).generate(
      {
        personJpeg,
        garmentJpeg: await loadAiGarment(input.dress),
        garmentDescription: `${input.dress.name}, ${input.dress.color.name.toLowerCase()} ${input.dress.fabric}`.slice(0, 200),
        type: input.dress.type,
      },
      onProgress,
    );
    // Match the person crop so the before/after slider lines up.
    const image = await sharp(result.image)
      .rotate()
      .resize({ width: input.width, height: input.height, fit: 'cover' })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();
    return { image, engine, model: result.model, usedFallback: result.usedBackup };
  } catch (err) {
    throw toFailure(err);
  }
}
