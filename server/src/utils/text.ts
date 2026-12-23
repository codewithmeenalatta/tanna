import crypto from 'node:crypto';

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
}

export function randomId(bytes = 12): string {
  return crypto.randomBytes(bytes).toString('hex');
}

/** Escapes user input before it is used inside a RegExp (search boxes). */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 1849.3 -> 1849, 2310 -> 2299: prices end in 99 or 49 like a real Indian storefront. */
export function retailRound(rupees: number): number {
  const base = Math.max(199, Math.round(rupees));
  const hundred = Math.floor(base / 100) * 100;
  const candidates = [hundred - 1, hundred + 49, hundred + 99].filter((n) => n > 0);
  return candidates.reduce((best, n) => (Math.abs(n - base) < Math.abs(best - base) ? n : best), candidates[0]);
}

/** Why something failed, in one line for the log. fetch() hides the useful part (ENOTFOUND, ECONNREFUSED) in `cause`. */
export function reasonOf(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.cause instanceof Error ? `${err.message} (${err.cause.message})` : err.message;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const IST = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' } as const;
/** "27 Dec 2026" and "22 Dec 2026, 4:10 PM", in India time. */
export const day = (d: Date) => new Date(d).toLocaleDateString('en-IN', IST);
export const dayTime = (d: Date) =>
  new Date(d).toLocaleString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' }).replace(/\b([ap])m\b/, (m) => m.toUpperCase());
