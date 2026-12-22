import { env } from '../../config/env';
import { idmCategory, type DressType } from '../../config/catalog';
import { describe, toFailure, TryOnFailure, type FailureCode } from './failures';

/**
 * Free virtual try-on models hosted as Hugging Face Spaces (Gradio apps on ZeroGPU).
 *
 * The primary Space is HF_SPACE (yisol/IDM-VTON by default). IDM-VTON's public Space only masks the
 * upper body, so it is used for tops and jackets; full-length outfits go to Spaces that support a
 * "dresses" category. When a Space is busy, asleep or broken, the next one in HF_BACKUP_SPACES is
 * tried. GPU quota errors stop the chain at once: ZeroGPU quota belongs to the account, so every
 * other ZeroGPU Space would refuse too.
 */

export type GarmentKind = 'upper_body' | 'lower_body' | 'dresses';

export interface SpaceProgress {
  phase: 'connecting' | 'queued' | 'generating';
  model: string;
  attempt: number;
  queuePosition: number | null;
  queueSize: number | null;
  etaSec: number | null;
}

export interface SpaceInput {
  personJpeg: Buffer;
  garmentJpeg: Buffer;
  garmentDescription: string;
  type: DressType;
}

export interface SpaceResult {
  image: Buffer;
  model: string;
  usedBackup: boolean;
}

interface PayloadArgs {
  person: Blob;
  garment: Blob;
  kind: GarmentKind;
  description: string;
}

interface SpaceAdapter {
  garments: readonly GarmentKind[];
  endpoint: string;
  payload(args: PayloadArgs): Record<string, unknown>;
}

const ALL: readonly GarmentKind[] = ['upper_body', 'lower_body', 'dresses'];

/** The yisol/IDM-VTON signature: /tryon(dict, garm_img, garment_des, is_checked, is_checked_crop, denoise_steps, seed). */
function idmPayload({ person, garment, description }: PayloadArgs): Record<string, unknown> {
  return {
    dict: { background: person, layers: [], composite: null },
    garm_img: garment,
    garment_des: description,
    is_checked: true, // let the Space build the body mask
    is_checked_crop: false, // the person photo is already cropped to 3:4
    denoise_steps: 20, // the lowest IDM-VTON accepts (20 to 40); fewer steps render faster
    seed: 42,
  };
}

const OOTD_CATEGORY: Record<GarmentKind, string> = { upper_body: 'Upper-body', lower_body: 'Lower-body', dresses: 'Dress' };

/** Checked against each Space's live /info (Gradio named endpoints) in December 2026. */
const KNOWN: Record<string, SpaceAdapter> = {
  'yisol/idm-vton': { garments: ['upper_body'], endpoint: '/tryon', payload: idmPayload },
  'jallenjia/change-clothes-ai': {
    garments: ALL,
    endpoint: '/tryon',
    payload: (args) => ({ ...idmPayload(args), category: args.kind }),
  },
  'franciszzj/leffa': {
    garments: ALL,
    endpoint: '/leffa_predict_vt',
    payload: ({ person, garment, kind }) => ({
      src_image_path: person,
      ref_image_path: garment,
      ref_acceleration: false,
      step: 30, // Leffa refuses fewer than 30
      scale: 2.5,
      seed: 42,
      vt_model_type: kind === 'upper_body' ? 'viton_hd' : 'dress_code',
      vt_garment_type: kind,
      vt_repaint: false,
    }),
  },
  'levihsu/ootdiffusion': {
    garments: ALL,
    endpoint: '/process_dc',
    payload: ({ person, garment, kind }) => ({
      vton_img: person,
      garm_img: garment,
      category: OOTD_CATEGORY[kind],
      n_samples: 1,
      n_steps: 20,
      image_scale: 2,
      seed: 42,
    }),
  },
};

/** A Space we have no adapter for is assumed to share IDM-VTON's API (most IDM-VTON copies do). */
function adapterFor(space: string): SpaceAdapter {
  return KNOWN[space.toLowerCase()] ?? { garments: ALL, endpoint: '/tryon', payload: idmPayload };
}

