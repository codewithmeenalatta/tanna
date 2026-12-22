import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { ORDER_STATUSES, PAYMENT_METHODS, SIZES, type OrderStatus, type PaymentMethod, type Size } from '../config/catalog';

export interface IOrderItem {
  dress: Types.ObjectId;
  slug: string;
  name: string;
  image: string;
  size: Size;
  qty: number;
  unitPrice: number;
  mrp: number;
}

export interface IShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
}

export interface IOrder {
  number: string;
  user: Types.ObjectId;
  items: IOrderItem[];
  address: IShippingAddress;
  subtotal: number;
  shipping: number;
  discount: number;
  total: number;
  payment: {
    method: PaymentMethod;
    status: 'pending' | 'paid' | 'refunded';
    reference: string;
  };
  status: OrderStatus;
  timeline: { status: OrderStatus; at: Date; note: string }[];
  expectedBy: Date;
  /** Sent by the checkout page, once per checkout attempt, so a retried request returns the same order. */
  idempotencyKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<IOrder>;

const orderSchema = new Schema<IOrder>(
  {
    number: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: [
      new Schema<IOrderItem>(
        {
          dress: { type: Schema.Types.ObjectId, ref: 'Dress', required: true },
          slug: { type: String, required: true },
          name: { type: String, required: true },
          image: { type: String, default: '' },
          size: { type: String, enum: SIZES as unknown as string[], required: true },
          qty: { type: Number, required: true, min: 1, max: 10 },
          unitPrice: { type: Number, required: true, min: 0 },
          mrp: { type: Number, required: true, min: 0 },
        },
        { _id: false },
      ),
    ],
    address: {
      fullName: { type: String, required: true },
      phone: { type: String, required: true },
      line1: { type: String, required: true },
      line2: { type: String, default: '' },
      city: { type: String, required: true },
      state: { type: String, required: true },
      pincode: { type: String, required: true },
    },
    subtotal: { type: Number, required: true, min: 0 },
    shipping: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    payment: {
      method: { type: String, enum: PAYMENT_METHODS as unknown as string[], required: true },
      status: { type: String, enum: ['pending', 'paid', 'refunded'], default: 'pending' },
      reference: { type: String, default: '' },
    },
    status: { type: String, enum: ORDER_STATUSES as unknown as string[], default: 'placed', index: true },
    timeline: [
      new Schema(
        {
          status: { type: String, enum: ORDER_STATUSES as unknown as string[], required: true },
          at: { type: Date, default: () => new Date() },
          note: { type: String, default: '', maxlength: 200 },
        },
        { _id: false },
      ),
    ],
    expectedBy: { type: Date, required: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
  },
  { timestamps: true },
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ createdAt: -1 });

export const Order: Model<IOrder> = model<IOrder>('Order', orderSchema);
