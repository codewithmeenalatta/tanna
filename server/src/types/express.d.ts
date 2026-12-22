import type { UserDocument } from '../models/User';

declare global {
  namespace Express {
    interface Request {
      /** Set by optionalAuth / requireAuth when a valid session cookie is present. */
      user?: UserDocument;
      /** The exact JSON bytes, kept so webhook signatures can be checked. */
      rawBody?: Buffer;
    }
  }
}

export {};
