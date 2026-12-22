/**
 * Why an AI try-on failed, in terms the studio can explain to a shopper.
 * - quota: the Hugging Face account's free GPU time is used up (shared by every ZeroGPU Space)
 * - busy: the queue is full or the provider is rate limiting
 * - unavailable: the Space is asleep, restarting, broken or unreachable
 * - timeout: no result within the time we allow
 * - failed: the model ran but could not make an image (often the photo)
 */
export const FAILURE_CODES = ['quota', 'busy', 'unavailable', 'timeout', 'failed'] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export class TryOnFailure extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
    readonly retryAfterSec: number | null = null,
    readonly model = '',
  ) {
    super(message);
    this.name = 'TryOnFailure';
  }
}

const QUOTA = /\bquota\b|exceeded your (?:free )?(?:zero)?gpu|gpu (?:usage|time) limit|daily limit|\b402\b/i;
const BUSY = /queue is full|too many requests|\b429\b|rate.?limit|no gpu (?:was |is )?available|gpus? (?:are|is) (?:all )?busy|\bbusy\b/i;
const UNAVAILABLE =
  /sleeping|paused|building|not running|runtime.?error|app config|metadata could not|space not found|api (?:info|details)|\b50[234]\b|fetch failed|econnre|enotfound|socket hang up|network|not (?:currently )?available|space (?:is )?(?:stopped|paused)/i;
const TIMEOUT = /timed? ?out|timeout/i;

/** "Try again in 3:20:15" or "retry in 45s" -> seconds. */
export function parseRetryAfter(text: string): number | null {
  const clock = /(?:try|retry) again in (\d+):(\d{2}):(\d{2})/i.exec(text);
  if (clock) return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const secs = /(?:try|retry)(?: again)? in (\d+)\s*(?:s|sec|seconds)\b/i.exec(text);
  return secs ? Number(secs[1]) : null;
}

export function classifyFailure(text: string): { code: FailureCode; retryAfterSec: number | null } {
  const retryAfterSec = parseRetryAfter(text);
  if (QUOTA.test(text)) return { code: 'quota', retryAfterSec };
  if (BUSY.test(text)) return { code: 'busy', retryAfterSec };
  if (UNAVAILABLE.test(text)) return { code: 'unavailable', retryAfterSec };
  if (TIMEOUT.test(text)) return { code: 'timeout', retryAfterSec };
  return { code: 'failed', retryAfterSec };
}

/** Turns anything thrown by a provider into a TryOnFailure. */
export function toFailure(err: unknown, model = ''): TryOnFailure {
  if (err instanceof TryOnFailure) return err;
  const text = describe(err);
  const { code, retryAfterSec } = classifyFailure(text);
  return new TryOnFailure(code, text, retryAfterSec, model);
}

/** Gradio rejects with plain status objects, not Errors; dig the message out of either. */
export function describe(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const o = err as { message?: unknown; title?: unknown; original_msg?: unknown };
    const parts = [o.title, o.message, o.original_msg]
      .map((v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => JSON.stringify(x)).join('; ') : ''))
      .filter(Boolean);
    if (parts.length) return parts.join(': ');
    try {
      return JSON.stringify(err).slice(0, 300);
    } catch {
      return 'Unknown error';
    }
  }
  return String(err);
}
