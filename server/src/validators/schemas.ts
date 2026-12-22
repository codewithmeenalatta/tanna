import { z } from 'zod';
import {
  DRESS_STATUSES,
  DRESS_TYPES,
  ENGINE_MODES,
  FITS,
  GARMENT_PATTERNS,
  OCCASIONS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  SIZES,
  STYLES,
} from '../config/catalog';
import { PLAN_KEYS } from '../config/plans';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id.');
const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #1f5a47.');
const optionalNumber = (min: number, max: number) =>
  z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : v), z.coerce.number().min(min).max(max).optional());

/* ------------------------------- Auth -------------------------------- */

// shortcut: a short list of the most used throwaway inboxes; swap in a maintained list if sign-up abuse grows.
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamailblock.com', 'sharklasers.com',
  'grr.la', 'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.net', 'tempmailo.com', 'tempail.com', 'yopmail.com',
  'yopmail.net', '10minutemail.com', '10minutemail.net', '20minutemail.com', 'throwawaymail.com', 'trashmail.com',
  'getnada.com', 'dispostable.com', 'maildrop.cc', 'mailnesia.com', 'mintemail.com', 'fakeinbox.com', 'emailondeck.com',
  'moakt.com', 'mohmal.com', 'burnermail.io', 'spamgourmet.com', 'mailcatch.com', 'mytemp.email', 'tempinbox.com',
]);
/** True for an address at a throwaway inbox, including its subdomains (x.mailinator.com). */
export function isDisposableEmail(email: string): boolean {
  const domain = email.split('@')[1] ?? '';
  return [...DISPOSABLE_DOMAINS].some((d) => domain === d || domain.endsWith(`.${d}`));
}

const email = z.string().trim().toLowerCase().email('Enter a valid email address.').max(120);
const otpCode = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the email.');

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(60),
  email: email.refine((v) => !isDisposableEmail(v), 'Temporary email addresses cannot be used. Use your own email.'),
  password: z
    .string()
    .min(8, 'Use at least 8 characters.')
    .max(72)
    .regex(/[A-Za-z]/, 'Include at least one letter.')
    .regex(/\d/, 'Include at least one number.'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.').max(72),
});

export const otpSchema = z.object({ code: otpCode });
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ email, code: otpCode, password: registerSchema.shape.password });

/** What Razorpay Checkout hands back after a payment; checked on the server with HMAC-SHA256. */
export const paymentVerifySchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(64),
  razorpay_payment_id: z.string().trim().min(1).max(64),
  razorpay_signature: z.string().trim().regex(/^[a-f\d]{64}$/i, 'Invalid payment signature.'),
});

/* ------------------------------ Catalog ------------------------------ */

const csvEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v !== '' ? v.split(',') : Array.isArray(v) ? v : undefined),
    z.array(z.enum(values)).optional(),
  );

