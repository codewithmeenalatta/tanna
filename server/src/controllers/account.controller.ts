import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import type { z } from 'zod';
import { currentUser, setSessionCookie } from '../middlewares/auth';
import { Dress } from '../models/Dress';
import { CreditTxn } from '../models/misc';
import { Order } from '../models/Order';
import { TryOnLook } from '../models/TryOnLook';
import { User } from '../models/User';
import { creditSummary, refreshCreditPeriod } from '../services/credits';
import { recommendSize } from '../services/sizeFinder';
import { DRESS_CARD_FIELDS, userView } from '../services/views';
import { ApiError } from '../utils/ApiError';
import { ok } from '../utils/respond';
import type { addressSchema, measurementsSchema, passwordChangeSchema, profileUpdateSchema } from '../validators/schemas';

/** Numbers for the account overview page. */
export async function overview(req: Request, res: Response) {
  const user = await refreshCreditPeriod(currentUser(req));
  const [orders, looks, lastOrder] = await Promise.all([
    Order.countDocuments({ user: user._id }),
    TryOnLook.countDocuments({ user: user._id, savedToGallery: true }),
    Order.findOne({ user: user._id }).sort({ createdAt: -1 }).lean(),
  ]);
  return ok(res, { orders, savedLooks: looks, wishlist: user.wishlist.length, lastOrder, credits: creditSummary(user) });
}

export async function updateProfile(req: Request, res: Response) {
  const user = currentUser(req);
  const body = req.body as z.infer<typeof profileUpdateSchema>;
  if (body.name !== undefined) user.name = body.name;
  if (body.phone !== undefined) user.phone = body.phone;
  if (body.language !== undefined) user.language = body.language;
  await user.save();
  return ok(res, userView(user), 200, 'Profile saved.');
}

export async function updateMeasurements(req: Request, res: Response) {
  const user = currentUser(req);
  const body = req.body as z.infer<typeof measurementsSchema>;
  const suggested =
    body.heightCm && body.weightKg
      ? recommendSize({
          heightCm: body.heightCm,
          weightKg: body.weightKg,
          bustCm: body.bustCm,
          waistCm: body.waistCm,
          hipCm: body.hipCm,
          fitPreference: body.fitPreference,
        }).size
      : null;
  user.measurements = {
    heightCm: body.heightCm ?? null,
    weightKg: body.weightKg ?? null,
    bustCm: body.bustCm ?? null,
    waistCm: body.waistCm ?? null,
    hipCm: body.hipCm ?? null,
    fitPreference: body.fitPreference,
    suggestedSize: suggested,
  };
  await user.save();
  return ok(res, userView(user), 200, suggested ? `Measurements saved. Your usual size is ${suggested}.` : 'Measurements saved.');
}

export async function changePassword(req: Request, res: Response) {
  const body = req.body as z.infer<typeof passwordChangeSchema>;
  const user = await User.findById(currentUser(req)._id).select('+password');
  if (!user) throw ApiError.unauthorized();
  if (!(await bcrypt.compare(body.currentPassword, user.password))) {
    throw ApiError.badRequest('Your current password is not correct.', { currentPassword: 'Incorrect password.' });
  }
  user.password = await bcrypt.hash(body.newPassword, 12);
  user.tokenVersion += 1; // every other device signs out
  await user.save();
  setSessionCookie(res, user); // this one stays signed in
  return ok(res, null, 200, 'Password changed.');
}

/* ----------------------------- Addresses ----------------------------- */

function normaliseDefaults(user: ReturnType<typeof currentUser>, preferredId?: string): void {
  const hasPreferred = preferredId && user.addresses.some((a) => String(a._id) === preferredId);
  user.addresses.forEach((a, i) => {
    a.isDefault = hasPreferred ? String(a._id) === preferredId : i === 0 ? true : false;
  });
}

