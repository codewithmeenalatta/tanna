import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { ORDER_STATUSES, PAYMENT_METHODS, SIZES, type OrderStatus, type PaymentMethod, type Size } from '../config/catalog';
import { randomId } from '../utils/text';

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
  /** Every step the order went through, with its exact time: the tracking history. */
  timeline: { status: OrderStatus; at: Date; note: string; location: string }[];
  /** Expected delivery date. */
  expectedBy: Date;
  /** Expected date the order leaves the warehouse. Orders placed before this field existed have none. */
  estimatedShipDate?: Date;
  /** The courier and its tracking (AWB) number, both set once the order is confirmed. */
  courierName: string;
  trackingNumber: string;
  /** Claimed before the confirmation email goes out, so it is sent once (services/orderConfirmation.ts). */
  confirmationEmailSent: boolean;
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
          location: { type: String, default: '', maxlength: 100 },
        },
        { _id: false },
      ),
    ],
    expectedBy: { type: Date, required: true },
    estimatedShipDate: Date,
    courierName: { type: String, default: '' },
    trackingNumber: { type: String, default: '' },
    confirmationEmailSent: { type: Boolean, default: false },
    idempotencyKey: { type: String, unique: true, sparse: true },
  },
  { timestamps: true },
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ createdAt: -1 });

export const COURIER = 'Taana Express';

/** The courier and a fresh tracking (AWB) number, for the write that confirms an order. */
export const trackingFields = () => ({ courierName: COURIER, trackingNumber: `TN-IN-${randomId(4).toUpperCase()}` });

export const Order: Model<IOrder> = model<IOrder>('Order', orderSchema);
