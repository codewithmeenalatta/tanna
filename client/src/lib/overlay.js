/**
 * Garment placement maths. This mirrors server/src/services/tryon/fit.ts line for line so the
 * live camera, the free photo preview and the server's Smart Pose-Fit render all agree.
 */

export const GARMENT_EASE = 1.08;
export const DEFAULT_ADJUSTMENTS = { scale: 1, width: 1, length: 1, x: 0, y: 0, rotation: 0 };
export const DEFAULT_ANCHORS = { shoulderY: 0.14, shoulderSpan: 220 / 600, hipY: 0.45 };

/** Slider limits, identical to the server's normaliseAdjustments. */
export const ADJUSTMENT_LIMITS = {
  scale: { min: 0.5, max: 1.8, step: 0.01 },
  width: { min: 0.6, max: 1.6, step: 0.01 },
  length: { min: 0.6, max: 1.6, step: 0.01 },
  x: { min: -0.5, max: 0.5, step: 0.005 },
  y: { min: -0.5, max: 0.5, step: 0.005 },
  rotation: { min: -30, max: 30, step: 0.5 },
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export function normaliseAdjustments(input) {
  const a = { ...DEFAULT_ADJUSTMENTS, ...(input ?? {}) };
  return {
    scale: clamp(Number(a.scale) || 1, 0.5, 1.8),
    width: clamp(Number(a.width) || 1, 0.6, 1.6),
    length: clamp(Number(a.length) || 1, 0.6, 1.6),
    x: clamp(Number(a.x) || 0, -0.5, 0.5),
    y: clamp(Number(a.y) || 0, -0.5, 0.5),
    rotation: clamp(Number(a.rotation) || 0, -30, 30),
  };
}

/** Starting adjustments for a dress (its stored scale and vertical offset). */
export function adjustmentsFor(dress) {
  const d = dress?.tryOn?.defaults;
  return normaliseAdjustments({ scale: d?.scale ?? 1, y: d?.offsetY ?? 0 });
}

export function defaultPose() {
  return {
    leftShoulder: { x: 0.37, y: 0.25 },
    rightShoulder: { x: 0.63, y: 0.25 },
    leftHip: { x: 0.4, y: 0.53 },
    rightHip: { x: 0.6, y: 0.53 },
  };
}

export function computeFit(pose, imageWidth, imageHeight, layerWidth, layerHeight, anchors, adjust) {
  const p = pose ?? defaultPose();
  let a = { x: p.leftShoulder.x * imageWidth, y: p.leftShoulder.y * imageHeight };
  let b = { x: p.rightShoulder.x * imageWidth, y: p.rightShoulder.y * imageHeight };
  if (a.x > b.x) [a, b] = [b, a];

  const shoulderMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const shoulderPx = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));
  const tilt = clamp(Math.atan2(b.y - a.y, b.x - a.x), -0.6, 0.6);
  const baseScale = ((shoulderPx * GARMENT_EASE) / (anchors.shoulderSpan * layerWidth)) * adjust.scale;

  let stretch = 1;
  let angle = tilt;
  if (p.leftHip && p.rightHip) {
    const hipMid = {
      x: ((p.leftHip.x + p.rightHip.x) / 2) * imageWidth,
      y: ((p.leftHip.y + p.rightHip.y) / 2) * imageHeight,
    };
    const dx = hipMid.x - shoulderMid.x;
    const dy = hipMid.y - shoulderMid.y;
    const torsoPx = Math.hypot(dx, dy);
    const layerTorsoPx = (anchors.hipY - anchors.shoulderY) * layerHeight * baseScale;
    if (layerTorsoPx > 0) stretch = clamp(torsoPx / layerTorsoPx, 0.8, 1.3);
    if (dy > 0) {
      const lean = clamp(Math.atan2(-dx, dy), -0.35, 0.35);
      angle = 0.4 * tilt + 0.6 * lean;
    }
  }

  return {
    anchorX: shoulderMid.x + adjust.x * imageWidth,
    anchorY: shoulderMid.y + adjust.y * imageHeight,
    angle: angle + (adjust.rotation * Math.PI) / 180,
    scaleX: baseScale * adjust.width,
    scaleY: baseScale * stretch * adjust.length,
  };
}

/**
 * Draws the garment layer onto a 2D canvas context whose drawing area is `width` × `height`.
 * The layer's shoulder-centre anchor (horizontal centre, shoulderY down) lands on the fit anchor,
 * exactly as the server composites it.
 */
export function drawGarment(ctx, layer, pose, width, height, anchors, adjust) {
  if (!layer?.naturalWidth) return null;
  const lw = layer.naturalWidth;
  const lh = layer.naturalHeight;
  const fit = computeFit(pose, width, height, lw, lh, anchors ?? DEFAULT_ANCHORS, adjust);
  const sw = lw * fit.scaleX;
  const sh = lh * fit.scaleY;
  ctx.save();
  ctx.translate(fit.anchorX, fit.anchorY);
  ctx.rotate(fit.angle);
  ctx.drawImage(layer, -sw / 2, -(anchors ?? DEFAULT_ANCHORS).shoulderY * sh, sw, sh);
  ctx.restore();
  return fit;
}

/** MediaPipe pose indices for the four joints the fit uses. */
const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_HIP = 23;
const R_HIP = 24;

/**
 * Converts MediaPipe landmarks (normalised 0..1) to the { leftShoulder, ... } shape the fit and
 * the API expect. Returns null without both shoulders. `mirror` flips x for a selfie view.
 */
export function poseFromLandmarks(landmarks, { mirror = false, minVisibility = 0.5 } = {}) {
  if (!landmarks?.length) return null;
  const point = (i) => {
    const lm = landmarks[i];
    if (!lm || (lm.visibility !== undefined && lm.visibility < minVisibility)) return null;
    return { x: mirror ? 1 - lm.x : lm.x, y: lm.y };
  };
  const leftShoulder = point(L_SHOULDER);
  const rightShoulder = point(R_SHOULDER);
  if (!leftShoulder || !rightShoulder) return null;
  return { leftShoulder, rightShoulder, leftHip: point(L_HIP), rightHip: point(R_HIP) };
}

/** Exponential smoothing between frames so the garment does not jitter. */
export function smoothPose(prev, next, alpha = 0.45) {
  if (!prev || !next) return next;
  const mix = (a, b) => (a && b ? { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha } : b);
  return {
    leftShoulder: mix(prev.leftShoulder, next.leftShoulder),
    rightShoulder: mix(prev.rightShoulder, next.rightShoulder),
    leftHip: mix(prev.leftHip, next.leftHip),
    rightHip: mix(prev.rightHip, next.rightHip),
  };
}

/** Loads an image element (same-origin uploads need no CORS; other origins ask for it). */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    try {
      if (new URL(src, window.location.href).origin !== window.location.origin) img.crossOrigin = 'anonymous';
    } catch {
      // relative URL: same origin
    }
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}