export async function addAddress(req: Request, res: Response) {
  const user = currentUser(req);
  const body = req.body as z.infer<typeof addressSchema>;
  if (user.addresses.length >= 8) throw ApiError.badRequest('You can save up to 8 addresses. Remove one to add another.');
  user.addresses.push(body as (typeof user.addresses)[number]);
  const added = user.addresses[user.addresses.length - 1];
  if (body.isDefault || user.addresses.length === 1) normaliseDefaults(user, String(added._id));
  await user.save();
  return ok(res, userView(user), 201, 'Address saved.');
}

export async function updateAddress(req: Request, res: Response) {
  const user = currentUser(req);
  const body = req.body as z.infer<typeof addressSchema>;
  const id = String(req.params.id ?? '');
  const address = user.addresses.find((a) => String(a._id) === id);
  if (!address) throw ApiError.notFound('Address not found.');
  Object.assign(address, body);
  if (body.isDefault) normaliseDefaults(user, id);
  else if (!user.addresses.some((a) => a.isDefault)) normaliseDefaults(user);
  await user.save();
  return ok(res, userView(user), 200, 'Address updated.');
}

export async function deleteAddress(req: Request, res: Response) {
  const user = currentUser(req);
  const id = String(req.params.id ?? '');
  const before = user.addresses.length;
  user.addresses = user.addresses.filter((a) => String(a._id) !== id);
  if (user.addresses.length === before) throw ApiError.notFound('Address not found.');
  if (user.addresses.length > 0 && !user.addresses.some((a) => a.isDefault)) normaliseDefaults(user);
  await user.save();
  return ok(res, userView(user), 200, 'Address removed.');
}

/* ------------------------------ Wishlist ----------------------------- */

export async function getWishlist(req: Request, res: Response) {
  const user = currentUser(req);
  const items = await Dress.find({ _id: { $in: user.wishlist }, status: 'published' }).select(DRESS_CARD_FIELDS).lean();
  // Keep the order in which things were saved (newest first).
  const order = new Map(user.wishlist.map((id, i) => [String(id), i]));
  items.sort((a, b) => (order.get(String(b._id)) ?? 0) - (order.get(String(a._id)) ?? 0));
  return ok(res, items);
}

export async function addToWishlist(req: Request, res: Response) {
  const user = currentUser(req);
  const dressId = String(req.params.dressId ?? '');
  if (!isValidObjectId(dressId) || !(await Dress.exists({ _id: dressId, status: 'published' }))) {
    throw ApiError.notFound('This outfit is no longer available.');
  }
  const result = await User.updateOne({ _id: user._id }, { $addToSet: { wishlist: dressId } });
  if (result.modifiedCount === 1) await Dress.updateOne({ _id: dressId }, { $inc: { 'stats.wishlisted': 1 } });
  const fresh = await User.findById(user._id);
  return ok(res, fresh ? fresh.wishlist.map(String) : [], 200, 'Saved to your wishlist.');
}

export async function removeFromWishlist(req: Request, res: Response) {
  const user = currentUser(req);
  const dressId = String(req.params.dressId ?? '');
  if (!isValidObjectId(dressId)) throw ApiError.notFound('Not in your wishlist.');
  const result = await User.updateOne({ _id: user._id }, { $pull: { wishlist: dressId } });
  if (result.modifiedCount === 1) await Dress.updateOne({ _id: dressId, 'stats.wishlisted': { $gt: 0 } }, { $inc: { 'stats.wishlisted': -1 } });
  const fresh = await User.findById(user._id);
  return ok(res, fresh ? fresh.wishlist.map(String) : [], 200, 'Removed from your wishlist.');
}

/* ------------------------------- Credits ----------------------------- */

export async function creditHistory(req: Request, res: Response) {
  const user = await refreshCreditPeriod(currentUser(req));
  const history = await CreditTxn.find({ user: user._id }).sort({ createdAt: -1 }).limit(50).lean();
  return ok(res, { summary: creditSummary(user), history });
}
