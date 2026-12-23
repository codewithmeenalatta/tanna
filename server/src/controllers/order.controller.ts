import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import type { OrderStatus } from '../config/catalog';
import { currentUser } from '../middlewares/auth';
import { Dress } from '../models/Dress';
import { Cart } from '../models/misc';
import { COURIER, Order, trackingFields, type IOrderItem, type OrderDocument } from '../models/Order';
import { User } from '../models/User';
import { invoicePdf } from '../services/invoice';
import { sendOrderEmail } from '../services/mailer';
import { sendOrderConfirmation } from '../services/orderConfirmation';
import { sendOtp, useOtp } from '../services/otp';
import { onlinePaymentsSimulated, openPayment, pendingCheckout, type CheckoutInfo } from '../services/payments';
import { ApiError } from '../utils/ApiError';
import { created, ok } from '../utils/respond';
import { randomId } from '../utils/text';
import type { orderCreateSchema } from '../validators/schemas';
import { deliveryDays, SHIP_FROM_CITY, shipByDate, shippingFor } from './cart.controller';

const CANCELLABLE: OrderStatus[] = ['placed', 'confirmed'];
const INVOICED: OrderStatus[] = ['confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'];

function orderNumber(): string {
  const now = new Date();
  const ymd = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `TA${ymd}-${String(Number.parseInt(randomId(3), 16) % 100000).padStart(5, '0')}`;
}

/** Puts stock back for every item (used on cancellation and on a failed checkout). */
export async function restock(items: Pick<IOrderItem, 'dress' | 'size' | 'qty'>[]): Promise<void> {
  await Promise.all(
    items.map((item) =>
      Dress.updateOne({ _id: item.dress, 'sizes.size': item.size }, { $inc: { 'sizes.$.stock': item.qty, 'stats.sold': -item.qty } }),
    ),
  );
}

const FULFILMENT_CENTRE = `Taana Fulfilment Centre, ${SHIP_FROM_CITY}`;

/** Where each step happens and what it says, when the admin leaves those fields empty. */
const STOPS: Partial<Record<OrderStatus, { location: string; note: string }>> = {
  confirmed: { location: FULFILMENT_CENTRE, note: 'The seller confirmed your order.' },
  packed: { location: FULFILMENT_CENTRE, note: 'Packed and ready for pickup.' },
  shipped: { location: FULFILMENT_CENTRE, note: `Handed to ${COURIER}. In transit to the destination hub.` },
  out_for_delivery: { location: '{city} delivery hub', note: 'Out for delivery with a local courier.' },
  delivered: { location: '{city}', note: 'Delivered.' },
};

/**
 * Moves an order to `to` in one write, and only while its status is still one of `from`, so two requests
 * (a double click, the shopper and an admin at once) cannot both cancel it and put the stock back twice.
 */
export async function moveOrder(order: OrderDocument, from: OrderStatus[], to: OrderStatus, note = '', location = ''): Promise<OrderDocument> {
  const { method, status: paidStatus } = order.payment;
  const payment = to === 'cancelled' && paidStatus === 'paid' ? 'refunded' : to === 'delivered' && method === 'cod' ? 'paid' : paidStatus;
  const stop = STOPS[to];
  const event = { status: to, at: new Date(), note: note || stop?.note || '', location: location || stop?.location.replace('{city}', order.address.city) || '' };
  const tracking = to !== 'cancelled' && !order.trackingNumber ? trackingFields() : {};
  const moved = await Order.findOneAndUpdate(
    { _id: order._id, status: { $in: from } },
    { $set: { status: to, 'payment.status': payment, ...tracking }, $push: { timeline: event } },
    { new: true },
  );
  if (!moved) throw ApiError.conflict('This order was changed at the same moment by someone else. Reload and try again.');
  if (to === 'cancelled') await restock(moved.items);
  void sendOrderEmail(moved);
  return moved;
}

/** Emails the code that confirms a cash on delivery order (5 minutes, 5 tries, resend after a minute). */
export async function sendCodCode(req: Request, res: Response) {
  const user = currentUser(req);
  if (!(await Cart.exists({ user: user._id, 'items.0': { $exists: true } }))) throw ApiError.badRequest('Your bag is empty.');
  await sendOtp(user, 'cod');
  return ok(res, null, 200, `We sent a 6-digit code to ${user.email}. It works for 5 minutes.`);
}

