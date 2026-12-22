import sharp from 'sharp';
import { AI_HEIGHT, AI_WIDTH } from './engine';
import { toFailure, TryOnFailure } from './failures';
import { runSpace, type SpaceProgress } from './hfSpaces';

/**
 * "Extend half photo to full body (beta)": a waist-up photo is shrunk to the top of a 3:4 frame and
 * a free outpainting Space (FLUX.1 Fill on ZeroGPU) paints the hips, legs and feet below it, keeping
 * the original pixels. The result then goes to the normal garment try-on.
 * Checked against the Space's /gradio_api/info in December 2026 (fffiloni/diffusers-image-outpaint,
 * the same API on SDXL, answered every API call with "404: Not Found" then).
 */
export const OUTPAINT_SPACE = 'multimodalart/flux-fill-outpaint';

/** Queue and painting together; past this the try-on stops and the credit is returned. */
const OUTPAINT_LIMIT_MS = 120_000;
/** Share of the frame height the waist-up photo keeps; the waist sits near 45% of a standing figure. */
const KEEP_PERCENT = 45;

/** Returns a 768 x 1024 full-body version of a waist-up photo. Throws a TryOnFailure naming the step. */
export async function extendToFullBody(person: Buffer, onProgress: (p: SpaceProgress) => void): Promise<Buffer> {
  const source = await sharp(person).resize({ width: AI_WIDTH, height: AI_HEIGHT, fit: 'cover' }).jpeg({ quality: 92 }).toBuffer();
  let painted: Buffer;
  try {
    painted = await runSpace(
      OUTPAINT_SPACE,
      {
        endpoint: '/inpaint', // outputs: the extended photo, then a mask preview
        payload: {
          image: new Blob([new Uint8Array(source)], { type: 'image/jpeg' }),
          width: AI_WIDTH,
          height: AI_HEIGHT,
          overlap_percentage: 10,
          num_inference_steps: 20, // the Space's default is 28; 20 is quicker and still clean
          resize_option: 'Custom',
          custom_resize_percentage: KEEP_PERCENT,
          prompt_input: 'full body photo of the same person standing, natural hips, legs and feet, plain studio background',
          alignment: 'Top',
          overlap_left: true,
          overlap_right: true,
          overlap_top: false, // the head stays at the top edge, untouched
          overlap_bottom: true,
        },
      },
      1,
      OUTPAINT_LIMIT_MS,
      onProgress,
    );
  } catch (err) {
    const failure = toFailure(err, OUTPAINT_SPACE);
    throw new TryOnFailure(
      failure.code,
      `Extending the photo to full body did not work. ${failure.message}`.slice(0, 480),
      failure.retryAfterSec,
      OUTPAINT_SPACE,
    );
  }
  return sharp(painted).rotate().resize({ width: AI_WIDTH, height: AI_HEIGHT, fit: 'cover' }).jpeg({ quality: 92 }).toBuffer();
}
