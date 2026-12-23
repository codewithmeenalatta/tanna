import type { Types } from 'mongoose';
import { Order } from '../models/Order';
import { reasonOf } from '../utils/text';
import { sendOrderEmail } from './mailer';

/**
 * Emails "Order placed successfully" once per order. The flag is claimed in one write before sending,
 * so the checkout page and Razorpay's webhook, arriving together, cannot both send it. A failed email
 * frees the flag, and the next of them to arrive tries again. Only cash on delivery and paid orders
 * qualify. Callers do not wait for it (`void`), and it never throws.
 */
export async function sendOrderConfirmation(orderId: Types.ObjectId): Promise<void> {
  try {
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        confirmationEmailSent: { $ne: true },
        status: { $ne: 'cancelled' },
        $or: [{ 'payment.method': 'cod' }, { 'payment.status': 'paid' }],
      },
      { $set: { confirmationEmailSent: true } },
      { new: true },
    );
    if (order && !(await sendOrderEmail(order, 'placed'))) {
      await Order.updateOne({ _id: orderId }, { $set: { confirmationEmailSent: false } });
    }
  } catch (err) {
    console.error(`[mail] Order confirmation for ${String(orderId)} failed:`, reasonOf(err));
  }
}
