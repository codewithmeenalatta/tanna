import type { CookieOptions, NextFunction, Request, RequestHandler, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { isValidObjectId } from 'mongoose';
import { env } from '../config/env';
import { User, type Role, type UserDocument } from '../models/User';
import { ApiError } from '../utils/ApiError';

interface SessionPayload {
  sub: string;
  role: Role;
  /** The user's tokenVersion when the token was made; missing in tokens from before it existed. */
  tv?: number;
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    partitioned: env.cookie.partitioned,
    path: '/',
  };
}

export function setSessionCookie(res: Response, user: UserDocument): void {
  const payload: SessionPayload = { sub: user.id as string, role: user.role, tv: user.tokenVersion };
  const token = jwt.sign(payload, env.jwt.secret, {
    expiresIn: env.jwt.expiresIn as SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
  res.cookie(env.cookie.name, token, { ...cookieOptions(), maxAge: env.cookie.maxAgeMs });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(env.cookie.name, cookieOptions());
  // Sessions started before cookies were partitioned live in a separate, unpartitioned cookie.
  if (env.cookie.partitioned) res.clearCookie(env.cookie.name, { ...cookieOptions(), partitioned: false });
}

async function loadSessionUser(req: Request): Promise<UserDocument | null> {
  const token: unknown = req.cookies?.[env.cookie.name];
  if (typeof token !== 'string' || token === '') return null;
  let payload: SessionPayload;
  try {
    payload = jwt.verify(token, env.jwt.secret, { algorithms: ['HS256'] }) as SessionPayload;
  } catch {
    return null;
  }
  if (!isValidObjectId(payload.sub)) return null;
  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || (payload.tv ?? 0) !== user.tokenVersion) return null;
  return user;
}

/** Attaches req.user when a valid session exists; never rejects. */
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  req.user = (await loadSessionUser(req)) ?? undefined;
  next();
};

/** Rejects with 401 unless a valid session exists. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const user = await loadSessionUser(req);
  if (!user) throw ApiError.unauthorized();
  req.user = user;
  next();
};

/** Use after requireAuth. The role is re-read from the database on every request. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw ApiError.unauthorized();
    if (!roles.includes(req.user.role)) throw ApiError.forbidden('This area is for administrators only.');
    next();
  };
}

/** Use after requireAuth: orders and photo try-on credits need a confirmed email. */
export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (!req.user) throw ApiError.unauthorized();
  if (!req.user.emailVerified) throw ApiError.forbidden('Verify your email first. Enter the 6-digit code we emailed you.');
  next();
};

/** Narrowing helper for controllers that run behind requireAuth. */
export function currentUser(req: Request): UserDocument {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}
