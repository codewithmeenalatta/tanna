import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { DRESS_TYPES } from '../config/catalog';
import { classifyOccasions, classifyPattern, classifyStyle, classifyType } from '../services/catalog/classify';
import { LAYER_HEIGHT, LAYER_WIDTH, renderGarmentPng, renderGarmentSvg } from '../services/garmentArt';
import { setupSummary } from '../config/env';
import { gstBreakup, gstRate } from '../services/invoice';
import { csvCell } from '../controllers/admin.ops.controller';
import { cityOf, shipByDate } from '../controllers/cart.controller';
import { orderEmail, otpEmail } from '../services/mailer';
import { recommendSize } from '../services/sizeFinder';
import { computeFit, DEFAULT_ADJUSTMENTS, GARMENT_EASE, parseAdjustments, parsePose } from '../services/tryon/fit';
import { cropPersonForAi } from '../services/tryon/engine';
import { classifyFailure, toFailure } from '../services/tryon/failures';
import { generateWithSpaces, imageUrlFrom, spacesFor } from '../services/tryon/hfSpaces';
import { renderSmartFit } from '../services/tryon/smartFit';
import { retailRound, slugify } from '../utils/text';

// A Space that refuses at once, like ZeroGPU does when the account's runs are used up. Its iterator
// behaves like @gradio/client 1.x: nothing more after the error, and return() never settles.
const gradio = vi.hoisted(() => ({
  connect: vi.fn(async () => ({
    close: () => {},
    submit: () => {
      const events = [
        { type: 'status', stage: 'pending', position: 0 },
        { type: 'status', stage: 'error', message: "'You have exceeded your ZeroGPU runs limit. Subscribe to Hugging Face PRO to get 40 min of ZeroGPU quota a day'" },
      ];
      const iterator = {
        [Symbol.asyncIterator]: () => iterator,
        next: () => (events.length ? Promise.resolve({ value: events.shift(), done: false }) : new Promise(() => {})),
        return: () => new Promise(() => {}),
        cancel: async () => {},
      };
      return iterator;
    },
  })),
}));
vi.mock('@gradio/client', () => ({ Client: { connect: gradio.connect } }));

const ANCHORS = { shoulderY: 0.14, shoulderSpan: 220 / 600, hipY: 0.45 };

describe('GST invoices', () => {
  const item = (unitPrice: number, qty = 1) => ({ name: 'Dress', size: 'M', qty, unitPrice }) as never;
  const address = (state: string) => ({ state }) as never;

  it('taxes a piece at 5% up to Rs 2,500 before tax and at 18% above', () => {
    expect(gstRate(1890)).toBe(5);
    expect(gstRate(2625)).toBe(5); // 2,500 + 5%
    expect(gstRate(2626)).toBe(18);
  });

  it('splits GST into CGST and SGST in the seller state, IGST elsewhere, and adds up to the order total', () => {
    const order = { items: [item(4290), item(1890, 2)], shipping: 99, address: address(' maharashtra ') };
    const same = gstBreakup(order, 'Maharashtra');
    expect(same.intraState).toBe(true);
    expect(same.total).toBe((4290 + 3780 + 99) * 100);
    expect(same.taxable + same.tax).toBe(same.total);
    // Shipping takes the rate of the main item (18% here).
    expect(same.lines.at(-1)).toMatchObject({ description: 'Shipping', rate: 18, taxable: 8390, tax: 1510 });
    expect(same.rates).toEqual([
      { rate: 5, taxable: 360000, tax: 18000 },
      { rate: 18, taxable: 363559 + 8390, tax: 65441 + 1510 },
    ]);
    expect(gstBreakup({ ...order, address: address('Karnataka') }, 'Maharashtra').intraState).toBe(false);
  });
});