/** Primary first, then the backups, without duplicates. */
export function spaceChain(): string[] {
  const all = [env.tryOn.hfSpace, ...env.tryOn.hfBackupSpaces];
  const seen = new Set<string>();
  return all.filter((space) => {
    const key = space.toLowerCase();
    if (!space || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The Spaces that can drape this kind of garment, in the order they are tried. */
export function spacesFor(type: DressType): string[] {
  const kind = idmCategory(type);
  return spaceChain().filter((space) => adapterFor(space).garments.includes(kind));
}

/** Finds the generated image in a Space's output (a file, a list of files, or a gallery). */
export function imageUrlFrom(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.length ? imageUrlFrom(value[0]) : null;
  if (value && typeof value === 'object') {
    const v = value as { url?: unknown; image?: unknown };
    if (typeof v.url === 'string' && v.url) return v.url;
    if (v.image !== undefined) return imageUrlFrom(v.image);
  }
  return null;
}

async function downloadImage(url: string): Promise<Buffer> {
  if (!url.startsWith('https://')) throw new TryOnFailure('failed', 'The Space returned an image address that is not https.');
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new TryOnFailure('failed', `Could not download the generated image (HTTP ${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 25 * 1024 * 1024) throw new TryOnFailure('failed', 'The generated image has an unexpected size.');
  return bytes;
}

interface GradioStatusMessage {
  type: 'status';
  stage: 'pending' | 'error' | 'complete' | 'generating' | 'streaming';
  position?: number;
  size?: number;
  eta?: number;
  message?: unknown;
  title?: string;
}

interface GradioDataMessage {
  type: 'data';
  data: unknown;
}

type GradioMessage = GradioStatusMessage | GradioDataMessage | { type: string };

interface GradioJob extends AsyncIterable<GradioMessage> {
  cancel?: () => Promise<void>;
}

interface GradioClient {
  submit(endpoint: string, payload: Record<string, unknown>): GradioJob;
  close?: () => void;
}

interface GradioModule {
  Client: {
    connect(space: string, options?: { hf_token?: `hf_${string}`; events?: ('data' | 'status' | 'log')[] }): Promise<GradioClient>;
  };
}

function rejectAfter(ms: number, message: string, onTimeout?: () => void): { promise: Promise<never>; clear: () => void } {
  let timer: ReturnType<typeof setTimeout>;
  const promise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      onTimeout?.();
      reject(new TryOnFailure('timeout', message));
    }, ms);
  });
  return { promise, clear: () => clearTimeout(timer) };
}

const CONNECT_TIMEOUT_MS = 45_000;

/** One call to a Space endpoint whose first output is an image. */
export interface SpaceCall {
  endpoint: string;
  payload: Record<string, unknown>;
}

export async function runSpace(
  space: string,
  call: SpaceCall,
  attempt: number,
  limitMs: number,
  onProgress: (p: SpaceProgress) => void,
): Promise<Buffer> {
  const mod = (await import('@gradio/client')) as unknown as GradioModule;
  const token = env.tryOn.hfToken.startsWith('hf_') ? (env.tryOn.hfToken as `hf_${string}`) : undefined;
  const base: SpaceProgress = { phase: 'connecting', model: space, attempt, queuePosition: null, queueSize: null, etaSec: null };
  onProgress(base);

  const connectTimer = rejectAfter(Math.min(CONNECT_TIMEOUT_MS, limitMs), `${space} did not answer within ${Math.round(CONNECT_TIMEOUT_MS / 1000)} s.`);
  let client: GradioClient;
  try {
    client = await Promise.race([mod.Client.connect(space, { hf_token: token, events: ['data', 'status'] }), connectTimer.promise]);
  } finally {
    connectTimer.clear();
  }

  let job: GradioJob | null = null;
  const runTimer = rejectAfter(limitMs, `${space} did not finish within ${Math.round(limitMs / 1000)} s.`, () => {
    void job?.cancel?.().catch(() => {});
  });
  try {
    const work = (async (): Promise<Buffer> => {
      job = client.submit(call.endpoint, call.payload);
      // Not for-await: leaving that loop early calls the client's return(), which never settles in
      // @gradio/client 1.x once the Space has sent its last event, so an instant quota error used to
      // hang until the time limit.
      const messages = job[Symbol.asyncIterator]();
      for (let next = await messages.next(); !next.done; next = await messages.next()) {
        const msg = next.value;
        if (msg.type === 'status') {
          const status = msg as GradioStatusMessage;
          if (status.stage === 'error') throw toFailure(status, space);
          if (status.stage === 'pending') {
            onProgress({
              ...base,
              phase: 'queued',
              queuePosition: typeof status.position === 'number' ? status.position : null,
              queueSize: typeof status.size === 'number' ? status.size : null,
              etaSec: typeof status.eta === 'number' ? Math.round(status.eta) : null,
            });
          } else if (status.stage === 'generating') {
            onProgress({ ...base, phase: 'generating' });
          }
        } else if (msg.type === 'data') {
          const url = imageUrlFrom((msg as GradioDataMessage).data);
          if (!url) throw new TryOnFailure('failed', `${space} finished without an image.`, null, space);
          return downloadImage(url);
        }
      }
      throw new TryOnFailure('unavailable', `${space} closed the connection without a result.`, null, space);
    })();
    return await Promise.race([work, runTimer.promise]);
  } finally {
    runTimer.clear();
    try {
      client.close?.();
    } catch {
      // ignore
    }
  }
}

/** Order used to report the most useful reason when every Space failed. */
const SEVERITY: FailureCode[] = ['quota', 'busy', 'unavailable', 'timeout', 'failed'];

/** Tries each suitable Space in turn until one returns an image. Throws a TryOnFailure. */
export async function generateWithSpaces(input: SpaceInput, onProgress: (p: SpaceProgress) => void = () => {}): Promise<SpaceResult> {
  const chain = spacesFor(input.type);
  if (chain.length === 0) {
    throw new TryOnFailure('unavailable', `None of the configured Hugging Face Spaces can drape ${idmCategory(input.type).replace('_', ' ')} garments.`);
  }
  const deadline = Date.now() + env.tryOn.hfBudgetMs;
  const failures: TryOnFailure[] = [];

  for (const [index, space] of chain.entries()) {
    const remaining = deadline - Date.now();
    if (remaining < 20_000) break;
    try {
      const call: SpaceCall = {
        endpoint: adapterFor(space).endpoint,
        payload: adapterFor(space).payload({
          person: new Blob([new Uint8Array(input.personJpeg)], { type: 'image/jpeg' }),
          garment: new Blob([new Uint8Array(input.garmentJpeg)], { type: 'image/jpeg' }),
          kind: idmCategory(input.type),
          description: input.garmentDescription,
        }),
      };
      const image = await runSpace(space, call, index + 1, Math.min(env.tryOn.hfSpaceTimeoutMs, remaining), onProgress);
      return { image, model: space, usedBackup: index > 0 };
    } catch (err) {
      const failure = toFailure(err, space);
      const tagged = failure.model ? failure : new TryOnFailure(failure.code, failure.message, failure.retryAfterSec, space);
      console.warn(`[tryon] ${space} failed (${tagged.code}): ${tagged.message.slice(0, 300)}`);
      failures.push(tagged);
      if (tagged.code === 'quota') throw tagged;
    }
  }

  if (failures.length === 0) throw new TryOnFailure('timeout', 'There was no time left to try another Space.');
  const worst = [...failures].sort((a, b) => SEVERITY.indexOf(a.code) - SEVERITY.indexOf(b.code))[0];
  const summary = failures.map((f) => `${f.model}: ${f.code}`).join(', ');
  throw new TryOnFailure(worst.code, `Tried ${failures.length} Space${failures.length === 1 ? '' : 's'} (${summary}). ${worst.message}`.slice(0, 480), worst.retryAfterSec, worst.model);
}
