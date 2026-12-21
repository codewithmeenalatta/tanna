export const PLAN_KEYS = ['free', 'pro', 'studio'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export interface PlanDefinition {
  key: PlanKey;
  name: string;
  /** Monthly price in whole rupees. */
  priceMonthly: number;
  /** Photo try-on renders included per monthly period. Live camera try-on is always unlimited. */
  tryOnCredits: number;
  /** HD downloads without the small Taana mark, priority queue on AI engines, etc. */
  perks: string[];
}

export const PLANS: Record<PlanKey, PlanDefinition> = {
  free: {
    key: 'free',
    name: 'Free',
    priceMonthly: 0,
    tryOnCredits: 10,
    perks: ['liveCamera', 'photoTryOn', 'gallery', 'sizeFinder'],
  },
  pro: {
    key: 'pro',
    name: 'Pro Stylist',
    priceMonthly: 499,
    tryOnCredits: 150,
    perks: ['liveCamera', 'photoTryOn', 'gallery', 'sizeFinder', 'hdDownloads', 'lookbookCompare', 'priorityAi'],
  },
  studio: {
    key: 'studio',
    name: 'Brand Studio',
    priceMonthly: 2999,
    tryOnCredits: 2000,
    perks: [
      'liveCamera',
      'photoTryOn',
      'gallery',
      'sizeFinder',
      'hdDownloads',
      'lookbookCompare',
      'priorityAi',
      'teamSeats',
      'catalogUploads',
    ],
  },
};

export function isPlanKey(value: unknown): value is PlanKey {
  return typeof value === 'string' && (PLAN_KEYS as readonly string[]).includes(value);
}
