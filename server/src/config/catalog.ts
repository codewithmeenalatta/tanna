/** Shared catalog vocabulary. The client mirrors these keys in its translation files. */

export const STYLES = ['ethnic', 'western'] as const;
export type Style = (typeof STYLES)[number];

export const DRESS_TYPES = [
  'anarkali',
  'lehenga',
  'saree',
  'kurta-set',
  'sharara',
  'gown',
  'maxi',
  'midi',
  'mini',
  'jumpsuit',
  'blazer',
  'co-ord',
  'shirt-dress',
  'top',
] as const;
export type DressType = (typeof DRESS_TYPES)[number];

export const ETHNIC_TYPES: readonly DressType[] = ['anarkali', 'lehenga', 'saree', 'kurta-set', 'sharara'];

export const OCCASIONS = ['party', 'office', 'casual', 'wedding', 'festive'] as const;
export type Occasion = (typeof OCCASIONS)[number];

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;
export type Size = (typeof SIZES)[number];

export const FITS = ['slim', 'regular', 'relaxed'] as const;
export type Fit = (typeof FITS)[number];

export const GARMENT_PATTERNS = ['plain', 'floral', 'buti', 'check', 'stripe', 'dots', 'print', 'camo', 'zari'] as const;
export type GarmentPattern = (typeof GARMENT_PATTERNS)[number];

export const DRESS_STATUSES = ['draft', 'published', 'archived'] as const;
export type DressStatus = (typeof DRESS_STATUSES)[number];

export const SOURCE_PROVIDERS = ['seed', 'admin', 'dummyjson', 'platzi', 'feed'] as const;
export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];

/** Body measurements in centimetres for Indian women's ready-to-wear sizing. */
export const SIZE_CHART: Record<Size, { bust: number; waist: number; hip: number }> = {
  XS: { bust: 81, waist: 66, hip: 89 },
  S: { bust: 86, waist: 71, hip: 94 },
  M: { bust: 91, waist: 76, hip: 99 },
  L: { bust: 97, waist: 81, hip: 104 },
  XL: { bust: 102, waist: 86, hip: 109 },
  XXL: { bust: 107, waist: 91, hip: 114 },
};

/** What the AI engines should treat the garment as. */
export function garmentCategory(type: DressType): 'one-pieces' | 'tops' | 'bottoms' {
  if (type === 'blazer' || type === 'top') return 'tops';
  return 'one-pieces';
}

/** IDM-VTON (Replicate / Hugging Face) uses its own three categories. */
export function idmCategory(type: DressType): 'dresses' | 'upper_body' | 'lower_body' {
  if (type === 'blazer' || type === 'top' || type === 'co-ord') return 'upper_body';
  return 'dresses';
}

export const ORDER_STATUSES = [
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['cod', 'upi', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ENGINE_MODES = ['auto', 'smartfit', 'fashn', 'replicate', 'huggingface'] as const;
export type EngineMode = (typeof ENGINE_MODES)[number];

export const ENGINE_KEYS = ['fashn', 'replicate', 'huggingface', 'smartfit', 'camera'] as const;
export type EngineKey = (typeof ENGINE_KEYS)[number];

/** Free shipping above this order subtotal (rupees). */
export const FREE_SHIPPING_FROM = 1999;
export const SHIPPING_FEE = 99;
