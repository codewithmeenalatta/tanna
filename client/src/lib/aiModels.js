/** The Space that paints the legs below a waist-up photo (server: services/tryon/outpaint.ts). */
export const PHOTO_EXTENDER = 'multimodalart/flux-fill-outpaint';

/** Readable names for the Hugging Face Spaces and providers that make AI try-ons. */
const MODEL_NAMES = {
  'yisol/idm-vton': 'IDM-VTON',
  'jallenjia/change-clothes-ai': 'IDM-VTON (dress mode)',
  'franciszzj/leffa': 'Leffa',
  'levihsu/ootdiffusion': 'OOTDiffusion',
  'fashn tryon-v1.6': 'FASHN',
  'replicate idm-vton': 'IDM-VTON on Replicate',
};

export function modelName(model) {
  return model ? (MODEL_NAMES[model.toLowerCase()] ?? model) : '';
}
