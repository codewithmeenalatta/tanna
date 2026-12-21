import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { ENGINE_KEYS, type EngineKey } from '../config/catalog';

export interface IAdjustments {
  scale: number;
  width: number;
  length: number;
  x: number;
  y: number;
  rotation: number;
}

export interface ITryOnLook {
  user: Types.ObjectId | null;
  dress: Types.ObjectId;
  mode: 'photo' | 'live';
  engine: EngineKey;
  /** True when the requested AI engine failed and Smart Pose-Fit produced the result instead. */
  usedFallback: boolean;
  personImageUrl: string;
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
    personImageUrl: { type: String, default: '' },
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

export const TryOnLook: Model<ITryOnLook> = model<ITryOnLook>('TryOnLook', lookSchema);
