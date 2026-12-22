import nodemailer from 'nodemailer';
import { env } from '../config/env';
import type { IOrder } from '../models/Order';
import { User, type OtpPurpose } from '../models/User';
import { ApiError } from '../utils/ApiError';

const transport = env.smtp.host
  ? nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    })
  : null;

const SUBJECTS: Record<OtpPurpose, string> = {
  verify: 'Your Taana sign-up code',
  reset: 'Your Taana password reset code',
  cod: 'Your Taana code to confirm cash on delivery',
};

/** Emails a 6-digit code. Without SMTP, development prints it to the console; production refuses. */
export async function sendOtpEmail(to: string, code: string, purpose: OtpPurpose, minutes = 10): Promise<void> {
  const what = purpose === 'cod' ? 'To place your cash on delivery order, enter this code at checkout: ' : 'Your code is ';
  const text = `${what}${code}. It works for ${minutes} minutes. If you did not ask for it, you can ignore this email.`;
  if (transport) {
    await transport.sendMail({ from: `"Taana" <${env.smtp.user || `no-reply@${env.smtp.host}`}>`, to, subject: SUBJECTS[purpose], text });
    return;
  }
  if (env.isProduction) throw new ApiError(503, 'Email is not set up on this server yet, so no code could be sent.');
  console.log(`\n[mail] ${SUBJECTS[purpose]} for ${to}: ${code}  (SMTP is not set, so the code is shown here)\n`);
}

const ORDER_NEWS: Record<IOrder['status'], { subject: string; line: string }> = {
  placed: { subject: 'Order {n} placed successfully', line: 'Thank you for your order. Here are the details.' },
  confirmed: { subject: 'Order {n} confirmed', line: 'Your order is confirmed and is being prepared.' },
  packed: { subject: 'Order {n} is packed', line: 'Your order is packed and will be handed to the courier soon.' },
  shipped: { subject: 'Order {n} has shipped', line: 'Your order is on its way.' },
  out_for_delivery: { subject: 'Order {n} is out for delivery', line: 'Your order will reach you today.' },
  delivered: { subject: 'Order {n} was delivered', line: 'Your order was delivered. Size exchanges are open for 15 days.' },
  cancelled: { subject: 'Order {n} was cancelled', line: 'Your order {n} was cancelled.' },
};

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

type EmailedOrder = Pick<IOrder, 'number' | 'status' | 'items' | 'shipping' | 'total' | 'expectedBy' | 'payment' | 'address' | 'timeline'>;

/**
 * An order email as plain text. `event` is the order's status, or 'placed' for the confirmation an
 * online order gets once its payment is verified. The placed email has everything; the rest are short.
 */
export function orderEmail(order: EmailedOrder, name: string, event: IOrder['status'] = order.status): { subject: string; text: string } {
  const news = ORDER_NEWS[event];
  const link = `${env.clientOrigins[0]}/account/orders/${order.number}`;
  const expected = ['placed', 'confirmed', 'packed', 'shipped'].includes(event)
    ? `Expected by ${new Date(order.expectedBy).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}.`
    : '';
  let body: string[];
  if (event === 'placed') {
    const { method } = order.payment;
    const a = order.address;
    body = [
      `Order ID: ${order.number}`,
      `Payment: ${method === 'cod' ? `Cash on delivery. Please keep ${rupees(order.total)} ready when it arrives.` : `Paid online (${method === 'upi' ? 'UPI' : 'card'})`}`,
      expected,
      '',
      ...order.items.map((i) => `- ${i.name}, size ${i.size}, qty ${i.qty}: ${rupees(i.unitPrice * i.qty)}`),
      `Shipping: ${order.shipping === 0 ? 'Free' : rupees(order.shipping)}`,
      `Total: ${rupees(order.total)}`,
      '',
      'Delivering to:',
      `${a.fullName}, ${a.phone}`,
      [a.line1, a.line2].filter(Boolean).join(', '),
      `${a.city}, ${a.state} ${a.pincode}`,
    ];
  } else if (event === 'cancelled') {
    const reason = order.timeline.at(-1)?.note ?? '';
    const refund = order.payment.status === 'refunded' ? `The ${rupees(order.total)} you paid goes back to the same payment method within 5 to 7 working days.` : '';
    body = [reason, refund];
  } else {
    body = [expected];
  }
  const text = [`Hi ${name.split(' ')[0]},`, '', news.line.replace('{n}', order.number), ...body, '', `Track your order: ${link}`, '', 'Taana']
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
  return { subject: news.subject.replace('{n}', order.number), text };
}

/** Emails the shopper about an order (see orderEmail). Never throws: a lost email must not fail the order. */
export async function sendOrderEmail(order: IOrder, event: IOrder['status'] = order.status): Promise<void> {
  try {
    const user = await User.findById(order.user, 'email name').lean();
    if (!user) return;
    const { subject, text } = orderEmail(order, user.name, event);
    if (!transport) {
      if (!env.isProduction && !env.isTest) console.log(`[mail] "${subject}" for ${user.email} (SMTP is not set, so it was not sent)`);
      return;
    }
    await transport.sendMail({ from: `"Taana" <${env.smtp.user || `no-reply@${env.smtp.host}`}>`, to: user.email, subject, text });
  } catch (err) {
    console.warn(`[mail] Email for order ${order.number} failed:`, err instanceof Error ? err.message : err);
  }
}
