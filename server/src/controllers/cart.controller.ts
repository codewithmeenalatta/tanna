import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import type { z } from 'zod';
import { FREE_SHIPPING_FROM, SHIPPING_FEE, type Size } from '../config/catalog';
import { env } from '../config/env';
import { currentUser } from '../middlewares/auth';
import { Dress } from '../models/Dress';
import { Cart, type CartDocument } from '../models/misc';
import { ApiError } from '../utils/ApiError';
import { ok } from '../utils/respond';
import type { cartAddSchema, cartMergeSchema, cartUpdateSchema } from '../validators/schemas';

const MAX_LINES = 30;
const DAY_MS = 86_400_000;
/** The city of an address, from the words around its PIN code: "14 MI Road, Jaipur, Rajasthan 302001" gives "Jaipur". */
export function cityOf(address: string, state: string): string {
  const parts = address.split(',');
  const cleaned = parts.map((p) => p.replace(/\b[1-9]\d{5}\b|\bindia\b/gi, '').trim().replace(/^[-–\s]+|[-–\s]+$/g, ''));
  for (let i = parts.findIndex((p) => /\b[1-9]\d{5}\b/.test(p)); i >= 0; i -= 1) {
    if (cleaned[i] && cleaned[i].toLowerCase() !== state.toLowerCase()) return cleaned[i];
  }
  return '';
}

// The warehouse PIN code and city are read from SELLER_ADDRESS (the invoice's address); Mumbai when it has none.
const SHIP_FROM = env.seller.address.match(/\b[1-9]\d{5}\b/)?.[0] ?? '400001';
export const SHIP_FROM_CITY = cityOf(env.seller.address, env.seller.state) || 'Mumbai';

/**
 * Days from order to doorstep: 3 in the warehouse's own district, 4 in its postal zone, 6 elsewhere.
 * shortcut: a postal-zone guess, not courier data; switch to the courier's serviceability API once shipping is live.
 */
/** Orders placed before 2 PM India time ship the next day; later ones the day after. */
export function shipByDate(placedAt: Date): Date {
  const istHour = new Date(placedAt.getTime() + 330 * 60_000).getUTCHours();
  return new Date(placedAt.getTime() + (istHour < 14 ? 1 : 2) * 86_400_000);
}

export function deliveryDays(pincode: string): number {
  return pincode.slice(0, 3) === SHIP_FROM.slice(0, 3) ? 3 : pincode[0] === SHIP_FROM[0] ? 4 : 6;
}

export function deliveryEstimate(req: Request, res: Response) {
  const pincode = String(req.params.pincode);
  if (!/^[1-9]\d{5}$/.test(pincode)) throw ApiError.badRequest('Enter a valid 6-digit PIN code.');
  const days = deliveryDays(pincode);
  return ok(res, { pincode, days, by: new Date(Date.now() + days * DAY_MS), freeShippingFrom: FREE_SHIPPING_FROM });
}

export function shippingFor(subtotal: number): number {
  return subtotal === 0 || subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
}

async function loadCart(userId: Types.ObjectId): Promise<CartDocument> {
  const existing = await Cart.findOne({ user: userId });
  if (existing) return existing;
  return Cart.findOneAndUpdate({ user: userId }, { $setOnInsert: { user: userId, items: [] } }, { upsert: true, new: true });
}

/** The cart with live prices and stock (prices always come from the catalog, never the client). */
export async function cartView(cart: CartDocument) {
  const ids = cart.items.map((i) => i.dress);
  const dresses = await Dress.find({ _id: { $in: ids } }, 'slug name images price mrp sizes status type color').lean();
  const byId = new Map(dresses.map((d) => [String(d._id), d]));

  const items = cart.items.flatMap((item) => {
    const d = byId.get(String(item.dress));
    if (!d) return [];
    const stock = d.sizes.find((s) => s.size === item.size)?.stock ?? 0;
    const available = d.status === 'published' && stock > 0;
    return [
      {
        _id: String(item._id),
        size: item.size,
        qty: item.qty,
        stock,
        available,
        lineTotal: d.price * item.qty,
        dress: {
          _id: String(d._id),
          slug: d.slug,
          name: d.name,
          image: d.images[0]?.url ?? '',
          price: d.price,
          mrp: d.mrp,
          type: d.type,
          color: d.color,
          sizes: d.sizes,
        },
      },
    ];
  });

  const payable = items.filter((i) => i.available && i.qty <= i.stock);
  const subtotal = payable.reduce((sum, i) => sum + i.lineTotal, 0);
  const mrpTotal = payable.reduce((sum, i) => sum + i.dress.mrp * i.qty, 0);
  const shipping = shippingFor(subtotal);
  return {
    items,
    count: items.reduce((n, i) => n + i.qty, 0),
    subtotal,
    savings: Math.max(0, mrpTotal - subtotal),
    shipping,
    total: subtotal + shipping,
    freeShippingFrom: FREE_SHIPPING_FROM,
  };
}

