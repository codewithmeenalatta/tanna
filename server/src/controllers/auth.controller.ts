import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { clearSessionCookie, currentUser, setSessionCookie } from '../middlewares/auth';
import { User } from '../models/User';
import { refreshCreditPeriod } from '../services/credits';
import { sendOtp, useOtp } from '../services/otp';
import { userView } from '../services/views';
import { ApiError } from '../utils/ApiError';
import { created, ok } from '../utils/respond';
import type { forgotPasswordSchema, loginSchema, otpSchema, registerSchema, resetPasswordSchema } from '../validators/schemas';

// Compared against when the email is unknown, so both paths take the same time.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 12);

export async function register(req: Request, res: Response) {
  const body = req.body as z.infer<typeof registerSchema>;
  if (await User.exists({ email: body.email })) {
    throw ApiError.conflict('An account with this email already exists. Sign in instead.');
  }
  const user = await User.create({
    name: body.name,
    email: body.email,
    password: await bcrypt.hash(body.password, 12),
    lastLoginAt: new Date(),
  });
  setSessionCookie(res, user);
  // The account exists either way; a failed email can be sent again from the verify page.
  const codeSent = await sendOtp(user, 'verify').then(
    () => true,
    (err: unknown) => {
      console.error('[auth] Sign-up code not sent:', err instanceof Error ? err.message : err);
      return false;
    },
  );
  const next = codeSent ? 'Enter the code we emailed you.' : 'We could not send your code yet, so ask for a new one.';
  return created(res, { ...userView(user), codeSent }, `Your account is ready. ${next}`);
}

/** Sends (again) the 6-digit code that confirms the signed-in user's email. */
export async function sendVerifyCode(req: Request, res: Response) {
  const user = currentUser(req);
  if (user.emailVerified) throw ApiError.badRequest('Your email is already verified.');
  await sendOtp(user, 'verify');
  return ok(res, null, 200, `We sent a new code to ${user.email}.`);
}

export async function verifyEmail(req: Request, res: Response) {
  const signedIn = currentUser(req);
  if (signedIn.emailVerified) return ok(res, userView(signedIn), 200, 'Your email is already verified.');
  const user = await useOtp(signedIn._id, 'verify', (req.body as z.infer<typeof otpSchema>).code);
  user.emailVerified = true;
  await user.save();
  return ok(res, userView(user), 200, 'Email verified. Orders and photo try-ons are open.');
}

const RESET_SENT = 'If an account uses this email, a 6-digit code is on its way. It works for 10 minutes.';

/** Same answer whether or not the email has an account, so nobody can probe for accounts. */
export async function forgotPassword(req: Request, res: Response) {
  const { email } = req.body as z.infer<typeof forgotPasswordSchema>;
  const user = await User.findOne({ email, isActive: true });
  if (user) {
    await sendOtp(user, 'reset').catch((err: unknown) => {
      if (!(err instanceof ApiError && err.status === 429)) throw err;
    });
  }
  return ok(res, null, 200, RESET_SENT);
}

/** Sets a new password with an emailed code, signs out every other device, and signs this one in. */
export async function resetPassword(req: Request, res: Response) {
  const body = req.body as z.infer<typeof resetPasswordSchema>;
  const account = await User.findOne({ email: body.email, isActive: true }).select('_id');
  if (!account) throw ApiError.badRequest('This code has expired or was tried too many times. Ask for a new code.', { code: 'Ask for a new code.' });
  const user = await useOtp(account._id, 'reset', body.code);
  user.password = await bcrypt.hash(body.password, 12);
  user.tokenVersion += 1;
  user.emailVerified = true; // the code reached their inbox
  user.lastLoginAt = new Date();
  await user.save();
  setSessionCookie(res, user);
  return ok(res, userView(user), 200, 'Your password is changed and you are signed in.');
}

export async function login(req: Request, res: Response) {
  const body = req.body as z.infer<typeof loginSchema>;
  const user = await User.findOne({ email: body.email }).select('+password');
  const matches = await bcrypt.compare(body.password, user?.password ?? DUMMY_HASH);
  if (!user || !matches) throw ApiError.unauthorized('Email or password is incorrect.');
  if (!user.isActive) throw ApiError.forbidden('This account has been deactivated. Contact support to restore it.');

  user.lastLoginAt = new Date();
  await user.save();
  await refreshCreditPeriod(user);
  setSessionCookie(res, user);
  return ok(res, userView(user), 200, `Welcome back, ${user.name.split(' ')[0]}.`);
}

export async function logout(_req: Request, res: Response) {
  clearSessionCookie(res);
  return ok(res, null, 200, 'Signed out.');
}

/** Returns the current user, or data: null for guests (200, so the console stays clean). */
export async function me(req: Request, res: Response) {
  if (!req.user) return ok(res, null);
  const user = await refreshCreditPeriod(req.user);
  return ok(res, userView(user));
}