export async function createOrder(req: Request, res: Response) {
  const user = currentUser(req);
  const body = req.body as z.infer<typeof orderCreateSchema>;

  // A resent checkout (lost response, slow network retry) gets the order it already placed, not a second one.
  if (body.idempotencyKey) {
    const placed = await Order.findOne({ user: user._id, idempotencyKey: body.idempotencyKey });
    if (placed) return ok(res, { ...placed.toJSON(), checkout: await pendingCheckout(placed) }, 200, 'Order placed.');
  }

  // Online orders wait for a verified Razorpay payment; without keys (development, tests) it is simulated.
  const online = body.paymentMethod !== 'cod';
  const paidNow = online && onlinePaymentsSimulated();

  // Cash on delivery is confirmed with a code sent to the account's email, so a stolen session cannot
  // order to any address. The check uses up a try; the code itself is cleared once the order is placed.
  if (!online) {
    if (!body.codCode) throw ApiError.badRequest('Enter the 6-digit code we emailed you to confirm cash on delivery.', { codCode: 'Enter the code.' });
    await useOtp(user._id, 'cod', body.codCode);
  }

  const address = body.addressId ? user.addresses.find((a) => String(a._id) === body.addressId) : body.address;
  if (!address) throw ApiError.badRequest('Choose a delivery address.', { addressId: 'Address not found.' });

  // Take the bag in one step, so a double submit cannot turn the same bag into two orders.
  const cart = await Cart.findOneAndUpdate({ user: user._id, 'items.0': { $exists: true } }, { $set: { items: [] } });
  if (!cart) throw ApiError.badRequest('Your bag is empty.');

  let order: OrderDocument | null = null;
  let checkout: CheckoutInfo | null = null;
  try {
    const dresses = await Dress.find({ _id: { $in: cart.items.map((i) => i.dress) } }).lean();
    const byId = new Map(dresses.map((d) => [String(d._id), d]));

    const items: IOrderItem[] = [];
    for (const line of cart.items) {
      const d = byId.get(String(line.dress));
      if (!d || d.status !== 'published') throw ApiError.conflict('An item in your bag is no longer available. Remove it to continue.');
      items.push({
        dress: d._id as Types.ObjectId,
        slug: d.slug,
        name: d.name,
        image: d.images[0]?.url ?? '',
        size: line.size,
        qty: line.qty,
        unitPrice: d.price,
        mrp: d.mrp,
      });
    }

    // Reserve stock item by item; undo everything if any size has run out.
    const reserved: IOrderItem[] = [];
    for (const item of items) {
      const result = await Dress.updateOne(
        { _id: item.dress, status: 'published', sizes: { $elemMatch: { size: item.size, stock: { $gte: item.qty } } } },
        { $inc: { 'sizes.$.stock': -item.qty, 'stats.sold': item.qty } },
      );
      if (result.modifiedCount !== 1) {
        await restock(reserved);
        throw ApiError.conflict(`Only a few pieces of ${item.name} in size ${item.size} are left. Lower the quantity or pick another size.`);
      }
      reserved.push(item);
    }

    const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
    const shipping = shippingFor(subtotal);
    const now = new Date();
    const note = paidNow ? 'Payment received (test mode).' : online ? 'Waiting for the online payment.' : 'Cash on delivery.';

    for (let attempt = 0; attempt < 3 && !order; attempt += 1) {
      try {
        order = await Order.create({
          number: orderNumber(),
          user: user._id,
          items,
          address: {
            fullName: address.fullName,
            phone: address.phone,
            line1: address.line1,
            line2: address.line2 ?? '',
            city: address.city,
            state: address.state,
            pincode: address.pincode,
          },
          subtotal,
          shipping,
          discount: 0,
          total: subtotal + shipping,
          payment: {
            method: body.paymentMethod,
            status: paidNow ? 'paid' : 'pending',
            // A simulated payment collects no card or UPI details.
            reference: paidNow ? `TEST-${body.paymentMethod.toUpperCase()}-${randomId(4).toUpperCase()}` : '',
          },
          status: 'placed',
          timeline: [{ status: 'placed', at: now, note }],
          expectedBy: new Date(now.getTime() + deliveryDays(address.pincode) * 86_400_000),
          estimatedShipDate: shipByDate(now),
          idempotencyKey: body.idempotencyKey,
        });
      } catch (err) {
        // Try again only when the random order number was taken, not when the checkout key was.
        const dup = err as { code?: number; keyPattern?: object };
        if (dup.code !== 11000 || !('number' in (dup.keyPattern ?? {})) || attempt === 2) {
          await restock(reserved);
          throw err;
        }
      }
    }

    if (online && !paidNow && order) {
      const placedOrder = order;
      // The amount in paise comes from the order the server just priced, never from the browser.
      checkout = await openPayment({ user: user._id, purpose: 'order', order: placedOrder._id, plan: null, amount: placedOrder.total * 100 }).catch(async (err: unknown) => {
        await Order.deleteOne({ _id: placedOrder._id });
        await restock(reserved);
        throw err;
      });
    }
  } catch (err) {
    // Put the bag back; nothing was ordered.
    await Cart.updateOne({ user: user._id }, { $push: { items: { $each: cart.items } } });
    throw err;
  }

  // Save a typed-in address to the account so it is there next time.
  if (!body.addressId && body.address && user.addresses.length < 8) {
    const isFirst = user.addresses.length === 0;
    user.addresses.push({ ...body.address, isDefault: isFirst || body.address.isDefault } as (typeof user.addresses)[number]);
    await user.save();
  }

  if (!online) await User.updateOne({ _id: user._id, 'otp.purpose': 'cod' }, { $unset: { otp: 1 } });
  // An order waiting for its online payment is announced once the payment is verified.
  if (!checkout) void sendOrderConfirmation(order!._id);
  return created(res, { ...order!.toJSON(), checkout }, checkout ? 'Order placed. Complete the payment to confirm it.' : 'Order placed.');
}

