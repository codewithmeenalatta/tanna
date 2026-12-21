import multer from 'multer';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';

/**
 * Files are kept in memory and re-encoded with sharp before anything is written to disk
 * (this also strips EXIF/GPS data from shoppers' photos).
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.upload.maxFileSizeBytes, files: 6, fields: 30 },
  fileFilter: (_req, file, cb) => {
    if (env.upload.allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(ApiError.badRequest('Upload a JPG, PNG or WebP image.'));
  },
});
