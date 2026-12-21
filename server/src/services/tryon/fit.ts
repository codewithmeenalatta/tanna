/**
 * Pose-to-garment maths shared by the server compositor (Smart Pose-Fit) and mirrored in
 * client/src/lib/overlay.js for the live camera, so both modes place garments identically.
 */
import { clamp } from '../../utils/text';

export interface Point {
  /** 0..1, fraction of the image width. */
  x: number;
  /** 0..1, fraction of the image height. */
  y: number;
}

export interface PoseLandmarks {
  leftShoulder: Point;
  rightShoulder: Point;
  leftHip?: Point | null;
  rightHip?: Point | null;
}

export interface Adjustments {
  /** Overall size multiplier (1 = matched to the shoulders). */
  scale: number;
  /** Extra horizontal stretch. */
  width: number;
  /** Extra vertical stretch. */
  length: number;
  /** Offsets as fractions of the image width/height. */
  x: number;
  y: number;
  /** Extra rotation in degrees. */
  rotation: number;
}

/** Extra width so a garment covers the body instead of matching it joint to joint. */
export const GARMENT_EASE = 1.08;

export const DEFAULT_ADJUSTMENTS: Adjustments = { scale: 1, width: 1, length: 1, x: 0, y: 0, rotation: 0 };

export interface Anchors {
  shoulderY: number;
  shoulderSpan: number;
  hipY: number;
}

export interface FitTransform {
  /** Pixel position where the layer's shoulder-centre anchor lands. */
  anchorX: number;
  anchorY: number;
  /** Rotation in radians (positive = clockwise on screen). */
  angle: number;
  /** Scale factors applied to the layer image. */
  scaleX: number;
  scaleY: number;
}

export function normaliseAdjustments(input: Partial<Adjustments> | null | undefined): Adjustments {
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

/** A reasonable default when no body was detected: a centred, front-facing person. */
export function defaultPose(): PoseLandmarks {
  return {
    leftShoulder: { x: 0.37, y: 0.25 },
    rightShoulder: { x: 0.63, y: 0.25 },
    leftHip: { x: 0.4, y: 0.53 },
    rightHip: { x: 0.6, y: 0.53 },
  };
}

export function computeFit(
  pose: PoseLandmarks | null,
  imageWidth: number,
  imageHeight: number,
  layerWidth: number,
  layerHeight: number,
  anchors: Anchors,
  adjust: Adjustments,
): FitTransform {
  const p = pose ?? defaultPose();
  let a = { x: p.leftShoulder.x * imageWidth, y: p.leftShoulder.y * imageHeight };
  let b = { x: p.rightShoulder.x * imageWidth, y: p.rightShoulder.y * imageHeight };
  if (a.x > b.x) [a, b] = [b, a]; // a is the shoulder on the left side of the image

  const shoulderMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const shoulderPx = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));
  const tilt = clamp(Math.atan2(b.y - a.y, b.x - a.x), -0.6, 0.6);

  // Clothes sit over the body, so they come out slightly wider than the shoulder joints.
  const baseScale = ((shoulderPx * GARMENT_EASE) / (anchors.shoulderSpan * layerWidth)) * adjust.scale;

  // Stretch vertically so the garment's hip line meets the detected hips (within limits), and
  // lean the garment along the shoulder-to-hip line so a shifted hip is still covered.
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
      // Positive angles turn the garment clockwise on screen, which swings the hem to the left.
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

/** Parses the landmarks JSON a browser sends with a photo; returns null when unusable. */
export function parsePose(raw: unknown): PoseLandmarks | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const isPoint = (v: unknown): v is Point =>
    typeof v === 'object' &&
    v !== null &&
    Number.isFinite((v as Point).x) &&
    Number.isFinite((v as Point).y) &&
    (v as Point).x > -0.2 &&
    (v as Point).x < 1.2 &&
    (v as Point).y > -0.2 &&
    (v as Point).y < 1.2;
  const d = data as Record<string, unknown>;
  if (!isPoint(d.leftShoulder) || !isPoint(d.rightShoulder)) return null;
  return {
    leftShoulder: d.leftShoulder,
    rightShoulder: d.rightShoulder,
    leftHip: isPoint(d.leftHip) ? d.leftHip : null,
    rightHip: isPoint(d.rightHip) ? d.rightHip : null,
  };
}

export function parseAdjustments(raw: unknown): Adjustments {
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_ADJUSTMENTS;
  try {
    return normaliseAdjustments(JSON.parse(raw) as Partial<Adjustments>);
  } catch {
    return DEFAULT_ADJUSTMENTS;
  }
}
