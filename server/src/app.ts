import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFound } from './middlewares/errorHandler';
import { ApiError } from './utils/ApiError';
import { api } from './routes';

export function createApp(): Express {
  const app = express();
  if (env.isProduction) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // MediaPipe pose detection runs as WebAssembly; the CDN is only a fallback.
          scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://cdn.jsdelivr.net', 'https://checkout.razorpay.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://storage.googleapis.com', 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
          // Razorpay Checkout opens in a frame.
          frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
          mediaSrc: ["'self'", 'blob:'],
          workerSrc: ["'self'", 'blob:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || env.clientOrigins.includes(origin)),
      credentials: true,
    }),
  );
  // With SameSite=None the session cookie rides along on requests from any website, and CORS only
  // hides the response. So refuse writes sent by pages other than the storefront or this API.
  // Requests without an Origin header (Razorpay's webhook, curl) are not from a browser page.
  app.use((req, _res, next) => {
    const origin = req.get('origin');
    if (env.cookie.sameSite !== 'none' || !origin || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (env.clientOrigins.includes(origin) || origin === `${req.protocol}://${req.get('host')}`) return next();
    next(ApiError.forbidden('This request came from another website, so it was refused.'));
  });
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => void ((req as Request).rawBody = buf) }));

  app.use('/uploads', express.static(env.paths.uploadDir, { maxAge: '7d', index: false }), notFound);
  app.use('/api', api);
  app.use('/api', notFound);

  // In production the API also serves the built storefront (client/dist).
  const indexHtml = path.join(env.paths.clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(env.paths.clientDist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.sendFile(indexHtml);
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({ success: true, data: { name: 'Taana API', storefront: env.clientOrigins[0] ?? null, health: '/api/health' } });
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