describe('order emails and setup line', () => {
  const order = {
    number: 'TA261222-12345',
    status: 'placed' as const,
    items: [{ name: 'Chandni Ivory Lehenga', size: 'M', qty: 2, unitPrice: 4290 }],
    shipping: 99,
    total: 8679,
    expectedBy: new Date('2026-12-27T06:00:00Z'),
    estimatedShipDate: new Date('2026-12-23T06:00:00Z'),
    courierName: '',
    trackingNumber: '',
    payment: { method: 'cod', status: 'pending', reference: '' },
    address: { fullName: 'Ananya Rao', phone: '9823012345', line1: '302 Lotus Residency', line2: 'Baner', city: 'Pune', state: 'Maharashtra', pincode: '411045' },
    timeline: [{ status: 'placed', at: new Date(), note: '', location: '' }],
  } as unknown as Parameters<typeof orderEmail>[0];

  it('confirms a placed order with its ID, items, total in rupees, payment and address', () => {
    const { subject, text } = orderEmail(order, 'Ananya Rao');
    expect(subject).toBe('Order TA261222-12345 placed successfully');
    expect(text).toMatch(/^Hi Ananya,/);
    for (const line of [
      'Order ID: TA261222-12345',
      'Payment: Cash on delivery. Please keep ₹8,679 ready when it arrives.',
      'Ships by: 23 Dec 2026',
      'Expected delivery: 27 Dec 2026',
      '- Chandni Ivory Lehenga, size M, qty 2: ₹8,580',
      'Shipping: ₹99',
      'Total: ₹8,679',
      'Ananya Rao, 9823012345\n302 Lotus Residency, Baner\nPune, Maharashtra 411045',
      '/account/orders/TA261222-12345',
    ]) {
      expect(text).toContain(line);
    }
    expect(text).not.toMatch(/\n\n\n/);
  });

  it('sends the same confirmation for a paid online order', () => {
    const { subject, text } = orderEmail({ ...order, status: 'confirmed', payment: { method: 'upi', status: 'paid', reference: 'pay_1' } }, 'A', 'placed');
    expect(subject).toBe('Order TA261222-12345 placed successfully');
    expect(text).toContain('Payment: Paid online (UPI)');
  });

  it('sends branded HTML next to the text, with shopper text escaped', () => {
    const code = otpEmail('482913', 'cod', 5);
    expect(code.text).toContain('482913. It works for 5 minutes.');
    expect(code.html).toMatch(/<div[^>]*letter-spacing:10px[^>]*>482913<\/div>/);
    expect(code.html).toContain('It works for 5 minutes.');

    const placed = orderEmail({ ...order, items: [{ ...order.items[0], name: 'Silk <script>alert(1)</script>' }] }, 'Ananya "A" Rao');
    expect(placed.html).not.toContain('<script>');
    expect(placed.html).toContain('Silk &lt;script&gt;');
    expect(placed.html).toContain('Thank you, Ananya.');
    for (const part of ['TA261222-12345', '₹8,580', '₹99', '₹8,679', 'Cash on delivery', 'Pune, Maharashtra 411045', '/account/orders/TA261222-12345" style', '>Track your order</a>']) {
      expect(placed.html).toContain(part);
    }
  });

  it('says when and where a status update happened, with the tracking number', () => {
    const shipped = {
      ...order,
      status: 'shipped' as const,
      courierName: 'Taana Express',
      trackingNumber: 'TN-IN-1A2B3C4D',
      timeline: [
        ...order.timeline,
        { status: 'shipped' as const, at: new Date('2026-12-22T10:40:00Z'), note: 'In transit to the destination hub.', location: 'Taana Fulfilment Centre, Mumbai' },
      ],
    };
    const { subject, text, html } = orderEmail(shipped, 'Ananya Rao');
    expect(subject).toBe('Order TA261222-12345 has shipped');
    for (const line of [
      'Status: Shipped',
      'Updated: 22 Dec 2026, 4:10 PM, Taana Fulfilment Centre, Mumbai',
      'Note: In transit to the destination hub.',
      'Tracking: Taana Express TN-IN-1A2B3C4D',
      'Expected delivery: 27 Dec 2026',
    ]) {
      expect(text).toContain(line);
      expect(html).toContain(line.split(': ')[1]);
    }
    expect(text).not.toContain('Ships by'); // already shipped
    expect(orderEmail({ ...shipped, status: 'delivered' }, 'A').text).not.toContain('Expected delivery');
  });

  it('finds the warehouse city in the seller address for the tracking steps', () => {
    expect(cityOf('Taana Fashions, 14 MI Road, Jaipur, Rajasthan 302001', 'Rajasthan')).toBe('Jaipur');
    expect(cityOf('14 MI Road, Jaipur - 302001, Rajasthan, India', 'Rajasthan')).toBe('Jaipur');
    expect(cityOf('Plot 5, Sitapura, Jaipur, Rajasthan, 302022', 'Rajasthan')).toBe('Jaipur');
    expect(cityOf('Unit 3, Bhiwandi 421302', 'Maharashtra')).toBe('Bhiwandi');
    expect(cityOf('', 'Maharashtra')).toBe('');
    expect(cityOf('No PIN code here, Jaipur', 'Rajasthan')).toBe('');
  });

  it('writes CSV cells that stay in their column and never run as formulas', () => {
    expect(csvCell('Pune')).toBe('Pune');
    expect(csvCell(8679)).toBe('8679');
    expect(csvCell(null)).toBe('');
    expect(csvCell('Flat 302, Lotus')).toBe('"Flat 302, Lotus"');
    expect(csvCell('The "Chandni" set')).toBe('"The ""Chandni"" set"');
    expect(csvCell('line one\nline two')).toBe('"line one\nline two"');
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+91 98230')).toBe("'+91 98230");
    expect(csvCell('@sum')).toBe("'@sum");
  });

  it('ships orders placed before 2 PM India time the next day, later ones the day after', () => {
    const days = (iso: string) => (shipByDate(new Date(iso)).getTime() - Date.parse(iso)) / 86_400_000;
    expect(days('2026-12-22T08:29:00Z')).toBe(1); // 1:59 PM in India
    expect(days('2026-12-22T08:30:00Z')).toBe(2); // 2:00 PM
    expect(days('2026-12-22T20:00:00Z')).toBe(1); // 1:30 AM the next day in India
  });

  it('keeps the cancel email short, with the reason and any refund', () => {
    const cancelled = { ...order, status: 'cancelled' as const, timeline: [...order.timeline, { status: 'cancelled' as const, at: new Date(), note: 'Cancelled by you.', location: '' }] };
    const cod = orderEmail(cancelled, 'A');
    expect(cod.subject).toBe('Order TA261222-12345 was cancelled');
    expect(cod.text).toContain('Your order TA261222-12345 was cancelled.\nCancelled by you.');
    expect(cod.text).not.toMatch(/Chandni|Expected|Tracking|goes back/);
    const paid = orderEmail({ ...cancelled, payment: { method: 'card', status: 'refunded', reference: 'pay_1' } }, 'A');
    expect(paid.text).toContain('The ₹8,679 you paid goes back to the same payment method');
  });

  it('describes the setup without printing any key', () => {
    const line = setupSummary('huggingface');
    expect(line).toMatch(/^\[setup\] Email codes: .+ \| Razorpay: .+ \| Try-on: huggingface/);
    expect(line).not.toMatch(/rzp_|hf_[A-Za-z0-9]{6}/);
  });
});

