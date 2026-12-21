import { env } from '../../config/env';
import { garmentCategory, idmCategory, type DressType } from '../../config/catalog';
import { generateWithSpaces, type SpaceProgress } from './hfSpaces';

/**
 * Pluggable AI try-on adapters. Each one receives JPEG buffers and returns the generated image.
 * They are only used when their key is present in server/.env (see engine.ts).
 */
export interface ProviderInput {
  personJpeg: Buffer;
  garmentJpeg: Buffer;
  garmentDescription: string;
  type: DressType;
}

export interface ProviderResult {
  image: Buffer;
  /** The model or Hugging Face Space that made the image. */
  model: string;
  /** True when a backup Space made it because the main one was unavailable. */
  usedBackup: boolean;
}

export type ProgressListener = (progress: SpaceProgress) => void;

export interface TryOnProvider {
  readonly key: 'fashn' | 'replicate' | 'huggingface';
  generate(input: ProviderInput, onProgress?: ProgressListener): Promise<ProviderResult>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dataUri(buffer: Buffer): string {
  return `data:image/jpeg;base64,${buffer.toString('base64')}`;
}

async function errorText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return '';
  }
}

/** Downloads a provider's output image (always https, size-limited). */
async function downloadOutput(url: string): Promise<Buffer> {
  if (url.startsWith('data:image/')) {
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  }
  if (!url.startsWith('https://')) throw new Error('The engine returned a non-HTTPS image URL.');
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Could not download the generated image (HTTP ${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 25 * 1024 * 1024) throw new Error('The generated image has an unexpected size.');
  return bytes;
}

/* ------------------------------------------------------------------ */
/* FASHN (tryon-v1.6): POST /v1/run, then poll /v1/status/{id}         */
/* ------------------------------------------------------------------ */

interface FashnRun {
  id?: string;
  error?: { name?: string; message?: string } | string | null;
}

interface FashnStatus {
  status: 'starting' | 'in_queue' | 'processing' | 'completed' | 'failed';
  output?: string[] | null;
  error?: { name?: string; message?: string } | string | null;
}

function fashnErrorText(error: FashnRun['error']): string {
  if (!error) return 'no details';
  if (typeof error === 'string') return error;
  return [error.name, error.message].filter(Boolean).join(': ') || 'no details';
}

export class FashnProvider implements TryOnProvider {
  readonly key = 'fashn' as const;

  constructor(private readonly apiKey: string) {}

  async generate(input: ProviderInput): Promise<ProviderResult> {
    return { image: await this.run(input), model: 'fashn tryon-v1.6', usedBackup: false };
  }

  private async run(input: ProviderInput): Promise<Buffer> {
    const headers = { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' };
    const runRes = await fetch('https://api.fashn.ai/v1/run', {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model_name: 'tryon-v1.6',
        inputs: {
          model_image: dataUri(input.personJpeg),
          garment_image: dataUri(input.garmentJpeg),
          category: garmentCategory(input.type),
          garment_photo_type: 'auto',
          mode: 'balanced',
          output_format: 'jpeg',
        },
      }),
    });
    if (!runRes.ok) throw new Error(`FASHN rejected the request (HTTP ${runRes.status}) ${await errorText(runRes)}`);
    const run = (await runRes.json()) as FashnRun;
    if (!run.id) throw new Error(`FASHN returned no prediction id (${fashnErrorText(run.error)}).`);

    const deadline = Date.now() + env.tryOn.timeoutMs;
    for (;;) {
      if (Date.now() > deadline) throw new Error('Timed out waiting for FASHN.');
      await sleep(env.tryOn.pollIntervalMs);
      const pollRes = await fetch(`https://api.fashn.ai/v1/status/${encodeURIComponent(run.id)}`, {
        headers,
        signal: AbortSignal.timeout(30_000),
      });
      if (!pollRes.ok) throw new Error(`FASHN status check failed (HTTP ${pollRes.status}).`);
      const status = (await pollRes.json()) as FashnStatus;
      if (status.status === 'completed') {
        const first = status.output?.[0];
        if (!first) throw new Error('FASHN returned no output image.');
        return downloadOutput(first);
      }
      if (status.status === 'failed') throw new Error(`FASHN could not create the try-on (${fashnErrorText(status.error)}).`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Replicate (cuuupid/idm-vton)                                        */
/* ------------------------------------------------------------------ */

interface ReplicatePrediction {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: string | string[] | null;
  error?: string | null;
  urls?: { get?: string };
}

export class ReplicateProvider implements TryOnProvider {
  readonly key = 'replicate' as const;

  constructor(
    private readonly token: string,
    private readonly version: string,
  ) {}

  async generate(input: ProviderInput): Promise<ProviderResult> {
    return { image: await this.run(input), model: 'replicate idm-vton', usedBackup: false };
  }

  private async run(input: ProviderInput): Promise<Buffer> {
    const headers = { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' };
    const createRes = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: { ...headers, Prefer: 'wait=30' },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        version: this.version,
        input: {
          human_img: dataUri(input.personJpeg),
          garm_img: dataUri(input.garmentJpeg),
          garment_des: input.garmentDescription,
          category: idmCategory(input.type),
          crop: false,
          steps: 30,
          seed: 42,
        },
      }),
    });
    if (!createRes.ok) throw new Error(`Replicate rejected the request (HTTP ${createRes.status}) ${await errorText(createRes)}`);

    let prediction = (await createRes.json()) as ReplicatePrediction;
    const deadline = Date.now() + env.tryOn.timeoutMs;
    while (prediction.status === 'starting' || prediction.status === 'processing') {
      if (Date.now() > deadline) throw new Error('Timed out waiting for Replicate.');
      const pollUrl = prediction.urls?.get;
      if (!pollUrl) throw new Error('Replicate did not return a status URL.');
      await sleep(env.tryOn.pollIntervalMs);
      const pollRes = await fetch(pollUrl, { headers, signal: AbortSignal.timeout(30_000) });
      if (!pollRes.ok) throw new Error(`Replicate status check failed (HTTP ${pollRes.status}).`);
      prediction = (await pollRes.json()) as ReplicatePrediction;
    }
    if (prediction.status !== 'succeeded') throw new Error(`Replicate prediction ${prediction.status}: ${prediction.error ?? 'no details'}`);
    const output = prediction.output;
    const url = typeof output === 'string' ? output : Array.isArray(output) ? output[0] : undefined;
    if (!url) throw new Error('Replicate returned no output image.');
    return downloadOutput(url);
  }
}

/* ------------------------------------------------------------------ */
/* Hugging Face Spaces (free, queue-based; see hfSpaces.ts)            */
/* ------------------------------------------------------------------ */

export class HuggingFaceProvider implements TryOnProvider {
  readonly key = 'huggingface' as const;

  async generate(input: ProviderInput, onProgress?: ProgressListener): Promise<ProviderResult> {
    return generateWithSpaces(input, onProgress);
  }
}
