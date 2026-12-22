import type { Request, Response } from 'express';
import { isValidObjectId, type FilterQuery } from 'mongoose';
import type { z } from 'zod';
import type { OrderStatus } from '../config/catalog';
import { PLANS } from '../config/plans';
import { currentUser } from '../middlewares/auth';
import { queryOf } from '../middlewares/validate';
import { CreditTxn } from '../models/misc';
import { Order, type IOrder } from '../models/Order';
import { TryOnLook } from '../models/TryOnLook';
import { User, type IUser } from '../models/User';
import { analyticsOverview } from '../services/analytics';
import { creditSummary, logCredit } from '../services/credits';
import { engineStatus, updateEngineSettings } from '../services/tryon/engine';
import { ApiError } from '../utils/ApiError';
import { ok } from '../utils/respond';
import { day, dayTime, escapeRegex } from '../utils/text';
import type {
  adminOrderListQuery,
  adminUserListQuery,
  adminUserUpdateSchema,
  analyticsQuery,
  creditAdjustSchema,
  engineUpdateSchema,
  orderStatusSchema,
} from '../validators/schemas';
import { moveOrder } from './order.controller';

/* ------------------------------ Analytics ---------------------------- */

export async function analytics(_req: Request, res: Response) {
  const { range } = queryOf<typeof analyticsQuery>(res);
  return ok(res, await analyticsOverview(range));
}

/* ------------------------------- Orders ------------------------------ */

/** Allowed next steps for each order status. */
const NEXT_STATUS: Record<OrderStatus, OrderStatus[]> = {
  placed: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
};

export async function adminListOrders(_req: Request, res: Response) {
  const q = queryOf<typeof adminOrderListQuery>(res);
  const filter: FilterQuery<IOrder> = {};
  if (q.status) filter.status = q.status;
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    const users = await User.find({ $or: [{ name: rx }, { email: rx }] }, '_id').limit(50).lean();
    filter.$or = [{ number: rx }, { 'address.fullName': rx }, { 'address.city': rx }, { user: { $in: users.map((u) => u._id) } }];
  }
  const [items, total, counts] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate('user', 'name email')
      .lean(),
    Order.countDocuments(filter),
    Order.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  return ok(res, {
    items,
    total,
    page: q.page,
    pages: Math.max(1, Math.ceil(total / q.limit)),
    counts: Object.fromEntries(counts.map((c) => [c._id, c.count])),
    nextStatus: NEXT_STATUS,
  });
}

/** One spreadsheet cell: quoted when needed, and never read as a formula (shopper text could start with "="). */
export function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_COLUMNS = ['Order ID', 'Placed (IST)', 'Status', 'Customer', 'Email', 'Phone', 'City', 'State', 'PIN code', 'Items', 'Quantity', 'Subtotal', 'Shipping', 'Total', 'Payment method', 'Payment status', 'Courier', 'Tracking number', 'Expected delivery'];