describe('garment layers', () => {
  it('draws every dress type as a transparent 600 x 1000 PNG', async () => {
    for (const type of DRESS_TYPES) {
      const png = await renderGarmentPng(type, { base: '#7a1e2e', trim: '#c9a14a', accent: '#1f5a47', pattern: 'buti' });
      const meta = await sharp(png).metadata();
      expect(meta.width).toBe(LAYER_WIDTH);
      expect(meta.height).toBe(LAYER_HEIGHT);
      expect(meta.hasAlpha).toBe(true);
    }
  });

  it('only adds a pattern when one is chosen', () => {
    expect(renderGarmentSvg('midi', { base: '#111111', trim: '#222222', accent: '#333333', pattern: 'plain' })).not.toContain('url(#pat)');
    expect(renderGarmentSvg('midi', { base: '#111111', trim: '#222222', accent: '#333333', pattern: 'dots' })).toContain('url(#pat)');
  });
});

describe('pose fitting', () => {
  it('matches the garment shoulder span to the detected shoulders', () => {
    const pose = { leftShoulder: { x: 0.4, y: 0.3 }, rightShoulder: { x: 0.6, y: 0.3 }, leftHip: null, rightHip: null };
    const fit = computeFit(pose, 1000, 1000, 600, 1000, ANCHORS, DEFAULT_ADJUSTMENTS);
    expect(fit.anchorX).toBeCloseTo(500);
    expect(fit.anchorY).toBeCloseTo(300);
    // 200 px between shoulders / 220 px in the layer, plus the garment ease
    expect(fit.scaleX).toBeCloseTo((200 * GARMENT_EASE) / 220, 3);
    expect(fit.angle).toBeCloseTo(0);
  });

  it('follows a tilted body and stretches to the hips within limits', () => {
    const pose = { leftShoulder: { x: 0.4, y: 0.3 }, rightShoulder: { x: 0.6, y: 0.34 }, leftHip: { x: 0.42, y: 0.9 }, rightHip: { x: 0.58, y: 0.9 } };
    const fit = computeFit(pose, 1000, 1000, 600, 1000, ANCHORS, DEFAULT_ADJUSTMENTS);
    expect(fit.angle).toBeGreaterThan(0);
    expect(fit.scaleY / fit.scaleX).toBeLessThanOrEqual(1.3 + 1e-9);
  });

  it('rejects malformed landmark JSON and clamps adjustments', () => {
    expect(parsePose('not json')).toBeNull();
    expect(parsePose(JSON.stringify({ leftShoulder: { x: 0.4 } }))).toBeNull();
    expect(parsePose(JSON.stringify({ leftShoulder: { x: 0.4, y: 0.3 }, rightShoulder: { x: 0.6, y: 0.3 } }))?.leftHip).toBeNull();
    expect(parseAdjustments(JSON.stringify({ scale: 9, rotation: -90 }))).toMatchObject({ scale: 1.8, rotation: -30 });
  });

  it('Smart Pose-Fit returns an image the size of the photo', async () => {
    const person = await sharp({ create: { width: 640, height: 900, channels: 3, background: '#b9a48f' } }).jpeg().toBuffer();
    const layer = await renderGarmentPng('anarkali', { base: '#1f5a47', trim: '#c9a14a', accent: '#1f5a47', pattern: 'plain' });
    const out = await renderSmartFit({ person, width: 640, height: 900, layer, anchors: ANCHORS, pose: null, adjust: DEFAULT_ADJUSTMENTS });
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(640);
    expect(meta.height).toBe(900);
    // The garment changed the pixels around the torso.
    const { data } = await sharp(out).extract({ left: 300, top: 400, width: 20, height: 20 }).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeLessThan(150);
  });
});

