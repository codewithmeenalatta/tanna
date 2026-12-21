import type { Response } from 'express';

/** Every successful response has the shape { success: true, data, message? }. */
export function ok<T>(res: Response, data: T, status = 200, message?: string): Response {
  return res.status(status).json(message ? { success: true, data, message } : { success: true, data });
}

export function created<T>(res: Response, data: T, message?: string): Response {
  return ok(res, data, 201, message);
}
