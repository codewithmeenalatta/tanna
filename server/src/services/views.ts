import type { UserDocument } from '../models/User';
import { creditSummary } from './credits';

/** The signed-in user as the client sees it (never includes the password hash). */
export function userView(user: UserDocument) {
  const plain = user.toObject();
  return {
    id: String(user._id),
    name: plain.name,
    email: plain.email,
    emailVerified: plain.emailVerified,
    role: plain.role,
    language: plain.language,
    phone: plain.phone,
    measurements: plain.measurements,
    addresses: plain.addresses.map((a) => ({ ...a, _id: String(a._id) })),
    wishlist: plain.wishlist.map(String),
    credits: creditSummary(user),
    createdAt: plain.createdAt,
  };
}

/** Fields a product card needs (lists, carousels, the studio's dress rail). */
export const DRESS_CARD_FIELDS =
  'slug name style type occasions price mrp images color fit sizes rating tags isFeatured status tryOn.layerUrl tryOn.palette tryOn.anchors tryOn.defaults stats.tryOns createdAt';
