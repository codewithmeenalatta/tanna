import sharp from 'sharp';
import { computeFit, type Adjustments, type Anchors, type PoseLandmarks } from './fit';

/**
 * Smart Pose-Fit: the offline engine used when no AI key is configured (or as a fallback).
 * It warps the dress's transparent layer onto the detected shoulders and hips, then blends the
 * photo's own light and shadow back over the fabric so it sits in the scene rather than on top of it.
 */
export interface SmartFitInput {
  /** Already normalised person photo (JPEG, EXIF orientation applied). */
  person: Buffer;
  width: number;
  height: number;
  layer: Buffer;
  anchors: Anchors;
  pose: PoseLandmarks | null;
  adjust: Adjustments;
}

/** Places an image at (left, top) on a transparent canvas, cropping whatever falls outside. */
async function placeOnCanvas(image: Buffer, left: number, top: number, canvasW: number, canvasH: number): Promise<Buffer> {
  const meta = await sharp(image).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  const x0 = Math.max(0, Math.round(left));
  const y0 = Math.max(0, Math.round(top));
  const x1 = Math.min(canvasW, Math.round(left) + w);
  const y1 = Math.min(canvasH, Math.round(top) + h);

  const canvas = sharp({ create: { width: canvasW, height: canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  if (x1 <= x0 || y1 <= y0) return canvas.png().toBuffer();

  const visible = await sharp(image)
    .extract({ left: x0 - Math.round(left), top: y0 - Math.round(top), width: x1 - x0, height: y1 - y0 })
    .png()
    .toBuffer();
  return canvas.composite([{ input: visible, left: x0, top: y0 }]).png().toBuffer();
}

export async function renderSmartFit(input: SmartFitInput): Promise<Buffer> {
  const { person, width, height, anchors, pose, adjust } = input;

  const layerMeta = await sharp(input.layer).metadata();
  const layerW = layerMeta.width ?? 600;
  const layerH = layerMeta.height ?? 1000;

  const fit = computeFit(pose, width, height, layerW, layerH, anchors, adjust);
  const scaledW = Math.max(4, Math.round(layerW * fit.scaleX));
  const scaledH = Math.max(4, Math.round(layerH * fit.scaleY));

  // 1) Scale, then rotate around the centre (sharp grows the canvas to fit the rotated image).
  const scaled = await sharp(input.layer).ensureAlpha().resize(scaledW, scaledH, { fit: 'fill' }).png().toBuffer();
  const degrees = (fit.angle * 180) / Math.PI;
  const rotated = Math.abs(degrees) < 0.2
    ? scaled
    : await sharp(scaled).rotate(degrees, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const rotatedMeta = await sharp(rotated).metadata();
  const rw = rotatedMeta.width ?? scaledW;
  const rh = rotatedMeta.height ?? scaledH;

  // 2) Where did the shoulder-centre anchor end up inside the rotated image?
  const ax = scaledW / 2 - scaledW / 2; // anchor is horizontally centred -> 0 relative to centre
  const ay = anchors.shoulderY * scaledH - scaledH / 2;
  const cos = Math.cos(fit.angle);
  const sin = Math.sin(fit.angle);
  const anchorInRotatedX = rw / 2 + ax * cos - ay * sin;
  const anchorInRotatedY = rh / 2 + ax * sin + ay * cos;

  const garment = await placeOnCanvas(rotated, fit.anchorX - anchorInRotatedX, fit.anchorY - anchorInRotatedY, width, height);

  // 3) Shading: the photo's broad light and shadow (heavily blurred so background texture such
  //    as bricks never shows through), centred on mid-grey, kept only where the garment is and
  //    blended with soft-light so the fabric picks up the scene's lighting.
  const stats = await sharp(person).greyscale().stats();
  const mean = stats.channels[0]?.mean ?? 128;
  const gain = 0.6;
  const offset = 128 - mean * gain;
  const shading = await sharp(person)
    .greyscale()
    .blur(Math.max(4, Math.min(width, height) / 90))
    .linear(gain, offset)
    .toColourspace('srgb')
    .ensureAlpha()
    .composite([{ input: garment, blend: 'dest-in' }])
    .png()
    .toBuffer();

  return sharp(person)
    .composite([
      { input: garment, blend: 'over' },
      { input: shading, blend: 'soft-light' },
    ])
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}
