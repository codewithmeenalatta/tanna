import { SIZE_CHART, SIZES, type Fit, type Size } from '../config/catalog';
import { clamp } from '../utils/text';

export interface SizeFinderInput {
  heightCm: number;
  weightKg: number;
  fitPreference: Fit;
  bustCm?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
  /** How the garment itself is cut. */
  garmentFit?: Fit;
}

export interface SizeRecommendation {
  size: Size;
  alternative: Size | null;
  confidence: 'high' | 'medium' | 'low';
  estimated: { bust: number; waist: number; hip: number };
  /** Translation keys for the reasons shown under the result. */
  notes: string[];
}

/**
 * Picks a size from body measurements. When only height and weight are given, bust/waist/hip
 * are estimated from BMI (good enough to start; measured values always win).
 */
export function recommendSize(input: SizeFinderInput): SizeRecommendation {
  const bmi = input.weightKg / (input.heightCm / 100) ** 2;
  const heightAdj = (input.heightCm - 160) * 0.08;
  const estimated = {
    bust: Math.round(input.bustCm ?? clamp(58 + 1.3 * bmi + heightAdj, 72, 125)),
    waist: Math.round(input.waistCm ?? clamp(38 + 1.55 * bmi + heightAdj, 56, 120)),
    hip: Math.round(input.hipCm ?? clamp(62 + 1.45 * bmi + heightAdj, 80, 130)),
  };
  const measuredCount = [input.bustCm, input.waistCm, input.hipCm].filter((v) => typeof v === 'number').length;

  // Fractional size index per measurement (0 = XS ... 5 = XXL), interpolated on the chart.
  const indexFor = (key: 'bust' | 'waist' | 'hip', value: number): number => {
    const points = SIZES.map((s) => SIZE_CHART[s][key]);
    if (value <= points[0]) return (value - points[0]) / 5;
    for (let i = 0; i < points.length - 1; i += 1) {
      if (value <= points[i + 1]) return i + (value - points[i]) / (points[i + 1] - points[i]);
    }
    return points.length - 1 + (value - points[points.length - 1]) / 5;
  };
  // The largest measurement decides: a garment that fits the hips but not the bust does not fit.
  let index = Math.max(indexFor('bust', estimated.bust), indexFor('waist', estimated.waist), indexFor('hip', estimated.hip));

  const notes: string[] = [];
  if (input.fitPreference === 'relaxed') {
    index += 0.45;
    notes.push('sizeFinder.note.relaxed');
  } else if (input.fitPreference === 'slim') {
    index -= 0.3;
    notes.push('sizeFinder.note.slim');
  }
  if (input.garmentFit === 'slim') {
    index += 0.3;
    notes.push('sizeFinder.note.slimCut');
  } else if (input.garmentFit === 'relaxed') {
    index -= 0.2;
    notes.push('sizeFinder.note.relaxedCut');
  }

  const clamped = clamp(index, 0, SIZES.length - 1);
  const rounded = Math.round(clamped);
  const fraction = clamped - Math.floor(clamped);
  const size = SIZES[rounded];
  const between = fraction > 0.3 && fraction < 0.7;
  const alternative = between ? SIZES[clamp(fraction < 0.5 ? rounded + 1 : rounded - 1, 0, SIZES.length - 1)] : null;
  if (between) notes.push('sizeFinder.note.between');
  if (measuredCount === 0) notes.push('sizeFinder.note.estimated');

  const confidence: SizeRecommendation['confidence'] =
    measuredCount >= 2 && !between ? 'high' : measuredCount >= 1 || !between ? 'medium' : 'low';

  return { size, alternative: alternative === size ? null : alternative, confidence, estimated, notes };
}
