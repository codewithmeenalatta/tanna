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
};

/** Emails a 6-digit code. Without SMTP, development prints it to the console; production refuses. */
export async function sendOtpEmail(to: string, code: string, purpose: OtpPurpose): Promise<void> {
  const text = `Your code is ${code}. It works for 10 minutes. If you did not ask for it, you can ignore this email.`;
  if (transport) {
    await transport.sendMail({ from: `"Taana" <${env.smtp.user || `no-reply@${env.smtp.host}`}>`, to, subject: SUBJECTS[purpose], text });
    return;
  }
  if (env.isProduction) throw new ApiError(503, 'Email is not set up on this server yet, so no code could be sent.');
  console.log(`\n[mail] ${SUBJECTS[purpose]} for ${to}: ${code}  (SMTP is not set, so the code is shown here)\n`);
}

const ORDER_NEWS: Record<IOrder['status'], { subject: string; line: string }> = {
  placed: { subject: 'Order {n} placed', line: 'Thank you. We have your order and will confirm it shortly.' },
  confirmed: { subject: 'Order {n} confirmed', line: 'Your order is confirmed and is being prepared.' },
  packed: { subject: 'Order {n} is packed', line: 'Your order is packed and will be handed to the courier soon.' },
  shipped: { subject: 'Order {n} has shipped', line: 'Your order is on its way.' },
  out_for_delivery: { subject: 'Order {n} is out for delivery', line: 'Your order will reach you today.' },
  delivered: { subject: 'Order {n} was delivered', line: 'Your order was delivered. Size exchanges are open for 15 days.' },
  cancelled: { subject: 'Order {n} was cancelled', line: 'Your order was cancelled. If you paid online, the money goes back to the same payment method.' },
};

const rupees = (n: number) => `Rs. ${n.toLocaleString('en-IN')}`;

/** The order email for the order's current status, as plain text. */
export function orderEmail(order: Pick<IOrder, 'number' | 'status' | 'items' | 'total' | 'expectedBy'>, name: string): { subject: string; text: string } {
  const news = ORDER_NEWS[order.status];
  const link = `${env.clientOrigins[0]}/account/orders/${order.number}`;
  const items = order.items.map((i) => `- ${i.name}, size ${i.size}, qty ${i.qty}: ${rupees(i.unitPrice * i.qty)}`);
  const expected = ['placed', 'confirmed', 'packed', 'shipped'].includes(order.status)
    ? `Expected by ${new Date(order.expectedBy).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}.`
    : '';
  const text = [`Hi ${name.split(' ')[0]},`, '', news.line, expected, '', ...items, `Total: ${rupees(order.total)}`, '', `Track your order: ${link}`, '', 'Taana']
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
  return { subject: news.subject.replace('{n}', order.number), text };
}

/** Emails the shopper about an order's current status. Never throws: a lost email must not fail the order. */
export async function sendOrderEmail(order: IOrder): Promise<void> {
  try {
    const user = await User.findById(order.user, 'email name').lean();
    if (!user) return;
    const { subject, text } = orderEmail(order, user.name);
    if (!transport) {
      if (!env.isProduction && !env.isTest) console.log(`[mail] "${subject}" for ${user.email} (SMTP is not set, so it was not sent)`);
      return;
    }
    await transport.sendMail({ from: `"Taana" <${env.smtp.user || `no-reply@${env.smtp.host}`}>`, to: user.email, subject, text });
  } catch (err) {
    console.warn(`[mail] Email for order ${order.number} failed:`, err instanceof Error ? err.message : err);
  }
}
