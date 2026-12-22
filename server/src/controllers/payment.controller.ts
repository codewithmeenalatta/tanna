import type { Request, Response } from 'express';
import type { z } from 'zod';
import { env } from '../config/env';
import { currentUser } from '../middlewares/auth';
import { Payment } from '../models/misc';
import { Order } from '../models/Order';
import { User } from '../models/User';
import { settlePayment, signatureMatches } from '../services/payments';
import { userView } from '../services/views';
import { ApiError } from '../utils/ApiError';
import { ok } from '../utils/respond';
import type { paymentVerifySchema } from '../validators/schemas';

/** Razorpay Checkout's handler result: the signature must match HMAC-SHA256(order_id|payment_id, key secret). */
export async function verifyPayment(req: Request, res: Response) {
  const user = currentUser(req);
  const body = req.body as z.infer<typeof paymentVerifySchema>;
  if (!signatureMatches(`${body.razorpay_order_id}|${body.razorpay_payment_id}`, body.razorpay_signature, env.payments.keySecret)) {
    throw ApiError.badRequest('This payment could not be verified, so nothing was confirmed. Contact us if money left your account.');
  }
  if (!(await Payment.exists({ gatewayOrderId: body.razorpay_order_id, user: user._id }))) throw ApiError.notFound('Payment not found.');

  const payment = await settlePayment(body.razorpay_order_id, body.razorpay_payment_id);
  if (payment?.purpose === 'plan') {
    const fresh = await User.findById(user._id);
    return ok(res, { purpose: 'plan', user: fresh ? userView(fresh) : null }, 200, 'Payment verified. Your plan is active.');
  }
  return ok(res, { purpose: 'order', order: await Order.findById(payment?.order) }, 200, 'Payment verified. Your order is confirmed.');
}

/** Backup for a closed tab: Razorpay calls this with X-Razorpay-Signature = HMAC-SHA256(raw body, webhook secret). */
export async function razorpayWebhook(req: Request, res: Response) {
  const signature = String(req.headers['x-razorpay-signature'] ?? '');
  if (!req.rawBody || !signatureMatches(req.rawBody, signature, env.payments.webhookSecret)) throw ApiError.badRequest('Invalid webhook signature.');
  const event = req.body as { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string } } } };
  const entity = event.payload?.payment?.entity;
  if ((event.event === 'payment.captured' || event.event === 'order.paid') && entity?.id && entity.order_id) {
    await settlePayment(entity.order_id, entity.id);
  }
  return ok(res, { received: true });
}
