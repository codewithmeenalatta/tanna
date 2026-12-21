import { model, Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import {
  DRESS_STATUSES,
  DRESS_TYPES,
  FITS,
  GARMENT_PATTERNS,
  OCCASIONS,
  SIZES,
  SOURCE_PROVIDERS,
  STYLES,
  type DressStatus,
  type DressType,
  type Fit,
  type GarmentPattern,
  type Occasion,
  type Size,
  type SourceProvider,
  type Style,
} from '../config/catalog';

export interface IDressImage {
  url: string;
  alt: string;
  credit: string;
}

export interface ITryOnConfig {
  /** Transparent PNG used by the live camera overlay and the Smart Pose-Fit engine. */
  layerUrl: string;
  /** True when the layer was drawn from the type + colours (false = an uploaded cut-out). */
  layerGenerated: boolean;
  /** Clean product photo sent to FASHN / Replicate; falls back to the first image. */
  aiGarmentUrl: string;
  /** Colours and pattern used to draw the generated layer. */
  palette: { base: string; trim: string; accent: string; pattern: GarmentPattern };
  /** Anchor points inside the layer, as fractions of its width/height. */
  anchors: { shoulderY: number; shoulderSpan: number; hipY: number };
  /** Default fine-tuning applied before the shopper adjusts anything. */
  defaults: { scale: number; offsetY: number };
}

export interface IDress {
  slug: string;
  name: string;
  description: string;
  style: Style;
  type: DressType;
  occasions: Occasion[];
  price: number;
  mrp: number;
  images: IDressImage[];
  color: { name: string; hex: string };
  fabric: string;
  care: string;
  fit: Fit;
  sizes: { size: Size; stock: number }[];
  rating: { average: number; count: number };
  tags: string[];
  tryOn: ITryOnConfig;
  status: DressStatus;
  isFeatured: boolean;
  source: { provider: SourceProvider; externalId: string; syncedAt: Date | null };
  stats: { tryOns: number; wishlisted: number; sold: number };
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DressDocument = HydratedDocument<IDress>;

const dressSchema = new Schema<IDress>(
  {
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 90 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1200, default: '' },
    style: { type: String, required: true, enum: STYLES as unknown as string[], index: true },
    type: { type: String, required: true, enum: DRESS_TYPES as unknown as string[], index: true },
    occasions: { type: [{ type: String, enum: OCCASIONS as unknown as string[] }], default: [], index: true },
    price: { type: Number, required: true, min: 0 },
    mrp: { type: Number, required: true, min: 0 },
    images: {
      type: [
        new Schema<IDressImage>(
          {
            url: { type: String, required: true },
            alt: { type: String, default: '' },
            credit: { type: String, default: '' },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    color: {
      name: { type: String, trim: true, maxlength: 40, default: 'Multi' },
      hex: { type: String, trim: true, match: /^#[0-9a-fA-F]{6}$/, default: '#8a7a6a' },
    },
    fabric: { type: String, trim: true, maxlength: 120, default: '' },
    care: { type: String, trim: true, maxlength: 200, default: '' },
    fit: { type: String, enum: FITS as unknown as string[], default: 'regular' },
    sizes: {
      type: [
        new Schema(
          {
            size: { type: String, enum: SIZES as unknown as string[], required: true },
            stock: { type: Number, min: 0, default: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    rating: {
      average: { type: Number, min: 0, max: 5, default: 0 },
      count: { type: Number, min: 0, default: 0 },
    },
    tags: { type: [String], default: [] },
    tryOn: {
      layerUrl: { type: String, default: '' },
      layerGenerated: { type: Boolean, default: true },
      aiGarmentUrl: { type: String, default: '' },
      palette: {
        base: { type: String, default: '#8a7a6a' },
        trim: { type: String, default: '#c9a14a' },
        accent: { type: String, default: '#f1e9dc' },
        pattern: { type: String, enum: GARMENT_PATTERNS as unknown as string[], default: 'plain' },
      },
      anchors: {
        shoulderY: { type: Number, min: 0, max: 1, default: 0.14 },
        shoulderSpan: { type: Number, min: 0.05, max: 1, default: 0.3667 },
        hipY: { type: Number, min: 0, max: 1, default: 0.45 },
      },
      defaults: {
        scale: { type: Number, min: 0.5, max: 2, default: 1 },
        offsetY: { type: Number, min: -0.5, max: 0.5, default: 0 },
      },
    },
    status: { type: String, enum: DRESS_STATUSES as unknown as string[], default: 'published', index: true },
    isFeatured: { type: Boolean, default: false },
    source: {
      provider: { type: String, enum: SOURCE_PROVIDERS as unknown as string[], default: 'admin' },
      externalId: { type: String, default: '' },
      syncedAt: { type: Date, default: null },
    },
    stats: {
      tryOns: { type: Number, default: 0, min: 0 },
      wishlisted: { type: Number, default: 0, min: 0 },
      sold: { type: Number, default: 0, min: 0 },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

dressSchema.index({ name: 'text', description: 'text', tags: 'text', fabric: 'text' });
dressSchema.index({ status: 1, style: 1, price: 1 });
dressSchema.index({ 'source.provider': 1, 'source.externalId': 1 });
dressSchema.index({ 'stats.tryOns': -1 });

export const Dress: Model<IDress> = model<IDress>('Dress', dressSchema);
