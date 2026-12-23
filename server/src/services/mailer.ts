import nodemailer from 'nodemailer';
import { env } from '../config/env';
import type { IOrder } from '../models/Order';
import { User, type OtpPurpose } from '../models/User';
import { ApiError } from '../utils/ApiError';
import { day, dayTime, reasonOf } from '../utils/text';

/* -------------------------------- Sending -------------------------------- */

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Splits "Name <address>" into its parts. `name` wins over the one in the address; without either it is Taana. */
function mailbox(value: string, name = ''): { name: string; email: string } {
  const match = /^(.*)<([^<>]+)>$/.exec(value.trim());
  return { name: name || match?.[1]?.replace(/"/g, '').trim() || 'Taana', email: (match?.[2] ?? value).trim() };
}

/** Sends over HTTPS (port 443), which works where the SMTP ports are blocked. */
async function sendViaBrevo(mail: Mail): Promise<void> {
  if (!env.brevo.sender) throw new Error('Brevo needs a sender: set BREVO_SENDER_EMAIL to an address verified in Brevo.');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.brevo.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: mailbox(env.brevo.sender, env.brevo.senderName), to: [{ email: mail.to }], subject: mail.subject, htmlContent: mail.html, textContent: mail.text }),
    signal: AbortSignal.timeout(env.mail.timeoutMs),
  }).catch((err: unknown) => {
    throw new Error(`Brevo did not answer: ${reasonOf(err)}`);
  });
  if (res.ok) return;
  const answer = await res.text().catch(() => '');
  throw new Error(`Brevo refused the email (HTTP ${res.status}): ${answer.slice(0, 300) || 'no reason given'}`);
}

async function sendViaSmtp(mail: Mail): Promise<void> {
  const { host, port, user, pass, from } = env.smtp;
  const { timeoutMs } = env.mail;
  const sending = nodemailer
    .createTransport({
      host,
      port,
      secure: port === 465,
      auth: user ? { user, pass } : undefined,
      dnsTimeout: timeoutMs,
      connectionTimeout: timeoutMs,
      greetingTimeout: timeoutMs,
      socketTimeout: timeoutMs,
    })
    .sendMail({ ...mail, from: { name: mailbox(from).name, address: from ? mailbox(from).email : user || `no-reply@${host}` } });
  // Each limit above covers one step; this one covers the whole conversation with the server.
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${host}:${port} took longer than ${timeoutMs / 1000} seconds`)), timeoutMs);
  });
  await Promise.race([sending, deadline]).finally(() => clearTimeout(timer));
}

/** Sends one email, or returns false when no email service is set up. Throws when the service fails. */
async function deliver(mail: Mail): Promise<boolean> {
  if (env.brevo.apiKey) await sendViaBrevo(mail);
  else if (env.smtp.host) await sendViaSmtp(mail);
  else return false;
  return true;
}

/* ----------------------------- Branded HTML ----------------------------- */

const C = { green: '#1b4332', cream: '#f6f1e8', card: '#fffdf8', ink: '#221e1b', muted: '#6e645b', line: '#e3d9c8' };
const SERIF = "Georgia,'Times New Roman',serif";

/** Escapes text for HTML: names, addresses and product names come from shoppers and admins. */
export const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The shell every email shares: inline styles and tables only, so Gmail, Outlook and phone apps keep it. */
function layout(preheader: string, content: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Taana</title></head>
<body style="margin:0;padding:0;background:${C.cream};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cream};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.card};border:1px solid ${C.line};border-radius:12px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:${C.ink};">
<tr><td style="background:${C.green};padding:18px 28px;font-family:${SERIF};font-size:26px;line-height:1.2;color:#ffffff;">Taana</td></tr>
<tr><td style="padding:28px;">${content}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid ${C.line};font-size:12px;line-height:1.5;color:${C.muted};">Taana, try on before you buy. You are getting this email because of your Taana account.</td></tr>
</table></td></tr></table>
</body></html>`;
}

