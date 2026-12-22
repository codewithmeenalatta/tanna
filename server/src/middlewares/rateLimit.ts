import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

const message = (text: string) => ({ success: false, message: text });

/** Login / register: slows down password guessing. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isTest ? 1000 : 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Too many sign-in attempts. Wait a few minutes and try again.'),
});

/** Emailed codes: limits sending (inbox flooding) and guessing. */
export const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isTest ? 1000 : 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Too many code requests. Wait a few minutes and try again.'),
});

/** Photo try-on renders are expensive (AI engines bill per image). */
export const tryOnLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: env.isTest ? 1000 : 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('You are creating try-ons very quickly. Wait a few minutes and try again.'),
});

/** Lightweight analytics pings from the live camera. */
export const trackLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.isTest ? 1000 : 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: message('Too many requests.'),
});