describe('size finder', () => {
  it('uses measured values when they are given', () => {
    const r = recommendSize({ heightCm: 163, weightKg: 56, fitPreference: 'regular', bustCm: 86, waistCm: 71, hipCm: 94 });
    expect(r.size).toBe('S');
    expect(r.confidence).toBe('high');
  });

  it('estimates from height and weight alone and sizes up for a relaxed fit', () => {
    const regular = recommendSize({ heightCm: 165, weightKg: 70, fitPreference: 'regular' });
    const relaxed = recommendSize({ heightCm: 165, weightKg: 70, fitPreference: 'relaxed' });
    expect(regular.notes).toContain('sizeFinder.note.estimated');
    expect(['S', 'M', 'L', 'XL', 'XXL']).toContain(regular.size);
    expect(['S', 'M', 'L', 'XL', 'XXL'].indexOf(relaxed.size)).toBeGreaterThanOrEqual(['S', 'M', 'L', 'XL', 'XXL'].indexOf(regular.size));
  });
});

describe('catalog sync classification', () => {
  it('maps product titles to dress types, styles and occasions', () => {
    expect(classifyType('Banarasi silk saree with zari')).toBe('saree');
    expect(classifyType('Floral maxi dress')).toBe('maxi');
    expect(classifyType('Women Corset Leather Jacket')).toBe('blazer');
    expect(classifyStyle('kurta-set', '')).toBe('ethnic');
    expect(classifyOccasions('midi', 'sequin party dress')).toContain('party');
    expect(classifyPattern('polka dot tea dress')).toBe('dots');
  });

  it('formats slugs and retail prices', () => {
    expect(slugify('Ivory Chikankari Kurta Set!')).toBe('ivory-chikankari-kurta-set');
    expect(String(retailRound(1234.5))).toMatch(/(49|99)$/);
  });
});