const heading = (text: string) => `<h1 style="margin:0 0 12px;font-family:${SERIF};font-size:24px;line-height:1.3;font-weight:normal;color:${C.ink};">${esc(text)}</h1>`;
const para = (text: string, muted = false) => (text ? `<p style="margin:0 0 14px;${muted ? `color:${C.muted};` : ''}">${esc(text)}</p>` : '');
const button = (href: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;"><tr><td style="border-radius:999px;background:${C.green};"><a href="${esc(href)}" style="display:inline-block;padding:12px 26px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">${esc(label)}</a></td></tr></table>`;

/* ------------------------------ Email codes ------------------------------ */

const SUBJECTS: Record<OtpPurpose, string> = {
  verify: 'Your Taana sign-up code',
  reset: 'Your Taana password reset code',
  cod: 'Your Taana code to confirm cash on delivery',
};

const OTP_USE: Record<OtpPurpose, string> = {
  verify: 'Enter this code to confirm your email and finish signing up.',
  reset: 'Enter this code to choose a new password.',
  cod: 'Enter this code at checkout to place your cash on delivery order.',
};

/** A code email: subject, plain text, and HTML with the code in a large box. */
export function otpEmail(code: string, purpose: OtpPurpose, minutes: number): { subject: string; text: string; html: string } {
  const what = purpose === 'cod' ? 'To place your cash on delivery order, enter this code at checkout: ' : 'Your code is ';
  const text = `${what}${code}. It works for ${minutes} minutes. If you did not ask for it, you can ignore this email.`;
  const html = layout(
    `Your code is ${code}`,
    heading(SUBJECTS[purpose].replace('Your Taana ', 'Your ')) +
      para(OTP_USE[purpose]) +
      `<div style="margin:6px 0 18px;padding:16px 8px 16px 18px;border:2px solid ${C.green};border-radius:10px;background:${C.cream};text-align:center;font-family:'Courier New',Courier,monospace;font-size:34px;line-height:1.2;font-weight:bold;letter-spacing:10px;color:${C.green};">${esc(code)}</div>` +
      para(`It works for ${minutes} minutes. If you did not ask for it, you can ignore this email.`, true),
  );
  return { subject: SUBJECTS[purpose], text, html };
}

/** Emails a 6-digit code. Without an email service, development prints it to the console; production refuses. */
export async function sendOtpEmail(to: string, code: string, purpose: OtpPurpose, minutes = 10): Promise<void> {
  if (await deliver({ to, ...otpEmail(code, purpose, minutes) })) return;
  if (env.isProduction) throw new ApiError(503, 'Email is not set up on this server yet, so no code could be sent.');
  console.log(`\n[mail] ${SUBJECTS[purpose]} for ${to}: ${code}  (no email service is set, so the code is shown here)\n`);
}

/* ------------------------------ Order emails ------------------------------ */

const ORDER_NEWS: Record<IOrder['status'], { subject: string; title: string; line: string }> = {
  placed: { subject: 'Order {n} placed successfully', title: 'Your order is placed', line: 'Thank you for your order. Here are the details.' },
  confirmed: { subject: 'Order {n} confirmed', title: 'Your order is confirmed', line: 'Your order is confirmed and is being prepared.' },
  packed: { subject: 'Order {n} is packed', title: 'Your order is packed', line: 'Your order is packed and will be handed to the courier soon.' },
  shipped: { subject: 'Order {n} has shipped', title: 'Your order is on its way', line: 'Your order is on its way.' },
  out_for_delivery: { subject: 'Order {n} is out for delivery', title: 'Arriving today', line: 'Your order will reach you today.' },
  delivered: { subject: 'Order {n} was delivered', title: 'Your order was delivered', line: 'Your order was delivered. Size exchanges are open for 15 days.' },
  cancelled: { subject: 'Order {n} was cancelled', title: 'Your order was cancelled', line: 'Your order {n} was cancelled.' },
};

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

type EmailedOrder = Pick<
  IOrder,
  'number' | 'status' | 'items' | 'shipping' | 'total' | 'expectedBy' | 'estimatedShipDate' | 'courierName' | 'trackingNumber' | 'payment' | 'address' | 'timeline'
>;

/**
 * An order email as plain text and HTML. `event` is the order's status, or 'placed' for the
 * confirmation an online order gets once its payment is verified. The placed email has everything;
 * status updates say when and where the step happened; cancellations are short.
 */
export function orderEmail(order: EmailedOrder, name: string, event: IOrder['status'] = order.status): { subject: string; text: string; html: string } {
  const news = ORDER_NEWS[event];
  const first = name.split(' ')[0];
  const link = `${env.clientOrigins[0]}/account/orders/${order.number}`;
  const line = news.line.replace('{n}', order.number);
  const deliveryBy = ['placed', 'confirmed', 'packed', 'shipped'].includes(event) ? day(order.expectedBy) : '';
  const shipBy = order.estimatedShipDate && ['placed', 'confirmed', 'packed'].includes(event) ? day(order.estimatedShipDate) : '';
  const { method } = order.payment;
  const payment =
    method === 'cod' ? `Cash on delivery. Please keep ${rupees(order.total)} ready when it arrives.` : `Paid online (${method === 'upi' ? 'UPI' : 'card'})`;
  const a = order.address;
  const address = [`${a.fullName}, ${a.phone}`, [a.line1, a.line2].filter(Boolean).join(', '), `${a.city}, ${a.state} ${a.pincode}`];
  const last = order.timeline.at(-1);
  const refund = order.payment.status === 'refunded' ? `The ${rupees(order.total)} you paid goes back to the same payment method within 5 to 7 working days.` : '';
  const status: [string, string][] = [
    ['Status', event.charAt(0).toUpperCase() + event.slice(1).replace(/_/g, ' ')],
    ['Updated', last ? [dayTime(last.at), last.location].filter(Boolean).join(', ') : ''],
    ['Note', last?.note ?? ''],
    ['Tracking', order.trackingNumber ? `${order.courierName} ${order.trackingNumber}` : ''],
    ['Expected delivery', deliveryBy],
  ];

  const body =
    event === 'placed'
      ? [
          `Order ID: ${order.number}`,
          `Payment: ${payment}`,
          shipBy ? `Ships by: ${shipBy}` : '',
          `Expected delivery: ${deliveryBy}`,
          '',
          ...order.items.map((i) => `- ${i.name}, size ${i.size}, qty ${i.qty}: ${rupees(i.unitPrice * i.qty)}`),
          `Shipping: ${order.shipping === 0 ? 'Free' : rupees(order.shipping)}`,
          `Total: ${rupees(order.total)}`,
          '',
          'Delivering to:',
          ...address,
        ]
      : event === 'cancelled'
        ? [last?.note ?? '', refund]
        : status.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  const text = [`Hi ${first},`, '', line, ...body, '', `Track your order: ${link}`, '', 'Taana']
    .filter((l, i, all) => l !== '' || all[i - 1] !== '')
    .join('\n');

  const cell = `padding:10px 0;border-bottom:1px solid ${C.line};vertical-align:top;`;
  const facts = (rows: [string, string][]) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;">${rows
      .filter(([, v]) => v)
      .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:${C.muted};white-space:nowrap;vertical-align:top;">${esc(k)}</td><td style="padding:4px 0;">${esc(v)}</td></tr>`)
      .join('')}</table>`;
  const summary =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-top:1px solid ${C.line};">` +
    order.items
      .map(
        (i) =>
          `<tr><td style="${cell}">${esc(i.name)}<br><span style="font-size:13px;color:${C.muted};">Size ${esc(i.size)}, qty ${i.qty}</span></td><td align="right" style="${cell}white-space:nowrap;">${rupees(i.unitPrice * i.qty)}</td></tr>`,
      )
      .join('') +
    `<tr><td style="padding:10px 0 0;color:${C.muted};">Shipping</td><td align="right" style="padding:10px 0 0;">${order.shipping === 0 ? 'Free' : rupees(order.shipping)}</td></tr>` +
    `<tr><td style="padding:6px 0 0;font-weight:bold;font-size:17px;">Total</td><td align="right" style="padding:6px 0 0;font-weight:bold;font-size:17px;color:${C.green};white-space:nowrap;">${rupees(order.total)}</td></tr></table>`;

  const htmlBody =
    event === 'placed'
      ? para(`Thank you, ${first}. Here are the details.`) +
        facts([
          ['Order ID', order.number],
          ['Payment', payment],
          ['Ships by', shipBy],
          ['Expected delivery', deliveryBy],
        ]) +
        summary +
        `<p style="margin:0 0 4px;color:${C.muted};font-size:13px;">Delivering to</p><p style="margin:0;">${address.map(esc).join('<br>')}</p>`
      : para(`Hi ${first}, ${line.charAt(0).toLowerCase()}${line.slice(1)}`) +
        (event === 'cancelled' ? para(last?.note ?? '') + para(refund) : facts(status));
  const html = layout(`${news.subject.replace('{n}', order.number)}. ${event === 'placed' ? `Total ${rupees(order.total)}.` : ''}`, heading(news.title) + htmlBody + button(link, event === 'cancelled' ? 'View order' : 'Track your order'));

  return { subject: news.subject.replace('{n}', order.number), text, html };
}

/**
 * Emails the shopper about an order (see orderEmail) and says whether it went out. Requests do not
 * wait for it, and it never throws: a slow or lost email must not hold up or fail the order.
 */
export async function sendOrderEmail(order: IOrder, event: IOrder['status'] = order.status): Promise<boolean> {
  try {
    const user = await User.findById(order.user, 'email name').lean();
    if (!user) return false;
    const mail = orderEmail(order, user.name, event);
    const sent = await deliver({ to: user.email, ...mail });
    if (!sent && !env.isProduction && !env.isTest) console.log(`[mail] "${mail.subject}" for ${user.email} (no email service is set, so it was not sent)`);
    return sent;
  } catch (err) {
    console.warn(`[mail] Email for order ${order.number} failed:`, reasonOf(err));
    return false;
  }
}
