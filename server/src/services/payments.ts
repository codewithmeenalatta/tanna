import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';
import { Payment, type IPayment } from '../models/misc';
import { Order, trackingFields, type OrderDocument } from '../models/Order';
import { User } from '../models/User';
import { ApiError } from '../utils/ApiError';
import { reasonOf } from '../utils/text';
import { startPlan } from './credits';
import { sendOrderConfirmation } from './orderConfirmation';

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

type PaymentProblem = 'PAYMENT_KEYS_REJECTED' | 'PAYMENT_REFUSED' | 'PAYMENT_TIMEOUT' | 'PAYMENT_UNREACHABLE';

/** What the shopper reads for each problem. The log has Razorpay's own words. */
const PROBLEM_TEXT: Record<PaymentProblem, string> = {
  PAYMENT_KEYS_REJECTED: 'Online payments are not working at the moment',
  PAYMENT_REFUSED: 'The payment service did not accept this payment',
  PAYMENT_TIMEOUT: 'The payment service took too long to answer',
  PAYMENT_UNREACHABLE: 'The payment service could not be reached',
};

class RazorpayError extends Error {
  constructor(
    readonly code: PaymentProblem,
    message: string,
  ) {
    super(message);
  }
}

const RAZORPAY_TIMEOUT_MS = 10_000;

interface RazorpayAnswer {
  id?: string;
  error?: { code?: string; description?: string };
}

/** Calls Razorpay. Throws a RazorpayError saying exactly what went wrong, never with the keys in it. */
async function razorpay(path: string, body?: object): Promise<RazorpayAnswer> {
  let status: number;
  let text: string;
  try {
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.payments.keyId}:${env.payments.keySecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new RazorpayError('PAYMENT_TIMEOUT', `Razorpay did not answer within ${RAZORPAY_TIMEOUT_MS / 1000} seconds.`);
    }
    throw new RazorpayError('PAYMENT_UNREACHABLE', `Razorpay could not be reached: ${reasonOf(err)}`);
  }
  let answer: RazorpayAnswer | null;
  try {
    answer = JSON.parse(text) as RazorpayAnswer | null;
  } catch {
    answer = null; // An error page. The status says enough.
  }
  if (status < 400 && answer) return answer;

  const { code = 'no code', description = 'no reason given' } = answer?.error ?? {};
  const said = `Razorpay answered HTTP ${status}, ${code}: ${description}`;
  // Razorpay reports wrong keys as 401, or as 400 with this description.
  if (status === 401 || /authentication failed|api key/i.test(description)) {
    throw new RazorpayError('PAYMENT_KEYS_REJECTED', `${said}. Check that RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET belong to the same key pair.`);
  }
  throw new RazorpayError('PAYMENT_REFUSED', said);
}

/** Start-up check: logs whether Razorpay accepts the configured keys, so a wrong pair shows before a shopper finds it. */
export async function checkRazorpayKeys(): Promise<void> {
  const { keyId, keySecret } = env.payments;
  if (!keyId || !keySecret) return;
  try {
    await razorpay('/orders?count=1');
    console.log(`[payments] Razorpay accepted the ${keyId.startsWith('rzp_live_') ? 'live' : 'test'} keys.`);
  } catch (err) {
    console.error(`[payments] Online payments will fail. ${reasonOf(err)}`);
  }
}

/** Creates a Razorpay order for an amount (paise) the server worked out, and records it. */
export async function openPayment(spec: Pick<IPayment, 'user' | 'purpose' | 'order' | 'plan' | 'amount'>): Promise<CheckoutInfo> {
  try {
    const { id } = await razorpay('/orders', { amount: spec.amount, currency: 'INR', notes: { purpose: spec.purpose, user: String(spec.user) } });
    if (!id) throw new RazorpayError('PAYMENT_REFUSED', 'Razorpay answered HTTP 200 without an order id.');
    return checkoutOf(await Payment.create({ ...spec, gatewayOrderId: id }));
  } catch (err) {
    if (!(err instanceof RazorpayError)) throw err;
    console.error(`[payments] Could not open a payment of ${spec.amount} paise. ${err.message}`);
    const next = spec.purpose === 'order' ? 'Try again in a moment, or choose cash on delivery.' : 'Try again in a moment.';
    throw new ApiError(503, `${PROBLEM_TEXT[err.code]}, so nothing was charged. ${next}`, undefined, err.code);
  }
}

/** The open Razorpay order of a shop order that still waits for its payment, if any. */
export async function pendingCheckout(order: OrderDocument): Promise<CheckoutInfo | null> {
  if (order.status !== 'placed' || order.payment.status !== 'pending') return null;
  const payment = await Payment.findOne({ order: order._id, status: 'created' });
  return payment ? checkoutOf(payment) : null;
}

/**
 * Applies a verified payment once: marks it paid, then confirms the order or starts the plan.
 * The checkout callback and the webhook may both arrive; only the first one changes anything. A later
 * one still sends the confirmation email if the first attempt at it failed.
 */
export async function settlePayment(gatewayOrderId: string, gatewayPaymentId: string) {
  const payment = await Payment.findOneAndUpdate({ gatewayOrderId, status: 'created' }, { $set: { status: 'paid', gatewayPaymentId } }, { new: true });
  if (!payment) {
    const settled = await Payment.findOne({ gatewayOrderId });
    if (settled?.order) void sendOrderConfirmation(settled.order);
    return settled;
  }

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
  if (confirmed) void sendOrderConfirmation(confirmed._id);
  else {
    console.warn(`[payments] ${gatewayPaymentId} was paid for an order that no longer waits for payment (${String(payment.order)}). Refund it from the Razorpay dashboard.`);
  }
  return payment;
}
