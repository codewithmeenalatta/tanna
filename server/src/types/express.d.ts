import type { UserDocument } from '../models/User';

declare global {
  namespace Express {
    interface Request {
      /** Set by optionalAuth / requireAuth when a valid session cookie is present. */
      user?: UserDocument;
    }
  }
}

export {};