/** Every order as a CSV file for Excel or Google Sheets (UTF-8 with a BOM, so ₹ and Hindi names show). */
export async function exportOrdersCsv(_req: Request, res: Response) {
  // shortcut: builds the whole file in memory; stream it with a cursor once there are ~50,000 orders.
  const orders = await Order.find({}).sort({ createdAt: -1 }).populate<{ user: { email: string } | null }>('user', 'email').lean();
  const rows = orders.map((o) => [
    o.number,
    dayTime(o.createdAt),
    o.status,
    o.address.fullName,
    o.user?.email ?? '',
    o.address.phone,
    o.address.city,
    o.address.state,
    o.address.pincode,
    o.items.map((i) => `${i.name} (${i.size}) x${i.qty}`).join('; '),
    o.items.reduce((n, i) => n + i.qty, 0),
    o.subtotal,
    o.shipping,
    o.total,
    o.payment.method,
    o.payment.status,
    o.courierName,
    o.trackingNumber,
    day(o.expectedBy),
  ]);
  const csv = `\uFEFF${[CSV_COLUMNS, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
  res.type('text/csv; charset=utf-8').attachment(`taana-orders-${new Date().toISOString().slice(0, 10)}.csv`).send(csv);
}

export async function adminUpdateOrderStatus(req: Request, res: Response) {
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('Order not found.');
  const body = req.body as z.infer<typeof orderStatusSchema>;
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found.');
  if (order.payment.method !== 'cod' && order.payment.status === 'pending' && body.status !== 'cancelled') {
    throw ApiError.badRequest('This order is still waiting for its online payment, so it can only be cancelled.');
  }
  if (!NEXT_STATUS[order.status].includes(body.status)) {
    throw ApiError.badRequest(`An order that is "${order.status.replace(/_/g, ' ')}" cannot move to "${body.status.replace(/_/g, ' ')}".`);
  }
  const moved = await moveOrder(order, [order.status], body.status, body.note, body.location);
  await moved.populate('user', 'name email');
  return ok(res, moved, 200, 'Order updated.');
}

/* -------------------------------- Users ------------------------------ */

export async function adminListUsers(_req: Request, res: Response) {
  const q = queryOf<typeof adminUserListQuery>(res);
  const filter: FilterQuery<IUser> = {};
  if (q.role) filter.role = q.role;
  if (q.plan) filter['subscription.plan'] = q.plan;
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit),
    User.countDocuments(filter),
  ]);
  const ids = users.map((u) => u._id);
  const [orderCounts, lookCounts] = await Promise.all([
    Order.aggregate<{ _id: unknown; count: number; spent: number }>([
      { $match: { user: { $in: ids }, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$user', count: { $sum: 1 }, spent: { $sum: '$total' } } },
    ]),
    TryOnLook.aggregate<{ _id: unknown; count: number }>([
      { $match: { user: { $in: ids }, mode: 'photo', status: 'done' } },
      { $group: { _id: '$user', count: { $sum: 1 } } },
    ]),
  ]);
  const ordersBy = new Map(orderCounts.map((o) => [String(o._id), o]));
  const looksBy = new Map(lookCounts.map((l) => [String(l._id), l.count]));
  const items = users.map((u) => ({
    _id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    credits: creditSummary(u),
    orders: ordersBy.get(String(u._id))?.count ?? 0,
    spent: ordersBy.get(String(u._id))?.spent ?? 0,
    photoTryOns: looksBy.get(String(u._id)) ?? 0,
  }));
  return ok(res, { items, total, page: q.page, pages: Math.max(1, Math.ceil(total / q.limit)) });
}

export async function adminGetUser(req: Request, res: Response) {
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('User not found.');
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found.');
  const [history, orders] = await Promise.all([
    CreditTxn.find({ user: user._id }).sort({ createdAt: -1 }).limit(30).populate('by', 'name').lean(),
    Order.find({ user: user._id }).sort({ createdAt: -1 }).limit(10).select('number total status createdAt').lean(),
  ]);
  return ok(res, {
    _id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    phone: user.phone,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    measurements: user.measurements,
    credits: creditSummary(user),
    history,
    orders,
  });
}

export async function adminUpdateUser(req: Request, res: Response) {
  const admin = currentUser(req);
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('User not found.');
  const body = req.body as z.infer<typeof adminUserUpdateSchema>;
  const isSelf = String(admin._id) === id;
  if (isSelf && (body.role === 'user' || body.isActive === false)) {
    throw ApiError.badRequest('You cannot remove your own admin access or deactivate your own account.');
  }
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found.');
  if (body.role) user.role = body.role;
  if (body.isActive !== undefined) user.isActive = body.isActive;
  if (body.plan && body.plan !== user.subscription.plan) {
    const plan = PLANS[body.plan];
    const now = new Date();
    const end = new Date(now);
    end.setMonth(end.getMonth() + 1);
    user.subscription = { plan: body.plan, status: 'active', startedAt: now, renewsAt: end };
    user.credits.allowance = plan.tryOnCredits;
    user.credits.used = 0;
    user.credits.periodStart = now;
    user.credits.periodEnd = end;
    await logCredit({ user: user._id, kind: 'grant', amount: plan.tryOnCredits, reason: `Plan set to ${plan.name} by an admin`, by: admin._id });
  }
  await user.save();
  return ok(res, { _id: String(user._id), role: user.role, isActive: user.isActive, credits: creditSummary(user) }, 200, 'User updated.');
}

/** Adds bonus credits (positive) or removes unused ones (negative). Bonus credits never expire. */
export async function adminAdjustCredits(req: Request, res: Response) {
  const admin = currentUser(req);
  const id = String(req.params.id ?? '');
  if (!isValidObjectId(id)) throw ApiError.notFound('User not found.');
  const body = req.body as z.infer<typeof creditAdjustSchema>;
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found.');

  let applied = body.amount;
  if (body.amount > 0) {
    user.credits.bonus += body.amount;
  } else {
    // Take from bonus first, then from what is left of the monthly allowance.
    let toRemove = -body.amount;
    const fromBonus = Math.min(user.credits.bonus, toRemove);
    user.credits.bonus -= fromBonus;
    toRemove -= fromBonus;
    const allowanceLeft = Math.max(0, user.credits.allowance - user.credits.used);
    const fromAllowance = Math.min(allowanceLeft, toRemove);
    user.credits.used += fromAllowance;
    applied = -(fromBonus + fromAllowance);
    if (applied === 0) throw ApiError.badRequest('This user has no credits left to remove.');
  }
  await user.save();
  await logCredit({ user: user._id, kind: 'adjust', amount: applied, reason: body.reason, by: admin._id });
  return ok(res, creditSummary(user), 200, applied > 0 ? `Added ${applied} credits.` : `Removed ${-applied} credits.`);
}

/* ------------------------------- Engine ------------------------------ */

export async function getEngine(_req: Request, res: Response) {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [status, recent] = await Promise.all([
    engineStatus(),
    TryOnLook.aggregate<{ _id: { engine: string; status: string; usedFallback: boolean }; count: number; avgMs: number }>([
      { $match: { mode: 'photo', createdAt: { $gte: since } } },
      { $group: { _id: { engine: '$engine', status: '$status', usedFallback: '$usedFallback' }, count: { $sum: 1 }, avgMs: { $avg: '$durationMs' } } },
    ]),
  ]);
  return ok(res, {
    ...status,
    last7Days: recent.map((r) => ({ engine: r._id.engine, status: r._id.status, usedFallback: r._id.usedFallback, count: r.count, avgMs: Math.round(r.avgMs) })),
  });
}

export async function putEngine(req: Request, res: Response) {
  const body = req.body as z.infer<typeof engineUpdateSchema>;
  await updateEngineSettings(body, currentUser(req)._id);
  return ok(res, await engineStatus(), 200, 'Engine settings saved.');
}
