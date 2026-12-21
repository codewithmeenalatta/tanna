import { ETHNIC_TYPES, type DressType, type Fit, type GarmentPattern, type Occasion, type Style } from '../../config/catalog';

const TYPE_RULES: [RegExp, DressType][] = [
  [/\b(saree|sari)\b/i, 'saree'],
  [/\blehenga|lehnga|ghagra\b/i, 'lehenga'],
  [/\banarkali\b/i, 'anarkali'],
  [/\b(sharara|gharara|palazzo)\b/i, 'sharara'],
  [/\b(kurta|kurti|salwar|kameez|churidar)\b/i, 'kurta-set'],
  [/\b(gown|ball dress|evening dress)\b/i, 'gown'],
  [/\b(jumpsuit|romper|playsuit|dungaree)\b/i, 'jumpsuit'],
  [/\b(blazer|suit jacket|jacket|coat)\b/i, 'blazer'],
  [/\b(co-?ord|two[- ]piece|matching set)\b/i, 'co-ord'],
  [/\bshirt ?dress\b/i, 'shirt-dress'],
  [/\bmaxi\b/i, 'maxi'],
  [/\bmini|bodycon|slip dress\b/i, 'mini'],
  [/\bmidi|dress|frock\b/i, 'midi'],
  [/\b(top|blouse|shirt|tee|t-shirt|tunic|crop)\b/i, 'top'],
];

export function classifyType(text: string, fallback: DressType = 'midi'): DressType {
  for (const [rule, type] of TYPE_RULES) if (rule.test(text)) return type;
  return fallback;
}

export function classifyStyle(type: DressType, text: string): Style {
  if (ETHNIC_TYPES.includes(type)) return 'ethnic';
  return /\b(ethnic|indian|traditional|festive|desi|indo)\b/i.test(text) ? 'ethnic' : 'western';
}

export function classifyOccasions(type: DressType, text: string): Occasion[] {
  const out = new Set<Occasion>();
  if (/\b(party|evening|cocktail|sequin|night|glam|satin)\b/i.test(text)) out.add('party');
  if (/\b(office|work|formal|business|tailored|blazer)\b/i.test(text) || type === 'blazer') out.add('office');
  if (/\b(wedding|bridal|bride|reception|sangeet)\b/i.test(text)) out.add('wedding');
  if (/\b(festive|festival|diwali|eid|puja|navratri)\b/i.test(text) || ETHNIC_TYPES.includes(type)) out.add('festive');
  if (out.size === 0 || /\b(casual|everyday|summer|cotton|denim|linen)\b/i.test(text)) out.add('casual');
  return [...out];
}

export function classifyPattern(text: string): GarmentPattern {
  if (/\b(floral|flower|blossom)\b/i.test(text)) return 'floral';
  if (/\b(check|plaid|gingham|tartan)\b/i.test(text)) return 'check';
  if (/\b(stripe|striped|pinstripe)\b/i.test(text)) return 'stripe';
  if (/\b(polka|dot|dotted|spot)\b/i.test(text)) return 'dots';
  if (/\b(camo|camouflage)\b/i.test(text)) return 'camo';
  if (/\b(print|printed|paisley|ajrakh|block)\b/i.test(text)) return 'print';
  if (/\b(zari|brocade|banarasi|embroider)\b/i.test(text)) return 'zari';
  return 'plain';
}

export function classifyFit(text: string): Fit {
  if (/\b(bodycon|slim|fitted|skinny)\b/i.test(text)) return 'slim';
  if (/\b(oversized|relaxed|loose|flowy|kaftan)\b/i.test(text)) return 'relaxed';
  return 'regular';
}
