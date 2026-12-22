import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';
import { Payment, type IPayment } from '../models/misc';
import { Order, trackingFields, type OrderDocument } from '../models/Order';
import { User } from '../models/User';
import { ApiError } from '../utils/ApiError';
import { startPlan } from './credits';
import { sendOrderEmail } from './mailer';

/** What the browser needs to open Razorpay Checkout. */
export interface CheckoutInfo {
  razorpayOrderId: string;
  amount: number;
  currency: 'INR';
  keyId: string;
}

/**
 * True when there are no Razorpay keys and the payment is simulated (development and tests).
 * Production without keys refuses, so nobody gets a paid plan or a paid order for free.
 */
export function onlinePaymentsSimulated(): boolean {
  if (env.payments.keyId && env.payments.keySecret) return false;
  if (env.isProduction) throw new ApiError(503, 'Online payments are not set up yet. Choose cash on delivery.');
  return true;
}

/** HMAC-SHA256 of the payload with the secret, compared in constant time. */
export function signatureMatches(payload: string | Buffer, signature: string, secret: string): boolean {
  if (!secret) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('hex'));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const checkoutOf = (payment: Pick<IPayment, 'gatewayOrderId' | 'amount' | 'currency'>): CheckoutInfo => ({
  razorpayOrderId: payment.gatewayOrderId,
  amount: payment.amount,
  currency: payment.currency,
  keyId: env.payments.keyId,
});

/** Creates a Razorpay order for an amount (paise) the server worked out, and records it. */
export async function openPayment(spec: Pick<IPayment, 'user' | 'purpose' | 'order' | 'plan' | 'amount'>): Promise<CheckoutInfo> {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.payments.keyId}:${env.payments.keySecret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: spec.amount, currency: 'INR', notes: { purpose: spec.purpose, user: String(spec.user) } }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok) throw new ApiError(502, 'The payment service did not answer. Try again in a moment.');
  const { id } = (await res.json()) as { id: string };
  return checkoutOf(await Payment.create({ ...spec, gatewayOrderId: id }));
}

/** The open Razorpay order of a shop order that still waits for its payment, if any. */
export async function pendingCheckout(order: OrderDocument): Promise<CheckoutInfo | null> {
  if (order.status !== 'placed' || order.payment.status !== 'pending') return null;
  const payment = await Payment.findOne({ order: order._id, status: 'created' });
  return payment ? checkoutOf(payment) : null;
}

/**
 * Applies a verified payment once: marks it paid, then confirms the order or starts the plan.
 * The checkout callback and the webhook may both arrive; only the first one changes anything.
 */
export async function settlePayment(gatewayOrderId: string, gatewayPaymentId: string) {
  const payment = await Payment.findOneAndUpdate({ gatewayOrderId, status: 'created' }, { $set: { status: 'paid', gatewayPaymentId } }, { new: true });
  if (!payment) return Payment.findOne({ gatewayOrderId });

  if (payment.purpose === 'plan' && payment.plan) {
    const user = await User.findById(payment.user);
    if (user) await startPlan(user, payment.plan, `Razorpay ${gatewayPaymentId}`);
    return payment;
  }
  const confirmed = await Order.findOneAndUpdate(
    { _id: payment.order, status: 'placed', 'payment.status': 'pending' },
    {
      $set: { status: 'confirmed', 'payment.status': 'paid', 'payment.reference': gatewayPaymentId, ...trackingFields() },
      $push: { timeline: { status: 'confirmed', at: new Date(), note: 'Online payment verified.' } },
    },
    { new: true },
  );
  // For the shopper the order is placed now that it is paid, so this is their order confirmation.
  if (confirmed) void sendOrderEmail(confirmed, 'placed');
  else {
    console.warn(`[payments] ${gatewayPaymentId} was paid for an order that no longer waits for payment (${String(payment.order)}). Refund it from the Razorpay dashboard.`);
  }
  return payment;
}
