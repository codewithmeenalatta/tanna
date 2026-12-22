import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ success: false, message: `No route for ${req.method} ${req.originalUrl}` });
};

function zodErrors(err: ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || 'form';
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (res.headersSent) return;

  if (err instanceof ApiError) {
    res.status(err.status).json({ success: false, message: err.message, ...(err.errors ? { errors: err.errors } : {}) });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ success: false, message: 'Check the highlighted fields.', errors: zodErrors(err) });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({
      success: false,
      message: tooBig ? `Images must be smaller than ${Math.round(env.upload.maxFileSizeBytes / 1048576)} MB.` : err.message,
    });
    return;
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const errors: Record<string, string> = {};
    for (const [key, value] of Object.entries(err.errors)) errors[key] = value.message;
    res.status(400).json({ success: false, message: 'Check the highlighted fields.', errors });
    return;
  }
  if (err instanceof mongoose.Error.VersionError) {
    res.status(409).json({ success: false, message: 'This was changed at the same moment by someone else. Reload and try again.' });
    return;
  }
  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({ success: false, message: `Invalid value for ${err.path}.` });
    return;
  }
  if (typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000) {
    res.status(409).json({ success: false, message: 'That record already exists.' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ success: false, message: 'The request body is not valid JSON.' });
    return;
  }

  console.error('[error]', err);
  res.status(500).json({
    success: false,
    message: env.isProduction ? 'Something went wrong on our side. Try again in a moment.' : String((err as Error)?.message ?? err),
  });
};
