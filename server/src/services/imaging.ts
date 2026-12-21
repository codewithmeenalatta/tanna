import sharp from 'sharp';

const NAMED_COLOURS: { name: string; hex: string }[] = [
  { name: 'Ivory', hex: '#efe8da' },
  { name: 'White', hex: '#f7f7f5' },
  { name: 'Beige', hex: '#d9c7a7' },
  { name: 'Camel', hex: '#b88a55' },
  { name: 'Brown', hex: '#6b4426' },
  { name: 'Black', hex: '#18181a' },
  { name: 'Charcoal', hex: '#3d3f45' },
  { name: 'Grey', hex: '#8d8f93' },
  { name: 'Silver', hex: '#c4c6c9' },
  { name: 'Gold', hex: '#c9a14a' },
  { name: 'Mustard', hex: '#c9a227' },
  { name: 'Yellow', hex: '#e6c33a' },
  { name: 'Marigold', hex: '#e1902a' },
  { name: 'Orange', hex: '#e2662a' },
  { name: 'Rust', hex: '#a84c24' },
  { name: 'Peach', hex: '#f0bfa0' },
  { name: 'Coral', hex: '#e7735f' },
  { name: 'Pink', hex: '#e59ab4' },
  { name: 'Rani pink', hex: '#c8287a' },
  { name: 'Red', hex: '#c6222c' },
  { name: 'Maroon', hex: '#6f1a24' },
  { name: 'Wine', hex: '#6e1830' },
  { name: 'Plum', hex: '#5d2a4f' },
  { name: 'Purple', hex: '#6b3fa0' },
  { name: 'Lavender', hex: '#b7a3d3' },
  { name: 'Navy', hex: '#1f2a4d' },
  { name: 'Cobalt', hex: '#2747a0' },
  { name: 'Blue', hex: '#3b6fb6' },
  { name: 'Powder blue', hex: '#a9c3cc' },
  { name: 'Teal', hex: '#1f7a80' },
  { name: 'Emerald', hex: '#1f6b4a' },
  { name: 'Green', hex: '#3f8a4a' },
  { name: 'Olive', hex: '#6d7a3e' },
  { name: 'Mint', hex: '#9bcfa6' },
];

function hexToRgb(hex: string): [number, number, number] {
  const v = hex.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('')}`;
}

export function nearestColourName(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  let best = NAMED_COLOURS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const c of NAMED_COLOURS) {
    const [cr, cg, cb] = hexToRgb(c.hex);
    // Weighted RGB distance, close enough to perceptual for naming swatches.
    const d = 2 * (r - cr) ** 2 + 4 * (g - cg) ** 2 + 3 * (b - cb) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = c;
    }
  }
  return best.name;
}

/**
 * Estimates the garment colour of a product photo from its centre, where the garment
 * usually is, ignoring near-white studio backgrounds.
 */
export async function estimateGarmentColour(input: Buffer): Promise<string> {
  const img = sharp(input).rotate();
  const meta = await img.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 20 || height < 20) return '#8a7a6a';
  const region = {
    left: Math.round(width * 0.3),
    top: Math.round(height * 0.35),
    width: Math.max(1, Math.round(width * 0.4)),
    height: Math.max(1, Math.round(height * 0.35)),
  };
  const { data, info } = await sharp(input)
    .rotate()
    .extract(region)
    .resize(24, 24, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const pr = data[i];
    const pg = data[i + 1];
    const pb = data[i + 2];
    if (pr > 238 && pg > 238 && pb > 238) continue; // studio white
    r += pr;
    g += pg;
    b += pb;
    n += 1;
  }
  if (n === 0) return '#efe8da';
  return rgbToHex(r / n, g / n, b / n);
}

/** Basic sanity check for uploaded photos. */
export async function readImageSize(input: Buffer): Promise<{ width: number; height: number }> {
  const meta = await sharp(input).rotate().metadata();
  // .rotate() does not change metadata width/height; swap for 90° EXIF orientations.
  const swap = (meta.orientation ?? 1) >= 5;
  const width = (swap ? meta.height : meta.width) ?? 0;
  const height = (swap ? meta.width : meta.height) ?? 0;
  return { width, height };
}
