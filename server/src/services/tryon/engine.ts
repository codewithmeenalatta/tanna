import sharp from 'sharp';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import type { EngineKey, EngineMode } from '../../config/catalog';
import type { DressDocument } from '../../models/Dress';
import { EngineSettings } from '../../models/misc';
import { ApiError } from '../../utils/ApiError';
import { renderGarmentOnWhite, renderGarmentPng } from '../garmentArt';
import { readImageSource } from '../storage';
import type { Adjustments, PoseLandmarks } from './fit';
import { FashnProvider, HuggingFaceProvider, ReplicateProvider, type TryOnProvider } from './providers';
import { renderSmartFit } from './smartFit';

export type AiEngine = 'fashn' | 'replicate' | 'huggingface';

export interface EngineSettingsView {
  mode: EngineMode;
  fallbackToSmartFit: boolean;
}

let cache: { value: EngineSettingsView; at: number } | null = null;

export async function getEngineSettings(): Promise<EngineSettingsView> {
  if (cache && Date.now() - cache.at < 5_000) return cache.value;
  const doc = await EngineSettings.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global', mode: 'auto', fallbackToSmartFit: true } },
    { upsert: true, new: true },
  ).lean();
  const value: EngineSettingsView = { mode: doc?.mode ?? 'auto', fallbackToSmartFit: doc?.fallbackToSmartFit ?? true };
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
  return new HuggingFaceProvider(env.tryOn.hfSpace, env.tryOn.hfToken);
}

export interface EngineStatus extends EngineSettingsView {
  effective: EngineKey;
  providers: { key: AiEngine | 'smartfit'; configured: boolean; envVar: string }[];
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

async function loadAiGarment(dress: DressDocument): Promise<Buffer> {
  const source = dress.tryOn.aiGarmentUrl || dress.images[0]?.url;
  if (source) {
    try {
      const raw = await readImageSource(source);
      return await sharp(raw)
        .rotate()
        .resize({ width: 768, height: 1024, fit: 'contain', background: '#ffffff' })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 92 })
        .toBuffer();
    } catch {
      // fall back to the drawn garment
    }
  }
  return renderGarmentOnWhite(dress.type, dress.tryOn.palette);
}

/* ------------------------------------------------------------------ */
/* Photo try-on                                                        */
/* ------------------------------------------------------------------ */

export interface PhotoTryOnInput {
  /** Normalised person photo (JPEG) and its size. */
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
  usedFallback: boolean;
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

export async function runPhotoTryOn(input: PhotoTryOnInput): Promise<PhotoTryOnResult> {
  const settings = await getEngineSettings();
  const engine = effectiveEngine(settings.mode);

  if (engine === 'smartfit' || engine === 'camera') {
    return { image: await runSmartFit(input), engine: 'smartfit', usedFallback: false };
  }

  try {
    const personJpeg = await sharp(input.person)
      .resize({ width: 1024, height: 1365, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();
    const raw = await providerFor(engine).generate({
      personJpeg,
      garmentJpeg: await loadAiGarment(input.dress),
      garmentDescription: `${input.dress.name}, ${input.dress.color.name.toLowerCase()} ${input.dress.fabric}`.slice(0, 200),
      type: input.dress.type,
    });
    const image = await sharp(raw).rotate().jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    return { image, engine, usedFallback: false };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[tryon] ${engine} failed: ${reason}`);
    if (!settings.fallbackToSmartFit) {
      throw new ApiError(502, `The ${engine} try-on engine could not create this look. ${reason}`);
    }
    return { image: await runSmartFit(input), engine: 'smartfit', usedFallback: true };
  }
}