async function assertSizeExists(dressId: string, size: Size): Promise<void> {
  const dress = await Dress.findOne({ _id: dressId, status: 'published' }, 'sizes').lean();
  if (!dress) throw ApiError.notFound('This outfit is no longer available.');
  const entry = dress.sizes.find((s) => s.size === size);
  if (!entry || entry.stock <= 0) throw ApiError.badRequest(`Size ${size} is sold out for this outfit.`, { size: 'Sold out.' });
}

function addLine(cart: CartDocument, dressId: string, size: Size, qty: number): void {
  const line = cart.items.find((i) => String(i.dress) === dressId && i.size === size);
  if (line) {
    line.qty = Math.min(10, line.qty + qty);
    return;
  }
  if (cart.items.length >= MAX_LINES) throw ApiError.badRequest('Your bag is full. Remove something to add more.');
  cart.items.push({ _id: new Types.ObjectId(), dress: new Types.ObjectId(dressId), size, qty });
}

export async function getCart(req: Request, res: Response) {
  const cart = await loadCart(currentUser(req)._id);
  return ok(res, await cartView(cart));
}

export async function addToCart(req: Request, res: Response) {
  const body = req.body as z.infer<typeof cartAddSchema>;
  await assertSizeExists(body.dressId, body.size);
  const cart = await loadCart(currentUser(req)._id);
  addLine(cart, body.dressId, body.size, body.qty);
  await cart.save();
  return ok(res, await cartView(cart), 200, 'Added to your bag.');
}

export async function updateCartItem(req: Request, res: Response) {
  const body = req.body as z.infer<typeof cartUpdateSchema>;
  const cart = await loadCart(currentUser(req)._id);
  const itemId = String(req.params.itemId ?? '');
  const line = cart.items.find((i) => String(i._id) === itemId);
  if (!line) throw ApiError.notFound('That item is no longer in your bag.');

  const nextSize = body.size ?? line.size;
  const nextQty = body.qty ?? line.qty;
  if (nextSize !== line.size) {
    await assertSizeExists(String(line.dress), nextSize);
    const duplicate = cart.items.find((i) => String(i._id) !== itemId && String(i.dress) === String(line.dress) && i.size === nextSize);
    if (duplicate) {
      // Changing to a size that is already in the bag merges the two lines.
      duplicate.qty = Math.min(10, duplicate.qty + nextQty);
      cart.items = cart.items.filter((i) => String(i._id) !== itemId);
      await cart.save();
      return ok(res, await cartView(cart));
    }
  }
  line.size = nextSize;
  line.qty = nextQty;
  await cart.save();
  return ok(res, await cartView(cart));
}

export async function removeCartItem(req: Request, res: Response) {
  const cart = await loadCart(currentUser(req)._id);
  const itemId = String(req.params.itemId ?? '');
  cart.items = cart.items.filter((i) => String(i._id) !== itemId);
  await cart.save();
  return ok(res, await cartView(cart), 200, 'Removed from your bag.');
}

/** Moves a guest's localStorage bag into their account after they sign in. */
export async function mergeCart(req: Request, res: Response) {
  const { items } = req.body as z.infer<typeof cartMergeSchema>;
  const cart = await loadCart(currentUser(req)._id);
  const ids = [...new Set(items.map((i) => i.dressId))];
  const dresses = await Dress.find({ _id: { $in: ids }, status: 'published' }, 'sizes').lean();
  const stockOf = new Map(dresses.map((d) => [String(d._id), d.sizes]));
  for (const item of items) {
    const sizes = stockOf.get(item.dressId);
    if (!sizes?.some((s) => s.size === item.size && s.stock > 0)) continue;
    if (cart.items.length >= MAX_LINES) break;
    addLine(cart, item.dressId, item.size, item.qty);
  }
  await cart.save();
  return ok(res, await cartView(cart));
}

export async function clearCart(req: Request, res: Response) {
  const cart = await loadCart(currentUser(req)._id);
  cart.items = [];
  await cart.save();
  return ok(res, await cartView(cart));
}
