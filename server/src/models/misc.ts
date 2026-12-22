import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { ENGINE_MODES, SIZES, type EngineMode, type Size } from '../config/catalog';
import { PLAN_KEYS, type PlanKey } from '../config/plans';

/* ------------------------------------------------------------------ */
/* Cart: one per signed-in user (guests keep theirs in localStorage)   */
/* ------------------------------------------------------------------ */

export interface ICartItem {
  _id: Types.ObjectId;
  dress: Types.ObjectId;
  size: Size;
  qty: number;
}

export interface ICart {
  user: Types.ObjectId;
  items: ICartItem[];
  updatedAt: Date;
}

const cartSchema = new Schema<ICart>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [
      new Schema<ICartItem>({
        dress: { type: Schema.Types.ObjectId, ref: 'Dress', required: true },
        size: { type: String, enum: SIZES as unknown as string[], required: true },
        qty: { type: Number, min: 1, max: 10, default: 1 },
      }),
    ],
  },
  { timestamps: true },
);

export const Cart: Model<ICart> = model<ICart>('Cart', cartSchema);
export type CartDocument = HydratedDocument<ICart>;

/* ------------------------------------------------------------------ */
/* Credit ledger: every grant, use, refund and admin adjustment        */
/* ------------------------------------------------------------------ */

export interface ICreditTxn {
  user: Types.ObjectId;
  kind: 'grant' | 'use' | 'refund' | 'adjust' | 'reset';
  amount: number;
  reason: string;
  look: Types.ObjectId | null;
  by: Types.ObjectId | null;
  createdAt: Date;
}

const creditTxnSchema = new Schema<ICreditTxn>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['grant', 'use', 'refund', 'adjust', 'reset'], required: true },
    amount: { type: Number, required: true },
    reason: { type: String, default: '', maxlength: 200 },
    look: { type: Schema.Types.ObjectId, ref: 'TryOnLook', default: null },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
creditTxnSchema.index({ user: 1, createdAt: -1 });

export const CreditTxn: Model<ICreditTxn> = model<ICreditTxn>('CreditTxn', creditTxnSchema);

/* ------------------------------------------------------------------ */
/* Online payments: one per Razorpay order (a shop order or a plan)    */
/* ------------------------------------------------------------------ */

export interface IPayment {
  user: Types.ObjectId;
  purpose: 'order' | 'plan';
  order: Types.ObjectId | null;
  plan: PlanKey | null;
  /** In paise, worked out on the server from the database, never from the browser. */
  amount: number;
  currency: 'INR';
  gatewayOrderId: string;
  gatewayPaymentId: string;
  status: 'created' | 'paid';
  createdAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: { type: String, enum: ['order', 'plan'], required: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    plan: { type: String, enum: [...PLAN_KEYS, null] as unknown as string[], default: null },
    amount: { type: Number, required: true, min: 100 },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    gatewayOrderId: { type: String, required: true, unique: true },
    gatewayPaymentId: { type: String, default: '' },
    status: { type: String, enum: ['created', 'paid'], default: 'created' },
  },
  { timestamps: true },
);

export const Payment: Model<IPayment> = model<IPayment>('Payment', paymentSchema);

/* ------------------------------------------------------------------ */
/* Engine settings: a single document the admin edits                  */
/* ------------------------------------------------------------------ */

export interface IEngineSettings {
  key: 'global';
  mode: EngineMode;
  updatedBy: Types.ObjectId | null;
  updatedAt: Date;
}

const engineSettingsSchema = new Schema<IEngineSettings>(
  {
    key: { type: String, enum: ['global'], default: 'global', unique: true },
    mode: { type: String, enum: ENGINE_MODES as unknown as string[], default: 'auto' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

export const EngineSettings: Model<IEngineSettings> = model<IEngineSettings>('EngineSettings', engineSettingsSchema);

/* ------------------------------------------------------------------ */
/* Catalog sync runs (external fashion API imports)                    */
/* ------------------------------------------------------------------ */

export interface ISyncRun {
  source: 'dummyjson' | 'platzi' | 'feed';
  feedUrl: string;
  status: 'running' | 'done' | 'failed';
  publish: boolean;
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  startedBy: Types.ObjectId | null;
  finishedAt: Date | null;
  createdAt: Date;
}

const syncRunSchema = new Schema<ISyncRun>(
  {
    source: { type: String, enum: ['dummyjson', 'platzi', 'feed'], required: true },
    feedUrl: { type: String, default: '' },
    status: { type: String, enum: ['running', 'done', 'failed'], default: 'running' },
    publish: { type: Boolean, default: false },
    fetched: { type: Number, default: 0 },
    created: { type: Number, default: 0 },
    updated: { type: Number, default: 0 },
    skipped: { type: Number, default: 0 },
    errors: { type: [String], default: [] },
    startedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, suppressReservedKeysWarning: true },
);
syncRunSchema.index({ createdAt: -1 });

export const SyncRun: Model<ISyncRun> = model<ISyncRun>('SyncRun', syncRunSchema);