export const dressListQuery = z.object({
  q: z.string().trim().max(80).optional(),
  style: z.enum(STYLES).optional(),
  occasion: csvEnum(OCCASIONS),
  type: csvEnum(DRESS_TYPES),
  size: csvEnum(SIZES),
  color: z.string().trim().max(30).optional(),
  minPrice: optionalNumber(0, 1_000_000),
  maxPrice: optionalNumber(0, 1_000_000),
  featured: z.enum(['true', 'false']).optional(),
  sort: z.enum(['featured', 'newest', 'price-asc', 'price-desc', 'rating', 'popular']).default('featured'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
  exclude: z.string().trim().max(90).optional(),
});

export const sizeFinderSchema = z.object({
  heightCm: z.coerce.number().min(120, 'Height must be 120–210 cm.').max(210, 'Height must be 120–210 cm.'),
  weightKg: z.coerce.number().min(30, 'Weight must be 30–200 kg.').max(200, 'Weight must be 30–200 kg.'),
  fitPreference: z.enum(FITS).default('regular'),
  bustCm: optionalNumber(60, 160),
  waistCm: optionalNumber(50, 160),
  hipCm: optionalNumber(60, 170),
  dressId: objectId.optional(),
  save: z.boolean().optional(),
});

/* ------------------------------ Try-on ------------------------------- */

export const lookListQuery = z.object({
  mode: z.enum(['photo', 'live']).optional(),
  saved: z.enum(['true', 'all']).default('true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(30),
});

export const lookUpdateSchema = z.object({
  savedToGallery: z.boolean().optional(),
  isFavorite: z.boolean().optional(),
});

export const trackSchema = z.object({ dressId: objectId });

/* ---------------------------- Cart & orders --------------------------- */

export const cartAddSchema = z.object({
  dressId: objectId,
  size: z.enum(SIZES),
  qty: z.coerce.number().int().min(1).max(10).default(1),
});

export const cartUpdateSchema = z.object({
  qty: z.coerce.number().int().min(1).max(10).optional(),
  size: z.enum(SIZES).optional(),
});

export const cartMergeSchema = z.object({
  items: z.array(cartAddSchema).max(30),
});

export const addressSchema = z.object({
  label: z.string().trim().max(30).default('Home'),
  fullName: z.string().trim().min(2, 'Enter the recipient name.').max(80),
  phone: z.string().trim().regex(/^(\+91[\s-]?)?[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number.'),
  line1: z.string().trim().min(4, 'Enter the house and street.').max(120),
  line2: z.string().trim().max(120).default(''),
  city: z.string().trim().min(2, 'Enter the city.').max(60),
  state: z.string().trim().min(2, 'Enter the state.').max(60),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code.'),
  isDefault: z.boolean().default(false),
});

export const orderCreateSchema = z
  .object({
    addressId: objectId.optional(),
    address: addressSchema.optional(),
    paymentMethod: z.enum(PAYMENT_METHODS),
    /** The emailed code that confirms a cash on delivery order. */
    codCode: otpCode.optional(),
    idempotencyKey: z.string().trim().min(16).max(64).optional(),
  })
  .refine((v) => v.addressId || v.address, { message: 'Choose a delivery address.', path: ['addressId'] });

/* ------------------------------ Account ------------------------------ */

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^$|^(\+91[\s-]?)?[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number.')
    .optional(),
  language: z.enum(['en', 'hi']).optional(),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: registerSchema.shape.password,
});

export const measurementsSchema = z.object({
  heightCm: optionalNumber(120, 220),
  weightKg: optionalNumber(30, 200),
  bustCm: optionalNumber(60, 160),
  waistCm: optionalNumber(50, 160),
  hipCm: optionalNumber(60, 170),
  fitPreference: z.enum(FITS).default('regular'),
});

export const upgradeSchema = z.object({
  plan: z.enum(PLAN_KEYS),
  paymentMethod: z.enum(['upi', 'card']).default('upi'),
});

/* ------------------------------- Admin ------------------------------- */

export const adminDressSchema = z.object({
  name: z.string().trim().min(3, 'Enter a product name.').max(120),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,88}$/, 'Use lowercase letters, numbers and dashes.')
    .optional(),
  description: z.string().trim().max(1200).default(''),
  style: z.enum(STYLES),
  type: z.enum(DRESS_TYPES),
  occasions: z.array(z.enum(OCCASIONS)).min(1, 'Pick at least one occasion.'),
  price: z.coerce.number().int().min(1, 'Enter a price.').max(1_000_000),
  mrp: z.coerce.number().int().min(1).max(1_000_000),
  color: z.object({ name: z.string().trim().min(1).max(40), hex }),
  fabric: z.string().trim().max(120).default(''),
  care: z.string().trim().max(200).default(''),
  fit: z.enum(FITS).default('regular'),
  // Optional on update: left out, the live stock stays as it is (sales may have changed it).
  sizes: z.array(z.object({ size: z.enum(SIZES), stock: z.coerce.number().int().min(0).max(9999) })).min(1).optional(),
  tags: z.array(z.string().trim().max(30)).max(12).default([]),
  status: z.enum(DRESS_STATUSES).default('draft'),
  isFeatured: z.boolean().default(false),
  palette: z
    .object({ base: hex, trim: hex, accent: hex, pattern: z.enum(GARMENT_PATTERNS) })
    .optional(),
  anchors: z
    .object({
      shoulderY: z.coerce.number().min(0).max(1),
      shoulderSpan: z.coerce.number().min(0.05).max(1),
      hipY: z.coerce.number().min(0).max(1),
    })
    .optional(),
  /** Image URLs already on the product that should be kept (uploads add to these). */
  keepImages: z.array(z.string().max(500)).max(8).optional(),
  regenerateLayer: z.boolean().default(false),
  /**
   * The photo the AI try-on drapes: a photo the product keeps ({ url }) or one uploaded with this
   * save ({ upload }, its position among the uploaded files). Left out, the current choice stays.
   */
  aiPhoto: z.union([z.object({ url: z.string().max(500) }), z.object({ upload: z.number().int().min(0).max(7) })]).optional(),
});

export const adminDressListQuery = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(DRESS_STATUSES).optional(),
  style: z.enum(STYLES).optional(),
  source: z.enum(['seed', 'admin', 'dummyjson', 'platzi', 'feed']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const syncSchema = z
  .object({
    source: z.enum(['dummyjson', 'platzi', 'feed']),
    feedUrl: z.string().trim().url('Enter a full https:// URL.').max(500).optional(),
    publish: z.boolean().default(false),
  })
  .refine((v) => v.source !== 'feed' || (v.feedUrl && v.feedUrl.startsWith('https://')), {
    message: 'Enter the https:// URL of your JSON feed.',
    path: ['feedUrl'],
  });

export const adminOrderListQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  note: z.string().trim().max(200).default(''),
  /** Where the step happened, e.g. "Pune delivery hub". Empty gets a default for the step. */
  location: z.string().trim().max(100).default(''),
});

export const adminUserListQuery = z.object({
  q: z.string().trim().max(60).optional(),
  role: z.enum(['user', 'admin']).optional(),
  plan: z.enum(PLAN_KEYS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminUserUpdateSchema = z.object({
  role: z.enum(['user', 'admin']).optional(),
  isActive: z.boolean().optional(),
  plan: z.enum(PLAN_KEYS).optional(),
});

export const creditAdjustSchema = z.object({
  amount: z.coerce
    .number()
    .int()
    .min(-1000)
    .max(5000)
    .refine((n) => n !== 0, 'Enter a non-zero amount.'),
  reason: z.string().trim().min(3, 'Add a short reason.').max(160),
});

export const engineUpdateSchema = z.object({
  mode: z.enum(ENGINE_MODES),
});

export const analyticsQuery = z.object({
  range: z.coerce.number().int().refine((n) => [7, 30, 90].includes(n), 'Range must be 7, 30 or 90 days.').default(30),
});
