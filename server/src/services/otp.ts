import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Types } from 'mongoose';
import { env } from '../config/env';
import { User, type OtpPurpose, type UserDocument } from '../models/User';
import { ApiError } from '../utils/ApiError';
import { sendOtpEmail } from './mailer';

export const OTP_TTL_MS = 10 * 60_000;
/** A cash on delivery code is asked for at the moment of ordering, so it lives shorter. */
export const COD_OTP_TTL_MS = 5 * 60_000;
export const OTP_COOLDOWN_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 5;

// Keyed with the server secret, so a leaked database does not give away codes by brute force.
const hashCode = (userId: Types.ObjectId, purpose: OtpPurpose, code: string) =>
  createHmac('sha256', env.jwt.secret).update(`${String(userId)}:${purpose}:${code}`).digest('hex');

/** Makes a new code, stores its hash and emails it. A second request within a minute gets a 429. */
export async function sendOtp(user: UserDocument, purpose: OtpPurpose): Promise<void> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  const ttl = purpose === 'cod' ? COD_OTP_TTL_MS : OTP_TTL_MS;
  const otp = { purpose, hash: hashCode(user._id, purpose, code), expiresAt: new Date(now.getTime() + ttl), attempts: 0, sentAt: now };
  // One conditional write, so two quick clicks cannot both send an email.
  const claimed = await User.updateOne(
    { _id: user._id, $or: [{ 'otp.sentAt': { $exists: false } }, { 'otp.sentAt': { $lte: new Date(now.getTime() - OTP_COOLDOWN_MS) } }] },
    { $set: { otp } },
  );
  if (claimed.modifiedCount !== 1) throw new ApiError(429, 'A code was sent less than a minute ago. Check your inbox, or wait a minute and ask again.');
  try {
    await sendOtpEmail(user.email, code, purpose, ttl / 60_000);
  } catch (err) {
    await User.updateOne({ _id: user._id }, { $unset: { otp: 1 } });
    if (err instanceof ApiError) throw err;
    console.error('[mail] Sending failed:', err instanceof Error ? err.message : err);
    throw new ApiError(503, 'The email could not be sent. Try again in a minute.');
  }
}

/**
 * Checks a code. Each check uses up one of the 5 attempts before comparing (in one write), so
 * parallel guesses cannot get more tries. A right code is used up; returns the user.
 */
export async function useOtp(userId: Types.ObjectId, purpose: OtpPurpose, code: string): Promise<UserDocument> {
  const user = await User.findOneAndUpdate(
    { _id: userId, 'otp.purpose': purpose, 'otp.expiresAt': { $gt: new Date() }, 'otp.attempts': { $lt: OTP_MAX_ATTEMPTS } },
    { $inc: { 'otp.attempts': 1 } },
    { new: true },
  ).select('+otp');
  if (!user?.otp) throw ApiError.badRequest('This code has expired or was tried too many times. Ask for a new code.', { code: 'Ask for a new code.' });

  const given = Buffer.from(hashCode(user._id, purpose, code), 'hex');
  if (!timingSafeEqual(given, Buffer.from(user.otp.hash, 'hex'))) {
    const left = OTP_MAX_ATTEMPTS - user.otp.attempts;
    throw ApiError.badRequest(left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'That code is not right. Ask for a new code.', {
      code: 'That code is not right.',
    });
  }
  user.otp = undefined;
  return user;
}
