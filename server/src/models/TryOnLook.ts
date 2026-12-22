import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { ENGINE_KEYS, type EngineKey } from '../config/catalog';
import { FAILURE_CODES, type FailureCode } from '../services/tryon/failures';

export interface IAdjustments {
  scale: number;
  width: number;
  length: number;
  x: number;
  y: number;
  rotation: number;
}

/** Live status of an AI render while it waits in a Hugging Face queue or runs. */
export interface ILookProgress {
  phase: 'connecting' | 'queued' | 'generating';
  model: string;
  attempt: number;
  queuePosition: number | null;
  queueSize: number | null;
  etaSec: number | null;
}

export interface ITryOnLook {
  user: Types.ObjectId | null;
  dress: Types.ObjectId;
  mode: 'photo' | 'live';
  engine: EngineKey;
  /** True when a backup Hugging Face Space made the result because the main one was unavailable. */
  usedFallback: boolean;
  /** The waist-up photo was extended to full body by AI before the try-on. */
  extended: boolean;
  /** The AI model or Hugging Face Space that made the result (empty for Smart Pose-Fit). */
  model: string;
  progress: ILookProgress | null;
  errorCode: FailureCode | '';
  /** For quota errors: seconds until the provider accepts renders again. */
  retryAfterSec: number | null;
  /** Which credit paid for the render, so a failed or interrupted render can refund it. */
  creditSource: 'allowance' | 'bonus' | '';
  personImageUrl: string;
  /** Fingerprint of the uploaded photo, outfit photo and engine; a repeat AI try-on reuses the result. */
  photoHash: string;
  resultImageUrl: string;
  status: 'processing' | 'done' | 'failed';
  error: string;
  durationMs: number;
  creditsCharged: number;
  savedToGallery: boolean;
  isFavorite: boolean;
  adjustments: IAdjustments | null;
  createdAt: Date;
  updatedAt: Date;
}

export type TryOnLookDocument = HydratedDocument<ITryOnLook>;

const lookSchema = new Schema<ITryOnLook>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    dress: { type: Schema.Types.ObjectId, ref: 'Dress', required: true, index: true },
    mode: { type: String, enum: ['photo', 'live'], required: true },
    engine: { type: String, enum: ENGINE_KEYS as unknown as string[], required: true },
    usedFallback: { type: Boolean, default: false },
    extended: { type: Boolean, default: false },
    model: { type: String, default: '' },
    progress: {
      type: new Schema<ILookProgress>(
        {
          phase: { type: String, enum: ['connecting', 'queued', 'generating'] },
          model: String,
          attempt: Number,
          queuePosition: { type: Number, default: null },
          queueSize: { type: Number, default: null },
          etaSec: { type: Number, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    errorCode: { type: String, enum: ['', ...FAILURE_CODES], default: '' },
    retryAfterSec: { type: Number, default: null },
    creditSource: { type: String, enum: ['', 'allowance', 'bonus'], default: '' },
    personImageUrl: { type: String, default: '' },
    photoHash: { type: String, default: '' },
    resultImageUrl: { type: String, default: '' },
    status: { type: String, enum: ['processing', 'done', 'failed'], default: 'processing' },
    error: { type: String, default: '', maxlength: 500 },
    durationMs: { type: Number, default: 0 },
    creditsCharged: { type: Number, default: 0 },
    savedToGallery: { type: Boolean, default: false },
    isFavorite: { type: Boolean, default: false },
    adjustments: {
      type: new Schema<IAdjustments>(
        {
          scale: Number,
          width: Number,
          length: Number,
          x: Number,
          y: Number,
          rotation: Number,
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);

lookSchema.index({ user: 1, savedToGallery: 1, createdAt: -1 });
lookSchema.index({ createdAt: -1 });
lookSchema.index({ status: 1, updatedAt: 1 });

export const TryOnLook: Model<ITryOnLook> = model<ITryOnLook>('TryOnLook', lookSchema);
