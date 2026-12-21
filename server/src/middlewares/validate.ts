import type { RequestHandler, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

/** Replaces req.body with the parsed (trimmed, coerced) value; a ZodError becomes a 400 response. */
export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    req.body = schema.parse(req.body ?? {});
    next();
  };
}

/**
 * Express 5 makes req.query read-only, so the parsed query is stored on res.locals.query.
 * Read it in controllers with queryOf<typeof schema>(res).
 */
export function validateQuery(schema: ZodTypeAny): RequestHandler {
  return (req, res, next) => {
    res.locals.query = schema.parse(req.query ?? {});
    next();
  };
}

export function queryOf<S extends ZodTypeAny>(res: Response): z.infer<S> {
  return res.locals.query as z.infer<S>;
}
