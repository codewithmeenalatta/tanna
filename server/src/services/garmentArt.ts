import sharp from 'sharp';
import type { DressType, GarmentPattern } from '../config/catalog';

/**
 * Draws transparent garment layers for the live camera overlay and the Smart Pose-Fit engine.
 *
 * Every layer shares one coordinate system (600 x 1000):
 *  - shoulder joints at (190, 140) and (410, 140)  -> shoulderY 0.14, shoulderSpan 220/600
 *  - natural waist around y 360, hip joints around y 450
 *  - floor-length hems end near y 970
 * so the same pose maths positions any garment type.
 */

export const LAYER_WIDTH = 600;
export const LAYER_HEIGHT = 1000;
export const DEFAULT_ANCHORS = { shoulderY: 0.14, shoulderSpan: 220 / 600, hipY: 0.45 } as const;

export interface GarmentPalette {
  /** Main fabric colour. */
  base: string;
  /** Borders, zari, embroidery and small details. */
  trim: string;
  /** Secondary piece (blouse, choli, pants, dupatta, belt) and print colour. */
  accent: string;
  pattern: GarmentPattern;
}

/* ------------------------------------------------------------------ */
/* Colour helpers                                                      */
/* ------------------------------------------------------------------ */

function toRgb(hex: string): [number, number, number] {
  const v = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '8a7a6a';
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('')}`;
}

/** amount > 0 lightens towards white, amount < 0 darkens towards black. */
export function shade(hex: string, amount: number): string {
  const [r, g, b] = toRgb(hex);
  const target = amount >= 0 ? 255 : 0;
  const t = Math.abs(amount);
  return toHex([r + (target - r) * t, g + (target - g) * t, b + (target - b) * t]);
}

function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = toRgb(a);
  const [r2, g2, b2] = toRgb(b);
  return toHex([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t]);
}

/* ------------------------------------------------------------------ */
/* Path helpers                                                        */
/* ------------------------------------------------------------------ */

/** Mirrors an absolute path (M/L/Q/C/Z with x,y pairs only) across the vertical centre line. */
function mirror(d: string): string {
  let index = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (num) => {
    const out = index % 2 === 0 ? String(LAYER_WIDTH - Number(num)) : num;
    index += 1;
    return out;
  });
}

type Neck = 'round' | 'v' | 'deep-v' | 'boat' | 'square';

const NECKS: Record<Neck, { path: string; left: [number, number]; right: [number, number] }> = {
  round: { path: 'M 262 120 Q 300 170 338 120', left: [262, 120], right: [338, 120] },
  v: { path: 'M 260 118 L 300 214 L 340 118', left: [260, 118], right: [340, 118] },
  'deep-v': { path: 'M 256 116 L 300 262 L 344 116', left: [256, 116], right: [344, 116] },
  boat: { path: 'M 236 128 Q 300 152 364 128', left: [236, 128], right: [364, 128] },
  square: { path: 'M 250 124 L 250 190 L 350 190 L 350 124', left: [250, 124], right: [350, 124] },
};

/** Fitted bodice/kurta from the shoulders down to bottomY. */
function torso(neck: Neck, bottomY: number, bottomHalf: number, waist?: { y: number; half: number }): string {
  const n = NECKS[neck];
  const rightSide = waist
    ? `Q ${300 + waist.half + 12} ${(234 + waist.y) / 2} ${300 + waist.half} ${waist.y} L ${300 + bottomHalf} ${bottomY}`
    : `Q ${300 + bottomHalf + 14} ${(234 + bottomY) / 2} ${300 + bottomHalf} ${bottomY}`;
  const leftSide = waist
    ? `L ${300 - waist.half} ${waist.y} Q ${300 - waist.half - 12} ${(234 + waist.y) / 2} 190 234`
    : `Q ${300 - bottomHalf - 14} ${(234 + bottomY) / 2} 190 234`;
  return `${n.path} L 428 140 Q 418 188 410 234 ${rightSide} L ${300 - bottomHalf} ${bottomY} ${leftSide} Q 182 188 172 140 Z`;
}

const SLEEVES = {
  cap: 'M 428 140 Q 452 156 460 184 L 444 224 Q 426 230 410 234 Z',
  short: 'M 428 140 Q 458 158 472 196 L 454 264 Q 432 252 410 234 Z',
  elbow: 'M 428 140 Q 462 166 472 220 L 476 330 L 440 336 L 428 256 Q 420 244 410 234 Z',
  threeQuarter: 'M 428 140 Q 462 168 472 232 L 484 420 L 448 426 L 432 262 Q 422 246 410 234 Z',
  long: 'M 432 136 Q 468 168 478 240 L 488 502 L 450 508 L 434 270 Q 424 250 410 234 Z',
} as const;

const SLEEVE_CUFFS: Record<keyof typeof SLEEVES, string> = {
  cap: 'M 444 222 L 460 184',
  short: 'M 454 262 L 472 198',
  elbow: 'M 440 334 L 476 328',
  threeQuarter: 'M 448 424 L 484 418',
  long: 'M 450 506 L 488 500',
};

/* ------------------------------------------------------------------ */
/* Garment shapes                                                      */
/* ------------------------------------------------------------------ */

type Fill = 'base' | 'trim' | 'accent' | 'lapel';

interface Piece {
  d: string;
  fill: Fill;
  pattern?: boolean;
  opacity?: number;
}

interface Band {
  d: string;
  color: 'trim' | 'accent' | 'dark';
  width: number;
  /** Index of the piece this band is clipped to (keeps borders inside the fabric). */
  clip?: number;
}

interface Shape {
  pieces: Piece[];
  bands: Band[];
  folds: { d: string; clip: number }[];
  /** Small extras (buttons) drawn last. */
  dots?: { x: number; y: number; r: number; color: 'trim' | 'accent' | 'dark' }[];
}

function sleevePair(kind: keyof typeof SLEEVES, fill: Fill, pattern = true): Piece[] {
  return [
    { d: SLEEVES[kind], fill, pattern },
    { d: mirror(SLEEVES[kind]), fill, pattern },
  ];
}

function cuffBands(kind: keyof typeof SLEEVES, rightIndex: number, color: Band['color'] = 'trim', width = 12): Band[] {
  return [
    { d: SLEEVE_CUFFS[kind], color, width, clip: rightIndex },
    { d: mirror(SLEEVE_CUFFS[kind]), color, width, clip: rightIndex + 1 },
  ];
}

function radiatingFolds(topY: number, topHalf: number, hemY: number, hemHalf: number, clip: number, count = 6): { d: string; clip: number }[] {
  const folds: { d: string; clip: number }[] = [];
  for (let i = 1; i < count; i += 1) {
    const t = i / count;
    const x1 = 300 - topHalf + 2 * topHalf * t;
    const x2 = 300 - hemHalf + 2 * hemHalf * t;
    folds.push({ d: `M ${x1.toFixed(0)} ${topY + 8} Q ${((x1 + x2) / 2 + (t - 0.5) * 30).toFixed(0)} ${(topY + hemY) / 2} ${x2.toFixed(0)} ${hemY - 10}`, clip });
  }
  return folds;
}

function buildShape(type: DressType): Shape {
  switch (type) {
    case 'anarkali': {
      const skirt = 'M 226 332 L 374 332 C 424 470 512 760 550 950 Q 300 992 50 950 C 88 760 176 470 226 332 Z';
      return {
        pieces: [...sleevePair('threeQuarter', 'base'), { d: torso('round', 338, 76), fill: 'base', pattern: true }, { d: skirt, fill: 'base', pattern: true }],
        bands: [
          { d: 'M 50 934 Q 300 976 550 934', color: 'trim', width: 28, clip: 3 },
          { d: 'M 60 900 Q 300 940 540 900', color: 'trim', width: 5, clip: 3 },
          { d: 'M 220 336 L 380 336', color: 'trim', width: 12 },
          { d: NECKS.round.path, color: 'trim', width: 9, clip: 2 },
          ...cuffBands('threeQuarter', 0),
        ],
        folds: radiatingFolds(332, 74, 952, 250, 3, 8),
      };
    }
    case 'lehenga': {
      const skirt = 'M 212 386 L 388 386 C 432 520 522 760 562 960 Q 300 1000 38 960 C 78 760 168 520 212 386 Z';
      const dupatta = 'M 172 134 L 232 122 L 436 566 L 380 596 Z';
      return {
        pieces: [
          { d: skirt, fill: 'base', pattern: true },
          ...sleevePair('short', 'accent', false),
          { d: torso('round', 292, 86), fill: 'accent' },
          { d: dupatta, fill: 'accent', pattern: true, opacity: 0.55 },
        ],
        bands: [
          { d: 'M 40 942 Q 300 984 560 942', color: 'trim', width: 38, clip: 0 },
          { d: 'M 52 900 Q 300 942 548 900', color: 'trim', width: 6, clip: 0 },
          { d: 'M 206 392 L 394 392', color: 'trim', width: 14, clip: 0 },
          { d: 'M 232 122 L 436 566', color: 'trim', width: 9, clip: 4 },
          { d: 'M 172 134 L 380 596', color: 'trim', width: 9, clip: 4 },
          ...cuffBands('short', 1),
        ],
        folds: radiatingFolds(386, 88, 962, 262, 0, 9),
      };
    }
    case 'saree': {
      // The body piece starts under the blouse so the midriff is covered by the drape.
      const skirt = 'M 214 286 L 386 286 Q 396 336 392 384 L 420 970 Q 300 986 180 970 L 208 384 Q 204 336 214 286 Z';
      const pallu = 'M 372 392 L 426 418 L 216 134 L 150 120 L 92 640 L 144 654 L 186 232 Z';
      const pleats: { d: string; clip: number }[] = [];
      for (let x = 262; x <= 338; x += 13) pleats.push({ d: `M ${x} 520 L ${x + (x - 300) * 0.25} 966`, clip: 0 });
      return {
        pieces: [
          { d: skirt, fill: 'base', pattern: true },
          ...sleevePair('short', 'accent', false),
          { d: torso('round', 290, 84), fill: 'accent' },
          { d: pallu, fill: 'base', pattern: true, opacity: 0.97 },
        ],
        bands: [
          { d: 'M 182 958 Q 300 974 418 958', color: 'trim', width: 28, clip: 0 },
          { d: 'M 204 386 L 396 386', color: 'trim', width: 6, clip: 0 },
          { d: 'M 150 120 L 92 640', color: 'trim', width: 22, clip: 4 },
          { d: 'M 426 418 L 216 134', color: 'trim', width: 14, clip: 4 },
          { d: 'M 92 640 L 144 654', color: 'trim', width: 34, clip: 4 },
          ...cuffBands('short', 1),
        ],
        folds: [...pleats, { d: 'M 300 400 L 300 520', clip: 0 }],
      };
    }
    case 'kurta-set': {
      const leg = 'M 222 680 L 296 680 L 288 974 L 236 974 Z';
      return {
        pieces: [
          { d: leg, fill: 'accent' },
          { d: mirror(leg), fill: 'accent' },
          ...sleevePair('threeQuarter', 'base'),
          { d: torso('round', 716, 118, { y: 360, half: 82 }), fill: 'base', pattern: true },
        ],
        bands: [
          { d: 'M 182 706 Q 300 722 418 706', color: 'trim', width: 14, clip: 4 },
          { d: NECKS.round.path, color: 'trim', width: 8, clip: 4 },
          { d: 'M 300 168 L 300 252', color: 'trim', width: 6, clip: 4 },
          { d: 'M 236 966 L 288 966', color: 'trim', width: 12, clip: 0 },
          { d: mirror('M 236 966 L 288 966'), color: 'trim', width: 12, clip: 1 },
          ...cuffBands('threeQuarter', 2),
        ],
        folds: [
          { d: 'M 250 420 Q 240 560 226 700', clip: 4 },
          { d: 'M 350 420 Q 360 560 374 700', clip: 4 },
        ],
      };
    }
    case 'sharara': {
      const leg = 'M 214 556 L 298 556 L 300 972 Q 206 986 112 966 C 152 860 200 700 214 556 Z';
      return {
        pieces: [
          { d: leg, fill: 'base', pattern: true },
          { d: mirror(leg), fill: 'base', pattern: true },
          ...sleevePair('threeQuarter', 'base'),
          { d: torso('round', 592, 104, { y: 360, half: 82 }), fill: 'base', pattern: true },
        ],
        bands: [
          { d: 'M 112 952 Q 206 974 298 958', color: 'trim', width: 22, clip: 0 },
          { d: mirror('M 112 952 Q 206 974 298 958'), color: 'trim', width: 22, clip: 1 },
          { d: 'M 196 580 Q 300 598 404 580', color: 'trim', width: 12, clip: 4 },
          { d: NECKS.round.path, color: 'trim', width: 8, clip: 4 },
          ...cuffBands('threeQuarter', 2),
        ],
        folds: [
          { d: 'M 256 600 Q 220 780 170 950', clip: 0 },
          { d: 'M 280 610 Q 268 800 246 960', clip: 0 },
          { d: mirror('M 256 600 Q 220 780 170 950'), clip: 1 },
          { d: mirror('M 280 610 Q 268 800 246 960'), clip: 1 },
        ],
      };
    }
    case 'gown': {
      const bodice = 'M 216 204 Q 258 172 300 212 Q 342 172 384 204 L 390 238 Q 388 300 380 362 L 220 362 Q 212 300 210 238 Z';
      const skirt = 'M 220 360 L 380 360 C 424 520 494 780 524 962 Q 300 996 76 962 C 106 780 176 520 220 360 Z';
      return {
        pieces: [{ d: skirt, fill: 'base', pattern: true }, { d: bodice, fill: 'base', pattern: true }],
        bands: [
          { d: 'M 232 196 L 236 138', color: 'dark', width: 7 },
          { d: mirror('M 232 196 L 236 138'), color: 'dark', width: 7 },
          { d: 'M 218 362 L 382 362', color: 'accent', width: 14 },
        ],
        folds: radiatingFolds(360, 80, 964, 222, 0, 8),
      };
    }
    case 'maxi': {
      const skirt = 'M 214 296 L 386 296 C 410 480 452 760 470 962 Q 300 984 130 962 C 148 760 190 480 214 296 Z';
      return {
        pieces: [...sleevePair('cap', 'base'), { d: skirt, fill: 'base', pattern: true }, { d: torso('v', 300, 86), fill: 'base', pattern: true }],
        bands: [{ d: 'M 212 300 L 388 300', color: 'accent', width: 10 }],
        folds: radiatingFolds(296, 86, 962, 170, 2, 7),
      };
    }
    case 'midi': {
      const skirt = 'M 222 360 L 378 360 C 402 460 440 620 454 726 Q 300 748 146 726 C 160 620 198 460 222 360 Z';
      return {
        pieces: [...sleevePair('short', 'base'), { d: skirt, fill: 'base', pattern: true }, { d: torso('v', 362, 78), fill: 'base', pattern: true }],
        bands: [{ d: 'M 220 364 L 380 364', color: 'accent', width: 16 }],
        folds: radiatingFolds(360, 78, 728, 154, 2, 6),
      };
    }
    case 'mini': {
      const body =
        'M 234 196 Q 266 214 300 240 Q 334 214 366 196 L 392 238 Q 388 300 380 360 Q 398 460 404 568 Q 300 584 196 568 Q 202 460 220 360 Q 212 300 208 238 Z';
      return {
        pieces: [{ d: body, fill: 'base', pattern: true }],
        bands: [
          { d: 'M 236 198 L 238 138', color: 'dark', width: 6 },
          { d: mirror('M 236 198 L 238 138'), color: 'dark', width: 6 },
        ],
        folds: [
          { d: 'M 270 380 Q 262 470 250 560', clip: 0 },
          { d: 'M 330 380 Q 338 470 350 560', clip: 0 },
        ],
      };
    }
    case 'jumpsuit': {
      const top = 'M 244 148 Q 300 204 356 148 L 386 156 Q 390 198 404 236 Q 388 300 382 362 L 218 362 Q 212 300 196 236 Q 210 198 214 156 Z';
      const trousers = 'M 214 368 L 386 368 C 402 560 420 800 434 976 L 304 976 L 300 556 L 296 976 L 166 976 C 180 800 198 560 214 368 Z';
      return {
        pieces: [{ d: trousers, fill: 'base', pattern: true }, { d: top, fill: 'base', pattern: true }],
        bands: [{ d: 'M 214 368 L 386 368', color: 'accent', width: 22 }],
        folds: [
          { d: 'M 236 420 Q 224 700 206 960', clip: 0 },
          { d: mirror('M 236 420 Q 224 700 206 960'), clip: 0 },
          { d: 'M 280 600 L 276 960', clip: 0 },
          { d: mirror('M 280 600 L 276 960'), clip: 0 },
        ],
      };
    }
    case 'blazer': {
      const body =
        'M 168 136 L 262 120 L 300 332 L 338 120 L 432 136 Q 424 196 414 238 Q 406 330 406 420 L 402 528 Q 300 542 198 528 L 194 420 Q 194 330 186 238 Q 176 196 168 136 Z';
      const lapel = 'M 338 120 L 300 332 L 318 256 L 366 196 L 350 150 Z';
      return {
        pieces: [...sleevePair('long', 'base'), { d: body, fill: 'base', pattern: true }, { d: lapel, fill: 'lapel' }, { d: mirror(lapel), fill: 'lapel' }],
        bands: [
          { d: 'M 214 444 L 274 440', color: 'dark', width: 5, clip: 2 },
          { d: mirror('M 214 444 L 274 440'), color: 'dark', width: 5, clip: 2 },
          ...cuffBands('long', 0, 'dark', 4),
        ],
        folds: [
          { d: 'M 228 260 Q 222 380 218 520', clip: 2 },
          { d: mirror('M 228 260 Q 222 380 218 520'), clip: 2 },
        ],
        dots: [
          { x: 300, y: 372, r: 7, color: 'accent' },
          { x: 300, y: 432, r: 7, color: 'accent' },
        ],
      };
    }
    case 'co-ord': {
      const trousers = 'M 216 392 L 384 392 L 398 976 L 306 976 L 300 560 L 294 976 L 202 976 Z';
      return {
        pieces: [{ d: trousers, fill: 'base', pattern: true }, ...sleevePair('short', 'base'), { d: torso('round', 398, 104), fill: 'base', pattern: true }],
        bands: [
          { d: 'M 216 404 L 384 404', color: 'dark', width: 6, clip: 0 },
          { d: NECKS.round.path, color: 'dark', width: 5, clip: 3 },
        ],
        folds: [
          { d: 'M 250 430 L 240 970', clip: 0 },
          { d: mirror('M 250 430 L 240 970'), clip: 0 },
        ],
      };
    }
    case 'shirt-dress': {
      const collar = 'M 338 120 L 368 118 L 356 170 L 312 180 Z';
      return {
        pieces: [
          ...sleevePair('short', 'base'),
          { d: torso('v', 748, 128, { y: 362, half: 82 }), fill: 'base', pattern: true },
          { d: collar, fill: 'lapel' },
          { d: mirror(collar), fill: 'lapel' },
        ],
        bands: [
          { d: 'M 300 206 L 300 742', color: 'dark', width: 8, clip: 2 },
          { d: 'M 218 366 L 382 366', color: 'accent', width: 16 },
          ...cuffBands('short', 0, 'dark', 8),
        ],
        folds: [
          { d: 'M 250 420 Q 236 600 210 740', clip: 2 },
          { d: mirror('M 250 420 Q 236 600 210 740'), clip: 2 },
        ],
        dots: [240, 300, 430, 500, 570, 640, 710].map((y) => ({ x: 300, y, r: 4.5, color: 'trim' as const })),
      };
    }
    case 'top':
    default: {
      return {
        pieces: [...sleevePair('short', 'base'), { d: torso('round', 442, 100, { y: 360, half: 82 }), fill: 'base', pattern: true }],
        bands: [{ d: NECKS.round.path, color: 'dark', width: 5, clip: 2 }],
        folds: [
          { d: 'M 250 280 Q 244 360 236 436', clip: 2 },
          { d: mirror('M 250 280 Q 244 360 236 436'), clip: 2 },
        ],
      };
    }
  }
}

/** Where the garment ends, as a fraction of the layer height (used for UI hints). */
export function hemFraction(type: DressType): number {
  const hem: Record<DressType, number> = {
    anarkali: 0.97,
    lehenga: 0.98,
    saree: 0.98,
    'kurta-set': 0.97,
    sharara: 0.98,
    gown: 0.98,
    maxi: 0.97,
    midi: 0.74,
    mini: 0.58,
    jumpsuit: 0.98,
    blazer: 0.54,
    'co-ord': 0.98,
    'shirt-dress': 0.75,
    top: 0.45,
  };
  return hem[type];
}

/* ------------------------------------------------------------------ */
/* Patterns                                                            */
/* ------------------------------------------------------------------ */

function patternDef(p: GarmentPalette): string {
  const acc = p.accent;
  const trim = p.trim;
  switch (p.pattern) {
    case 'floral':
      return `<pattern id="pat" width="56" height="56" patternUnits="userSpaceOnUse">
        <g fill="${acc}" opacity="0.85"><circle cx="12" cy="14" r="4.2"/><circle cx="20" cy="14" r="4.2"/><circle cx="16" cy="8" r="4.2"/><circle cx="16" cy="20" r="4.2"/></g>
        <circle cx="16" cy="14" r="2.6" fill="${trim}"/>
        <g fill="${acc}" opacity="0.7"><circle cx="40" cy="42" r="3"/><circle cx="46" cy="42" r="3"/><circle cx="43" cy="37" r="3"/><circle cx="43" cy="47" r="3"/></g>
        <ellipse cx="30" cy="28" rx="5" ry="2" fill="${shade(acc, -0.35)}" opacity="0.5" transform="rotate(-35 30 28)"/>
      </pattern>`;
    case 'buti':
      return `<pattern id="pat" width="34" height="34" patternUnits="userSpaceOnUse">
        <path d="M 9 4 Q 15 10 9 17 Q 3 11 9 4 Z" fill="${trim}" opacity="0.9"/>
        <path d="M 26 21 Q 32 27 26 34 Q 20 28 26 21 Z" fill="${trim}" opacity="0.9"/>
      </pattern>`;
    case 'zari':
      return `<pattern id="pat" width="22" height="22" patternUnits="userSpaceOnUse">
        <path d="M 11 3 L 15 11 L 11 19 L 7 11 Z" fill="${trim}" opacity="0.75"/>
        <circle cx="0" cy="0" r="2" fill="${trim}" opacity="0.8"/><circle cx="22" cy="22" r="2" fill="${trim}" opacity="0.8"/>
      </pattern>`;
    case 'check':
      return `<pattern id="pat" width="48" height="48" patternUnits="userSpaceOnUse">
        <rect width="48" height="13" fill="${acc}" opacity="0.45"/><rect width="13" height="48" fill="${acc}" opacity="0.45"/>
        <rect y="30" width="48" height="3" fill="${trim}" opacity="0.6"/><rect x="30" width="3" height="48" fill="${trim}" opacity="0.6"/>
      </pattern>`;
    case 'stripe':
      return `<pattern id="pat" width="22" height="22" patternUnits="userSpaceOnUse"><rect width="7" height="22" fill="${acc}" opacity="0.6"/></pattern>`;
    case 'dots':
      return `<pattern id="pat" width="30" height="30" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="4.2" fill="${acc}"/><circle cx="23" cy="23" r="4.2" fill="${acc}"/></pattern>`;
    case 'print':
      return `<pattern id="pat" width="72" height="72" patternUnits="userSpaceOnUse">
        <ellipse cx="18" cy="20" rx="13" ry="5" fill="${acc}" opacity="0.75" transform="rotate(-30 18 20)"/>
        <ellipse cx="52" cy="54" rx="13" ry="5" fill="${acc}" opacity="0.75" transform="rotate(40 52 54)"/>
        <circle cx="52" cy="18" r="4" fill="${trim}" opacity="0.8"/><circle cx="16" cy="54" r="3" fill="${trim}" opacity="0.8"/>
      </pattern>`;
    case 'camo':
      return `<pattern id="pat" width="140" height="140" patternUnits="userSpaceOnUse">
        <path d="M 10 20 Q 40 0 70 24 Q 60 56 24 50 Q 0 44 10 20 Z" fill="${mix(p.base, acc, 0.6)}" opacity="0.9"/>
        <path d="M 80 70 Q 120 60 132 96 Q 112 124 82 108 Q 64 92 80 70 Z" fill="${shade(p.base, -0.3)}" opacity="0.85"/>
        <path d="M 20 96 Q 44 84 60 110 Q 44 134 20 124 Z" fill="${acc}" opacity="0.7"/>
        <path d="M 96 10 Q 126 14 122 40 Q 100 50 90 30 Z" fill="${shade(acc, 0.25)}" opacity="0.7"/>
      </pattern>`;
    case 'plain':
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ */
/* SVG assembly                                                        */
/* ------------------------------------------------------------------ */

export function renderGarmentSvg(type: DressType, palette: GarmentPalette): string {
  const shape = buildShape(type);
  const colours: Record<Fill, string> = {
    base: palette.base,
    trim: palette.trim,
    accent: palette.accent,
    lapel: shade(palette.base, -0.14),
  };
  const bandColours: Record<Band['color'], string> = {
    trim: palette.trim,
    accent: palette.accent,
    dark: shade(palette.base, -0.35),
  };
  const hasPattern = palette.pattern !== 'plain';

  const defs: string[] = [
    `<linearGradient id="sx" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#000" stop-opacity="0.32"/><stop offset="0.1" stop-color="#000" stop-opacity="0.1"/>
      <stop offset="0.24" stop-color="#fff" stop-opacity="0.1"/><stop offset="0.38" stop-color="#000" stop-opacity="0"/>
      <stop offset="0.5" stop-color="#000" stop-opacity="0.06"/><stop offset="0.62" stop-color="#000" stop-opacity="0"/>
      <stop offset="0.78" stop-color="#fff" stop-opacity="0.08"/><stop offset="0.9" stop-color="#000" stop-opacity="0.1"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.32"/>
    </linearGradient>`,
    `<linearGradient id="sy" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.1"/><stop offset="0.35" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.18"/>
    </linearGradient>`,
    patternDef(palette),
    ...shape.pieces.map((p, i) => `<clipPath id="c${i}"><path d="${p.d}"/></clipPath>`),
  ];

  const body: string[] = [];
  shape.pieces.forEach((piece, i) => {
    const colour = colours[piece.fill];
    const parts = [
      `<path d="${piece.d}" fill="${colour}"/>`,
      piece.pattern && hasPattern ? `<path d="${piece.d}" fill="url(#pat)"/>` : '',
      `<path d="${piece.d}" fill="url(#sx)"/>`,
      `<path d="${piece.d}" fill="url(#sy)"/>`,
      ...shape.folds
        .filter((f) => f.clip === i)
        .map((f) => `<path d="${f.d}" fill="none" stroke="${shade(colour, -0.45)}" stroke-opacity="0.22" stroke-width="3" stroke-linecap="round" clip-path="url(#c${i})"/>`),
      ...shape.bands
        .filter((b) => b.clip === i)
        .map((b) => `<path d="${b.d}" fill="none" stroke="${bandColours[b.color]}" stroke-width="${b.width}" stroke-linecap="butt" clip-path="url(#c${i})"/>`),
      `<path d="${piece.d}" fill="none" stroke="${shade(colour, -0.45)}" stroke-opacity="0.55" stroke-width="2.2" stroke-linejoin="round"/>`,
    ].join('');
    body.push(piece.opacity !== undefined ? `<g opacity="${piece.opacity}">${parts}</g>` : parts);
  });
  shape.bands
    .filter((b) => b.clip === undefined)
    .forEach((b) => body.push(`<path d="${b.d}" fill="none" stroke="${bandColours[b.color]}" stroke-width="${b.width}" stroke-linecap="round"/>`));
  (shape.dots ?? []).forEach((dot) => body.push(`<circle cx="${dot.x}" cy="${dot.y}" r="${dot.r}" fill="${bandColours[dot.color]}"/>`));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${LAYER_WIDTH}" height="${LAYER_HEIGHT}" viewBox="0 0 ${LAYER_WIDTH} ${LAYER_HEIGHT}"><defs>${defs.join('')}</defs>${body.join('')}</svg>`;
}

/** Transparent PNG layer (600 x 1000). */
export async function renderGarmentPng(type: DressType, palette: GarmentPalette): Promise<Buffer> {
  return sharp(Buffer.from(renderGarmentSvg(type, palette))).png({ compressionLevel: 9 }).toBuffer();
}

/** The same layer on a white background, used when an AI engine needs a garment photo. */
export async function renderGarmentOnWhite(type: DressType, palette: GarmentPalette): Promise<Buffer> {
  return sharp(Buffer.from(renderGarmentSvg(type, palette))).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
}
