import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { FITS, SIZES, type Fit, type Size } from '../config/catalog';
import { PLAN_KEYS, type PlanKey } from '../config/plans';

export type Role = 'user' | 'admin';
export type Language = 'en' | 'hi';

export interface IAddress {
  _id: Types.ObjectId;
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
}

export interface IMeasurements {
  heightCm: number | null;
  weightKg: number | null;
  bustCm: number | null;
  waistCm: number | null;
  hipCm: number | null;
  fitPreference: Fit;
  suggestedSize: Size | null;
}

export type OtpPurpose = 'verify' | 'reset' | 'cod';

/** The one emailed code a user may hold (sign-up check, password reset or a cash on delivery order). Only its hash is stored. */
export interface IOtp {
  purpose: OtpPurpose;
  hash: string;
  expiresAt: Date;
  attempts: number;
  sentAt: Date;
  /** Set once the email service accepted the email; until then nobody is told that a code was sent. */
  delivered: boolean;
}

export interface IUser {
  name: string;
  email: string;
  password: string;
  /** Orders and photo try-on credits need a confirmed email. */
  emailVerified: boolean;
  otp?: IOtp;
  role: Role;
  isActive: boolean;
  /** Part of every session token; raising it signs out all sessions (done on a password change). */
  tokenVersion: number;
  language: Language;
  phone: string;
  lastLoginAt: Date | null;
  measurements: IMeasurements;
  addresses: IAddress[];
  wishlist: Types.ObjectId[];
  subscription: {
    plan: PlanKey;
    status: 'active' | 'cancelled';
    startedAt: Date;
    renewsAt: Date;
  };
  credits: {
    /** Photo try-ons included in the current period. */
    allowance: number;
    used: number;
    /** Extra credits granted by an admin; they never expire. */
    bonus: number;
    periodStart: Date;
    periodEnd: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<IUser>;

const addressSchema = new Schema<IAddress>(
  {
    label: { type: String, trim: true, maxlength: 30, default: 'Home' },
    fullName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 15 },
    line1: { type: String, required: true, trim: true, maxlength: 120 },
    line2: { type: String, trim: true, maxlength: 120, default: '' },
    city: { type: String, required: true, trim: true, maxlength: 60 },
    state: { type: String, required: true, trim: true, maxlength: 60 },
    pincode: { type: String, required: true, trim: true, match: /^\d{6}$/ },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true },
);

function nextMonth(from: Date): Date {
  const d = new Date(from);
  d.setMonth(d.getMonth() + 1);
  return d;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    password: { type: String, required: true, select: false },
    emailVerified: { type: Boolean, default: false },
    otp: {
      type: new Schema<IOtp>(
        {
          purpose: { type: String, enum: ['verify', 'reset', 'cod'], required: true },
          hash: { type: String, required: true },
          expiresAt: { type: Date, required: true },
          attempts: { type: Number, default: 0 },
          sentAt: { type: Date, required: true },
          delivered: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      select: false,
    },
    role: { type: String, enum: ['user', 'admin'], default: 'user', index: true },
    isActive: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    language: { type: String, enum: ['en', 'hi'], default: 'en' },
    phone: { type: String, trim: true, maxlength: 15, default: '' },
    lastLoginAt: { type: Date, default: null },
    measurements: {
      heightCm: { type: Number, min: 120, max: 220, default: null },
      weightKg: { type: Number, min: 30, max: 200, default: null },
      bustCm: { type: Number, min: 60, max: 160, default: null },
      waistCm: { type: Number, min: 50, max: 160, default: null },
      hipCm: { type: Number, min: 60, max: 170, default: null },
      fitPreference: { type: String, enum: FITS as unknown as string[], default: 'regular' },
      suggestedSize: { type: String, enum: [...SIZES, null] as unknown as string[], default: null },
    },
    addresses: { type: [addressSchema], default: [] },
    wishlist: [{ type: Schema.Types.ObjectId, ref: 'Dress' }],
    subscription: {
      plan: { type: String, enum: PLAN_KEYS as unknown as string[], default: 'free' },
      status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
      startedAt: { type: Date, default: () => new Date() },
      renewsAt: { type: Date, default: () => nextMonth(new Date()) },
    },
    credits: {
      allowance: { type: Number, default: 10, min: 0 },
      used: { type: Number, default: 0, min: 0 },
      bonus: { type: Number, default: 0, min: 0 },
      periodStart: { type: Date, default: () => new Date() },
      periodEnd: { type: Date, default: () => nextMonth(new Date()) },
    },
  },
  { timestamps: true },
);

userSchema.index({ createdAt: -1 });
userSchema.index({ 'subscription.plan': 1 });

export const User: Model<IUser> = model<IUser>('User', userSchema);
