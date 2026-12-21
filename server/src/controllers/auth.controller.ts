import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { clearSessionCookie, setSessionCookie } from '../middlewares/auth';
import { User } from '../models/User';
import { refreshCreditPeriod } from '../services/credits';
import { userView } from '../services/views';
import { ApiError } from '../utils/ApiError';
import { created, ok } from '../utils/respond';
import type { loginSchema, registerSchema } from '../validators/schemas';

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
  return created(res, userView(user), 'Your account is ready.');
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