describe('AI try-on failures and Spaces', () => {
  it('reads ZeroGPU quota errors and when to retry', () => {
    expect(classifyFailure('You have exceeded your GPU quota (60s requested vs. 42s left). Try again in 0:05:12')).toEqual({ code: 'quota', retryAfterSec: 312 });
    expect(classifyFailure('ZeroGPU quota exceeded').code).toBe('quota');
    expect(classifyFailure('You have exceeded your ZeroGPU runs limit.').code).toBe('quota');
  });

  it('tells busy, unavailable, timeout and model errors apart', () => {
    expect(classifyFailure('The queue is full, please try again later').code).toBe('busy');
    expect(classifyFailure('Error: Could not resolve app config.').code).toBe('unavailable');
    expect(classifyFailure('Space metadata could not be loaded.').code).toBe('unavailable');
    expect(classifyFailure('yisol/IDM-VTON did not finish within 150 s (timed out).').code).toBe('timeout');
    expect(classifyFailure('CUDA error: an illegal memory access was encountered').code).toBe('failed');
    expect(toFailure({ type: 'status', stage: 'error', message: 'No GPU was available after 60s' }).code).toBe('busy');
  });

  it('sends tops to IDM-VTON and full-length outfits to Spaces with a dress mode', () => {
    expect(spacesFor('blazer')[0]).toBe('yisol/IDM-VTON');
    expect(spacesFor('saree')).not.toContain('yisol/IDM-VTON');
    expect(spacesFor('gown')[0]).toBe('jallenjia/Change-Clothes-AI');
  });

  it('stops at once when ZeroGPU refuses, instead of waiting out the time limit', async () => {
    const started = Date.now();
    const input = { personJpeg: Buffer.alloc(8), garmentJpeg: Buffer.alloc(8), garmentDescription: 'maxi dress', type: 'maxi' as const };
    await expect(generateWithSpaces(input)).rejects.toMatchObject({ code: 'quota', model: 'jallenjia/Change-Clothes-AI' });
    expect(gradio.connect).toHaveBeenCalledTimes(1); // the limit is per account, so no other Space is tried
    expect(Date.now() - started).toBeLessThan(5_000);
  }, 10_000);

  it('keeps the head of a tall phone photo when framing it for the AI', async () => {
    // 9:16 photo with a red band where the head would be.
    const photo = await sharp({ create: { width: 900, height: 1600, channels: 3, background: '#ffffff' } })
      .composite([{ input: await sharp({ create: { width: 900, height: 120, channels: 3, background: '#ff0000' } }).png().toBuffer(), top: 0, left: 0 }])
      .jpeg()
      .toBuffer();
    const crop = await cropPersonForAi(photo, null);
    expect([crop.width, crop.height]).toEqual([768, 1024]);
    const { data } = await sharp(crop.data).extract({ left: 384, top: 20, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(200);
    expect(data[1]).toBeLessThan(60);
  });

  it('finds the image in every Space output shape', () => {
    const file = { url: 'https://x.hf.space/file=a.png', path: 'a.png' };
    expect(imageUrlFrom([file, { url: 'https://x.hf.space/file=mask.png' }])).toBe(file.url);
    expect(imageUrlFrom([[{ image: file, caption: null }]])).toBe(file.url);
    expect(imageUrlFrom([null])).toBeNull();
  });
});