/** The open payment of an online order the shopper did not finish paying. */
export async function payMyOrder(req: Request, res: Response) {
  const order = await Order.findOne({ user: currentUser(req)._id, number: String(req.params.number ?? '') });
  if (!order) throw ApiError.notFound('Order not found.');
  const checkout = await pendingCheckout(order);
  if (!checkout) throw ApiError.badRequest('This order has nothing left to pay.');
  return ok(res, checkout);
}

/** Cancels online orders left unpaid for 30 minutes, so their stock goes back on sale. */
export async function expireUnpaidOrders(): Promise<number> {
  const stale = await Order.find({
    status: 'placed',
    'payment.method': { $ne: 'cod' },
    'payment.status': 'pending',
    createdAt: { $lt: new Date(Date.now() - 30 * 60_000) },
  }).limit(100);
  for (const order of stale) await moveOrder(order, ['placed'], 'cancelled', 'The online payment was not completed within 30 minutes.').catch(() => undefined);
  return stale.length;
}

export async function listMyOrders(req: Request, res: Response) {
  const orders = await Order.find({ user: currentUser(req)._id }).sort({ createdAt: -1 }).limit(100).lean();
  return ok(res, orders);
}

export async function getMyOrder(req: Request, res: Response) {
  const order = await Order.findOne({ user: currentUser(req)._id, number: String(req.params.number ?? '') }).lean();
  if (!order) throw ApiError.notFound('Order not found.');
  return ok(res, order);
}

/** The GST tax invoice (PDF) of one of the shopper's confirmed orders. */
export async function myOrderInvoice(req: Request, res: Response) {
  const order = await Order.findOne({ user: currentUser(req)._id, number: String(req.params.number ?? '') }).lean();
  if (!order) throw ApiError.notFound('Order not found.');
  if (!INVOICED.includes(order.status)) throw ApiError.badRequest('The invoice is ready once the order is confirmed.');
  const pdf = await invoicePdf(order);
  res.type('application/pdf').attachment(`Taana-invoice-${order.number}.pdf`).send(pdf);
}

export async function cancelMyOrder(req: Request, res: Response) {
  const order = await Order.findOne({ user: currentUser(req)._id, number: String(req.params.number ?? '') });
  if (!order) throw ApiError.notFound('Order not found.');
  if (order.status === 'cancelled') throw ApiError.badRequest('This order is already cancelled.');
  if (!CANCELLABLE.includes(order.status)) {
    throw ApiError.badRequest('This order has already been packed, so it can no longer be cancelled. You can return it after delivery.');
  }
  return ok(res, await moveOrder(order, CANCELLABLE, 'cancelled', 'Cancelled by you.'), 200, 'Order cancelled.');
}
