import { createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { shippingFor } from '../controllers/cart.controller';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import { Dress } from '../models/Dress';
import { CreditTxn } from '../models/misc';
import { Order } from '../models/Order';
import { User } from '../models/User';
import { renderGarmentPng } from '../services/garmentArt';
import { sendOrderEmail, sendOtpEmail } from '../services/mailer';
import { sendOrderConfirmation } from '../services/orderConfirmation';
import { checkRazorpayKeys } from '../services/payments';
import { ensureUploadDirs, savePng } from '../services/storage';
import { TryOnFailure } from '../services/tryon/failures';
import { HuggingFaceProvider } from '../services/tryon/providers';

// Emailed codes and order emails are caught here instead of being sent.
const mail = vi.hoisted(() => ({ codes: new Map<string, string>(), orders: [] as string[] }));
vi.mock('../services/mailer', () => ({
  sendOtpEmail: vi.fn(async (to: string, code: string) => {
    mail.codes.set(to, code);
  }),
  // Resolves to whether the email went out, like the real one.
  sendOrderEmail: vi.fn(async (order: { number: string; status: string }, event = order.status) => {
    mail.orders.push(`${order.number} ${event}`);
    return true;
  }),
}));

// Hugging Face Spaces reached for real (the photo extender), scripted per test: each submit() plays the next event list.
const space = vi.hoisted(() => ({ events: [] as unknown[][], payloads: [] as Record<string, unknown>[] }));
vi.mock('@gradio/client', () => ({
  Client: {
    connect: async () => ({
      close: () => {},
      submit: (_endpoint: string, payload: Record<string, unknown>) => {
        space.payloads.push(payload);
        const events = [...(space.events.shift() ?? [])];
        const iterator = {
          [Symbol.asyncIterator]: () => iterator,
          next: async () => (events.length ? { value: events.shift(), done: false } : { value: undefined, done: true }),
          cancel: async () => {},
        };
        return iterator;
      },
    }),
  },
}));

let mongo: MongoMemoryServer;
let app: Express;
const ADMIN = { email: 'admin@example.test', password: 'Admin-pass-2026' };

async function photoJpeg(width = 600, height = 900): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#c4ab93' } }).jpeg().toBuffer();
}

type Agent = Awaited<ReturnType<typeof signIn>>;

/** Polls a look until its background render finishes. */
async function waitForLook(agent: Agent, id: string) {
  for (let i = 0; i < 60; i += 1) {
    const res = await agent.get(`/api/tryon/looks/${id}`);
    expect(res.status).toBe(200);
    if (res.body.data.look.status !== 'processing') return res.body.data;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The look never finished.');
}

/** Asks for a cash on delivery code (skipping the one-minute resend wait) and returns it as emailed. */
async function codCode(agent: Agent, email: string): Promise<string> {
  await User.updateOne({ email }, { $unset: { otp: 1 } });
  expect((await agent.post('/api/orders/cod-code')).status).toBe(200);
  return mail.codes.get(email)!;
}

function signIn(email: string, password: string) {
  const agent = request.agent(app);
  return agent
    .post('/api/auth/login')
    .send({ email, password })
    .then((res) => {
      expect(res.status).toBe(200);
      return agent;
    });
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '8.3.16' } });
  await connectDatabase(mongo.getUri(), 'taana-test');
  await fs.rm(env.paths.uploadDir, { recursive: true, force: true });
  await ensureUploadDirs();
  app = createApp();

  const palette = { base: '#a3121f', trim: '#d4ab55', accent: '#a3121f', pattern: 'zari' as const };
  const sareeLayer = await savePng(await renderGarmentPng('saree', palette), 'layers', 'test-saree');
  const base = {
    images: [{ url: 'https://images.pexels.com/photos/1/pexels-photo-1.jpeg', alt: 'photo', credit: 'Pexels' }],
    color: { name: 'Red', hex: '#a3121f' },
    fabric: 'Silk',
    fit: 'regular',
    rating: { average: 4.5, count: 10 },
    status: 'published',
  };
  await Dress.create([
    {
      ...base,
      slug: 'test-saree',
      name: 'Test Silk Saree',
      style: 'ethnic',
      type: 'saree',
      occasions: ['wedding', 'festive'],
      price: 9900,
      mrp: 12900,
      sizes: [
        { size: 'S', stock: 2 },
        { size: 'M', stock: 1 },
      ],
      // A local file stands in for the product photo the AI drapes (tests never reach the network).
      tryOn: { layerUrl: sareeLayer.url, aiGarmentUrl: sareeLayer.url, palette, anchors: { shoulderY: 0.14, shoulderSpan: 0.3667, hipY: 0.45 } },
    },
    {
      ...base,
      slug: 'test-midi',
      name: 'Test Wrap Midi',
      style: 'western',
      type: 'midi',
      occasions: ['party'],
      price: 1890,
      mrp: 2490,
      color: { name: 'Black', hex: '#111111' },
      sizes: [{ size: 'M', stock: 5 }],
    },
    { ...base, slug: 'test-draft', name: 'Hidden Draft', style: 'western', type: 'mini', occasions: ['party'], price: 999, mrp: 999, status: 'draft' },
  ]);
  await User.create({ name: 'Test Admin', email: ADMIN.email, password: await bcrypt.hash(ADMIN.password, 4), role: 'admin', emailVerified: true });
});

afterAll(async () => {
  await disconnectDatabase();
  await mongo?.stop();
});

describe('health and auth', () => {
  it('reports health and treats guests as signed out without a 401', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data).toMatchObject({ status: 'ok', db: 'connected' });
    expect(Object.keys(health.body.data).sort()).toEqual(['db', 'status', 'timestamp', 'uptime']); // nothing private
    expect(Number.isInteger(health.body.data.uptime)).toBe(true);
    expect(Math.abs(Date.parse(health.body.data.timestamp) - Date.now())).toBeLessThan(5000);
    const me = await request(app).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data).toBeNull();
  });

  it('registers with an HTTP-only cookie and rejects duplicates and weak passwords', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Aanya', email: 'Aanya@Example.test', password: 'Shopping2026' });
    expect(res.status).toBe(201);
    expect(res.body.data.email).toBe('aanya@example.test');
    expect(res.body.data.password).toBeUndefined();
    expect(String(res.headers['set-cookie'])).toMatch(/taana_session=.+HttpOnly/i);
    expect(res.body.data.credits.remaining).toBe(10);
    expect(res.body.data.emailVerified).toBe(false);
    expect(mail.codes.get('aanya@example.test')).toMatch(/^\d{6}$/);

    expect((await request(app).post('/api/auth/register').send({ name: 'Aanya', email: 'aanya@example.test', password: 'Shopping2026' })).status).toBe(409);
    const weak = await request(app).post('/api/auth/register').send({ name: 'B', email: 'b@example.test', password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.errors.password).toBeDefined();
    const throwaway = await request(app).post('/api/auth/register').send({ name: 'Bot', email: 'bot@inbox.mailinator.com', password: 'Shopping2026' });
    expect(throwaway.status).toBe(400);
    expect(throwaway.body.errors.email).toBeDefined();
  });

  it('keeps orders and photo try-ons closed until the emailed code is entered', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const address = { fullName: 'Aanya Sharma', phone: '9823012345', line1: '302 Lotus Residency', city: 'Pune', state: 'Maharashtra', pincode: '411004' };
    expect((await agent.post('/api/orders').send({ address, paymentMethod: 'cod' })).status).toBe(403);
    expect((await agent.post('/api/tryon/photo')).status).toBe(403);
    // A second code within a minute is refused.
    expect((await agent.post('/api/auth/verify-email/send')).status).toBe(429);

    const code = mail.codes.get('aanya@example.test')!;
    const wrong = await agent.post('/api/auth/verify-email').send({ code: code === '000000' ? '111111' : '000000' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toMatch(/4 tries left/);
    const right = await agent.post('/api/auth/verify-email').send({ code });
    expect(right.status).toBe(200);
    expect(right.body.data.emailVerified).toBe(true);
    // A used code cannot be used again.
    expect((await agent.post('/api/auth/verify-email').send({ code })).body.data.emailVerified).toBe(true);
  });

  it('stops a code after 5 wrong tries and after 10 minutes', async () => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/register').send({ name: 'Kabir', email: 'kabir@example.test', password: 'Shopping2026' })).status).toBe(201);
    const code = mail.codes.get('kabir@example.test')!;
    const other = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) expect((await agent.post('/api/auth/verify-email').send({ code: other })).status).toBe(400);
    const locked = await agent.post('/api/auth/verify-email').send({ code });
    expect(locked.status).toBe(400);
    expect(locked.body.message).toMatch(/Ask for a new code/);

    // A new code (after the 1-minute wait) that has run past its 10 minutes is refused too.
    await User.updateOne({ email: 'kabir@example.test' }, { $set: { 'otp.sentAt': new Date(Date.now() - 61_000) } });
    expect((await agent.post('/api/auth/verify-email/send')).status).toBe(200);
    await User.updateOne({ email: 'kabir@example.test' }, { $set: { 'otp.expiresAt': new Date(Date.now() - 1000) } });
    const expired = await agent.post('/api/auth/verify-email').send({ code: mail.codes.get('kabir@example.test') });
    expect(expired.status).toBe(400);
    expect((await agent.get('/api/auth/me')).body.data.emailVerified).toBe(false);
  });

  it('rejects a wrong password and signs out', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'aanya@example.test', password: 'Wrong-2026' })).status).toBe(401);
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    expect((await agent.get('/api/auth/me')).body.data.name).toBe('Aanya');
    await agent.post('/api/auth/logout');
    expect((await agent.get('/api/auth/me')).body.data).toBeNull();
  });

  it('refuses writes from other websites when the session cookie is SameSite=None', async () => {
    const cookie = env.cookie as { sameSite: string };
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    cookie.sameSite = 'none';
    try {
      const forged = await agent.post('/api/auth/logout').set('Origin', 'https://evil.example');
      expect(forged.status).toBe(403);
      expect((await agent.get('/api/auth/me').set('Origin', 'https://evil.example')).body.data.name).toBe('Aanya'); // reads are left to CORS
      // The storefront in CLIENT_URL, the API's own pages, and callers without an Origin (webhooks) still work.
      expect((await agent.post('/api/auth/logout').set('Origin', 'http://localhost:5173')).status).toBe(200);
      await agent.post('/api/auth/login').send({ email: 'aanya@example.test', password: 'Shopping2026' }).expect(200);
      expect((await agent.post('/api/auth/logout').set('Host', 'api.example').set('Origin', 'http://api.example')).status).toBe(200);
      await agent.post('/api/auth/login').send({ email: 'aanya@example.test', password: 'Shopping2026' }).expect(200);
      expect((await agent.post('/api/auth/logout')).status).toBe(200);
    } finally {
      cookie.sameSite = 'lax';
    }
  });

  it('partitions the SameSite=None session cookie so browsers that block third-party cookies keep it', async () => {
    const cookie = env.cookie as { sameSite: string; secure: boolean; partitioned: boolean };
    const saved = { ...cookie };
    Object.assign(cookie, { sameSite: 'none', secure: true, partitioned: true });
    try {
      const login = await request(app).post('/api/auth/login').send({ email: 'aanya@example.test', password: 'Shopping2026' }).expect(200);
      const session = [login.headers['set-cookie']].flat()[0] as string;
      expect(session).toMatch(/HttpOnly/);
      expect(session).toMatch(/Secure/);
      expect(session).toMatch(/SameSite=None/);
      expect(session).toMatch(/Partitioned/);
      // Sign-out clears the partitioned cookie and any unpartitioned one from before the change.
      const out = [(await request(app).post('/api/auth/logout').expect(200)).headers['set-cookie']].flat() as string[];
      expect(out).toHaveLength(2);
      expect(out.filter((c) => /Partitioned/.test(c))).toHaveLength(1);
      expect(out.every((c) => /^taana_session=;/.test(c) && /Expires=Thu, 01 Jan 1970/.test(c))).toBe(true);
    } finally {
      Object.assign(cookie, saved);
    }
  });

  it('signs out other devices when the password changes', async () => {
    const laptop = await signIn('aanya@example.test', 'Shopping2026');
    const phone = await signIn('aanya@example.test', 'Shopping2026');
    expect((await laptop.post('/api/account/password').send({ currentPassword: 'Shopping2026', newPassword: 'Shopping2027' })).status).toBe(200);
    expect((await laptop.get('/api/auth/me')).body.data.name).toBe('Aanya');
    expect((await phone.get('/api/auth/me')).body.data).toBeNull();
    expect((await laptop.post('/api/account/password').send({ currentPassword: 'Shopping2027', newPassword: 'Shopping2026' })).status).toBe(200);
  });

  it('resets a forgotten password with an emailed code and signs out other devices', async () => {
    const phone = await signIn('aanya@example.test', 'Shopping2026');
    const unknown = await request(app).post('/api/auth/password/forgot').send({ email: 'nobody@example.test' });
    const known = await request(app).post('/api/auth/password/forgot').send({ email: 'aanya@example.test' });
    expect(known.status).toBe(200);
    expect(known.body.message).toBe(unknown.body.message); // no hint about which emails have accounts
    const code = mail.codes.get('aanya@example.test')!;

    const browser = request.agent(app);
    const bad = await browser.post('/api/auth/password/reset').send({ email: 'aanya@example.test', code: code === '000000' ? '111111' : '000000', password: 'Shopping2028' });
    expect(bad.status).toBe(400);
    const reset = await browser.post('/api/auth/password/reset').send({ email: 'aanya@example.test', code, password: 'Shopping2028' });
    expect(reset.status).toBe(200);
    expect(String(reset.headers['set-cookie'])).toMatch(/taana_session=.+HttpOnly/i);
    expect((await browser.get('/api/auth/me')).body.data.name).toBe('Aanya');
    expect((await phone.get('/api/auth/me')).body.data).toBeNull();
    expect((await browser.post('/api/account/password').send({ currentPassword: 'Shopping2028', newPassword: 'Shopping2026' })).status).toBe(200);
  });
});

describe('catalog', () => {
  it('lists published dresses with filters and sorting', async () => {
    const all = await request(app).get('/api/dresses?sort=price-asc');
    expect(all.body.data.items.map((d: { slug: string }) => d.slug)).toEqual(['test-midi', 'test-saree']);
    const ethnic = await request(app).get('/api/dresses?style=ethnic&occasion=wedding,festive');
    expect(ethnic.body.data.total).toBe(1);
    const sized = await request(app).get('/api/dresses?size=S');
    expect(sized.body.data.items.map((d: { slug: string }) => d.slug)).toEqual(['test-saree']);
    expect((await request(app).get('/api/dresses?q=wrap')).body.data.total).toBe(1);
    expect((await request(app).get('/api/dresses?sort=bogus')).status).toBe(400);
  });

  it('returns facets, product detail and 404 for drafts', async () => {
    const meta = await request(app).get('/api/dresses/meta');
    expect(meta.body.data.styles).toEqual({ ethnic: 1, western: 1 });
    expect(meta.body.data.price).toEqual({ min: 1890, max: 9900 });
    const detail = await request(app).get('/api/dresses/test-saree');
    expect(detail.body.data.dress.name).toBe('Test Silk Saree');
    expect(detail.body.data.dress.createdBy).toBeUndefined();
    expect((await request(app).get('/api/dresses/test-draft')).status).toBe(404);
  });

  it('recommends a size and reports stock for that dress', async () => {
    const saree = await Dress.findOne({ slug: 'test-saree' });
    const res = await request(app).post('/api/size-finder').send({ heightCm: 163, weightKg: 56, bustCm: 86, waistCm: 71, hipCm: 94, dressId: String(saree?._id) });
    expect(res.status).toBe(200);
    expect(res.body.data.size).toBe('S');
    expect(res.body.data.stock).toEqual({ S: 2, M: 1 });
  });
});

describe('bag, checkout and orders', () => {
  it('estimates delivery from the PIN code and refuses a malformed one', async () => {
    const days = async (pin: string) => (await request(app).get(`/api/delivery/${pin}`)).body.data?.days;
    expect([await days('400070'), await days('411001'), await days('110001')]).toEqual([3, 4, 6]);
    expect((await request(app).get('/api/delivery/012345')).status).toBe(400);
    expect((await request(app).get('/api/delivery/40007')).status).toBe(400);
  });

  it('adds, merges, updates and removes bag items with live prices', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const saree = await Dress.findOne({ slug: 'test-saree' });
    const midi = await Dress.findOne({ slug: 'test-midi' });
    const id = String(saree?._id);

    let res = await agent.post('/api/cart/items').send({ dressId: id, size: 'S', qty: 1 });
    expect(res.body.data.count).toBe(1);
    res = await agent.post('/api/cart/merge').send({ items: [{ dressId: id, size: 'S', qty: 1 }, { dressId: String(midi?._id), size: 'M', qty: 1 }] });
    expect(res.body.data.count).toBe(3);
    expect(res.body.data.subtotal).toBe(9900 * 2 + 1890);
    expect(res.body.data.shipping).toBe(0);

    const midiLine = res.body.data.items.find((i: { dress: { slug: string } }) => i.dress.slug === 'test-midi');
    res = await agent.delete(`/api/cart/items/${midiLine._id}`);
    expect(res.body.data.count).toBe(2);
    expect((await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'XS' })).status).toBe(400);
  });

  it('places an order, reserves stock, and puts it back on cancellation', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const address = { fullName: 'Aanya Sharma', phone: '9823012345', line1: '302 Lotus Residency', city: 'Pune', state: 'Maharashtra', pincode: '411004' };
    // A double submit: the bag is taken once, so only one order is placed.
    const pair = await Promise.all([1, 2].map(() => agent.post('/api/orders').send({ address, paymentMethod: 'upi' })));
    const res = pair.find((r) => r.status === 201)!;
    const twin = pair.find((r) => r !== res)!;
    expect(res).toBeDefined();
    expect(twin.status).toBe(400);
    expect(twin.body.message).toBe('Your bag is empty.');
    expect(res.body.data.total).toBe(19800);
    expect(res.body.data.payment.status).toBe('paid');
    expect((await Dress.findOne({ slug: 'test-saree' }))?.sizes.find((s) => s.size === 'S')?.stock).toBe(0);
    expect((await agent.get('/api/cart')).body.data.count).toBe(0);
    expect((await agent.get('/api/auth/me')).body.data.addresses).toHaveLength(1);

    const number = res.body.data.number as string;
    expect((await agent.get('/api/orders')).body.data).toHaveLength(1);
    // Two cancels at once: only one wins, so the stock goes back once.
    const both = await Promise.all([agent.post(`/api/orders/${number}/cancel`), agent.post(`/api/orders/${number}/cancel`)]);
    const cancelled = both.find((r) => r.status === 200)!;
    expect([400, 409]).toContain(both.find((r) => r !== cancelled)!.status);
    expect(cancelled.body.data.status).toBe('cancelled');
    expect(cancelled.body.data.payment.status).toBe('refunded');
    expect((await Dress.findOne({ slug: 'test-saree' }))?.sizes.find((s) => s.size === 'S')?.stock).toBe(2);
    // One email when placed, one for the cancel that won; Pune is in the warehouse's postal zone (4 days).
    expect(mail.orders.filter((m) => m.startsWith(number))).toEqual([`${number} placed`, `${number} cancelled`]);
    expect(Math.round((Date.parse(res.body.data.expectedBy) - Date.parse(res.body.data.createdAt)) / 86_400_000)).toBe(4);
  });

  it('places a cash on delivery order only with the code emailed to the shopper', async () => {
    const email = 'aanya@example.test';
    const agent = await signIn(email, 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    const addressId = (await agent.get('/api/auth/me')).body.data.addresses[0]._id;
    const cod = (codCode?: string) => agent.post('/api/orders').send({ addressId, paymentMethod: 'cod', codCode });
    await User.updateOne({ email }, { $unset: { otp: 1 } });
    expect((await agent.post('/api/orders/cod-code')).status).toBe(400); // nothing in the bag, no email

    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    expect((await cod()).status).toBe(400);
    const code = await codCode(agent, email);
    const otp = (await User.findOne({ email }).select('+otp'))!.otp!;
    expect(otp.purpose).toBe('cod');
    expect(otp.expiresAt.getTime() - otp.sentAt.getTime()).toBe(5 * 60_000);
    expect((await agent.post('/api/orders/cod-code')).status).toBe(429); // resend waits a minute

    const wrong = await cod(code === '000000' ? '111111' : '000000');
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toContain('4 tries left');
    await User.updateOne({ email }, { $set: { 'otp.expiresAt': new Date(Date.now() - 1000) } });
    expect((await cod(code)).status).toBe(400); // right but expired

    const placed = await cod(await codCode(agent, email));
    expect(placed.status).toBe(201);
    expect(placed.body.data.payment).toMatchObject({ method: 'cod', status: 'pending' });
    expect((await User.findOne({ email }).select('+otp'))?.otp).toBeFalsy(); // used up
    expect(mail.orders).toContain(`${placed.body.data.number} placed`);
    await agent.post(`/api/orders/${placed.body.data.number}/cancel`);
  });

  it('answers at once when the code email fails, and lets the shopper ask again straight away', async () => {
    const email = 'aanya@example.test';
    const agent = await signIn(email, 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    await User.updateOne({ email }, { $unset: { otp: 1 } });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(sendOtpEmail).mockRejectedValueOnce(new Error('Connection timeout'));

    const failed = await agent.post('/api/orders/cod-code');
    expect(failed.status).toBe(503);
    expect(failed.body).toEqual({ success: false, code: 'EMAIL_NOT_SENT', message: 'We could not send the code to your email. Please try again.' });
    expect(logged).toHaveBeenCalledWith('[mail] Sending failed:', 'Connection timeout');
    logged.mockRestore();
    expect((await agent.post('/api/orders/cod-code')).status).toBe(200); // no one-minute wait after a failure
    // Asking again too soon says a code is already in the inbox, so checkout can open the code box.
    const again = await agent.post('/api/orders/cod-code');
    expect(again.status).toBe(429);
    expect(again.body.code).toBe('CODE_ALREADY_SENT');
    await agent.delete('/api/cart');
  });

  it('never claims a code was sent while the first email is still on its way', async () => {
    const email = 'aanya@example.test';
    const agent = await signIn(email, 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    await User.updateOne({ email }, { $unset: { otp: 1 } });
    let finish = () => {};
    vi.mocked(sendOtpEmail).mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    const first = agent.post('/api/orders/cod-code').then((res) => res);
    await vi.waitFor(async () => expect((await User.findOne({ email }).select('+otp'))?.otp).toBeTruthy());

    const second = await agent.post('/api/orders/cod-code');
    expect(second.status).toBe(429);
    expect(second.body.code).toBeUndefined();
    finish();
    expect((await first).status).toBe(200);
    await agent.delete('/api/cart');
  });

  it('says so at sign-up when the code email could not be sent', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(sendOtpEmail).mockRejectedValueOnce(new Error('Connection timeout'));
    const res = await request(app).post('/api/auth/register').send({ name: 'Mira Sen', email: 'mira@example.test', password: 'Shopping2026' });
    logged.mockRestore();
    expect(res.status).toBe(201);
    expect(res.body.data.codeSent).toBe(false);
    expect(res.body.message).toMatch(/could not send/);
  });

  it('places the order without waiting for the confirmation email', async () => {
    const email = 'aanya@example.test';
    const agent = await signIn(email, 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    const addressId = (await agent.get('/api/auth/me')).body.data.addresses[0]._id;
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    const code = await codCode(agent, email);
    vi.mocked(sendOrderEmail).mockImplementationOnce(() => new Promise(() => undefined)); // a mail server that never answers

    const placed = await agent.post('/api/orders').send({ addressId, paymentMethod: 'cod', codCode: code }).timeout(5_000);
    expect(placed.status).toBe(201);
    await agent.post(`/api/orders/${placed.body.data.number}/cancel`);
  });

  it('confirms a cash on delivery order by email once, and frees the flag when the email fails', async () => {
    const email = 'aanya@example.test';
    const agent = await signIn(email, 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    const addressId = (await agent.get('/api/auth/me')).body.data.addresses[0]._id;
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    const placed = await agent.post('/api/orders').send({ addressId, paymentMethod: 'cod', codCode: await codCode(agent, email) });
    const { _id, number } = placed.body.data;
    const sent = () => mail.orders.filter((m) => m === `${number} placed`);
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect((await Order.findById(_id))?.confirmationEmailSent).toBe(true);
    await Promise.all([sendOrderConfirmation(_id), sendOrderConfirmation(_id)]);
    expect(sent()).toHaveLength(1);

    await Order.updateOne({ _id }, { $set: { confirmationEmailSent: false } });
    vi.mocked(sendOrderEmail).mockResolvedValueOnce(false);
    await sendOrderConfirmation(_id);
    expect((await Order.findById(_id))?.confirmationEmailSent).toBe(false);
    await agent.post(`/api/orders/${number}/cancel`);
    await sendOrderConfirmation(_id); // too late: a cancelled order is not confirmed
    expect(sent()).toHaveLength(1);
  });

  it('refuses to oversell the last piece', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const saree = await Dress.findOne({ slug: 'test-saree' });
    await agent.post('/api/cart/items').send({ dressId: String(saree?._id), size: 'M', qty: 3 });
    const me = await agent.get('/api/auth/me');
    const res = await agent.post('/api/orders').send({ addressId: me.body.data.addresses[0]._id, paymentMethod: 'cod', codCode: await codCode(agent, 'aanya@example.test') });
    expect(res.status).toBe(409);
    expect((await Dress.findOne({ slug: 'test-saree' }))?.sizes.find((s) => s.size === 'M')?.stock).toBe(1);
    expect((await agent.get('/api/cart')).body.data.count).toBe(3); // a failed order leaves the bag as it was
    await agent.delete('/api/cart');
  });

  it('prices orders from the catalogue only and answers a resent checkout with the same order', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1, price: 1, unitPrice: 1 });
    const me = await agent.get('/api/auth/me');
    const key = 'checkout-7f3a9c21-b6e4-4d0e-9a51';
    // Totals and prices a tampered browser might send; the server must not use any of them.
    const tampered = {
      addressId: me.body.data.addresses[0]._id,
      paymentMethod: 'cod',
      codCode: await codCode(agent, 'aanya@example.test'),
      idempotencyKey: key,
      items: [{ dress: String(midi?._id), size: 'M', qty: 1, unitPrice: 1, mrp: 1 }],
      subtotal: 1,
      shipping: 0,
      discount: 99999,
      total: 1,
    };
    const first = await agent.post('/api/orders').send(tampered);
    expect(first.status).toBe(201);
    expect(first.body.data.items[0].unitPrice).toBe(1890);
    expect(first.body.data.subtotal).toBe(1890);
    expect(first.body.data.discount).toBe(0);
    expect(first.body.data.shipping).toBe(shippingFor(1890));
    expect(first.body.data.total).toBe(1890 + shippingFor(1890));

    // The same attempt sent again (its answer was lost) gets that order back, even with a refilled bag.
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    const resent = await agent.post('/api/orders').send(tampered);
    expect(resent.status).toBe(200);
    expect(resent.body.data.number).toBe(first.body.data.number);
    expect(await Order.countDocuments({ idempotencyKey: key })).toBe(1);
    expect((await agent.get('/api/cart')).body.data.count).toBe(1);
    await agent.delete('/api/cart');
  });
});

describe('try-on studio', () => {
  it('needs a session for photo try-on', async () => {
    const res = await request(app).post('/api/tryon/photo').attach('photo', await photoJpeg(), 'me.jpg');
    expect(res.status).toBe(401);
  });

  it('creates a Smart Pose-Fit look, charges one credit, and saves it to the gallery', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const saree = await Dress.findOne({ slug: 'test-saree' });
    const pose = { leftShoulder: { x: 0.38, y: 0.25 }, rightShoulder: { x: 0.62, y: 0.25 }, leftHip: { x: 0.41, y: 0.55 }, rightHip: { x: 0.59, y: 0.55 } };
    const res = await agent
      .post('/api/tryon/photo')
      .field('dressId', String(saree?._id))
      .field('pose', JSON.stringify(pose))
      .field('adjustments', JSON.stringify({ scale: 1.05 }))
      .attach('photo', await photoJpeg(), 'me.jpg');
    expect(res.status).toBe(201);
    expect(res.body.data.look.engine).toBe('smartfit');
    expect(res.body.data.look.dress.name).toBe('Test Silk Saree');
    expect(res.body.data.credits.remaining).toBe(9);
    const file = path.join(env.paths.uploadDir, res.body.data.look.resultImageUrl.replace('/uploads/', ''));
    expect((await sharp(file).metadata()).width).toBe(600);

    const lookId = res.body.data.look._id as string;
    expect((await agent.get('/api/tryon/looks')).body.data.total).toBe(0);
    await agent.patch(`/api/tryon/looks/${lookId}`).send({ savedToGallery: true });
    expect((await agent.get('/api/tryon/looks')).body.data.total).toBe(1);
    expect((await request(app).get(res.body.data.look.resultImageUrl)).status).toBe(200);
  });

  it('rejects tiny photos without charging, and stops at zero credits', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const saree = await Dress.findOne({ slug: 'test-saree' });
    const small = await agent.post('/api/tryon/photo').field('dressId', String(saree?._id)).attach('photo', await photoJpeg(200, 200), 'tiny.jpg');
    expect(small.status).toBe(400);
    expect((await agent.get('/api/auth/me')).body.data.credits.remaining).toBe(9);

    await User.updateOne({ email: 'aanya@example.test' }, { $set: { 'credits.used': 10, 'credits.bonus': 0 } });
    const none = await agent.post('/api/tryon/photo').field('dressId', String(saree?._id)).attach('photo', await photoJpeg(), 'me.jpg');
    expect(none.status).toBe(402);
    await User.updateOne({ email: 'aanya@example.test' }, { $set: { 'credits.used': 1 } });
  });

  it('saves live snapshots for free and counts live try-ons for guests', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    const png = await sharp({ create: { width: 720, height: 960, channels: 4, background: '#334455' } }).png().toBuffer();
    const snap = await agent.post('/api/tryon/snapshot').field('dressId', String(midi?._id)).attach('image', png, 'snap.png');
    expect(snap.status).toBe(201);
    expect(snap.body.data.look.mode).toBe('live');
    expect((await agent.get('/api/auth/me')).body.data.credits.remaining).toBe(9);

    const tracked = await request(app).post('/api/tryon/track').send({ dressId: String(midi?._id) });
    expect(tracked.body.data.counted).toBe(true);
    expect((await Dress.findById(midi?._id))?.stats.tryOns).toBe(1);
  });

  it('renders AI try-ons in the background and explains failures instead of drawing a cartoon', async () => {
    const tryOnEnv = env.tryOn as { hfToken: string };
    tryOnEnv.hfToken = 'hf_test_only';
    const generate = vi.spyOn(HuggingFaceProvider.prototype, 'generate');
    try {
      const agent = await signIn('aanya@example.test', 'Shopping2026');
      const saree = await Dress.findOne({ slug: 'test-saree' });
      expect((await request(app).get('/api/tryon/engine')).body.data.effective).toBe('huggingface');
      const photo = await photoJpeg();
      const send = () => agent.post('/api/tryon/photo').field('dressId', String(saree?._id)).attach('photo', photo, 'me.jpg');

      // Out of free GPU time: the look fails with the reason, and the credit comes back.
      generate.mockRejectedValueOnce(
        new TryOnFailure('quota', 'You have exceeded your GPU quota (60s requested vs. 12s left). Try again in 0:10:00', 600, 'yisol/IDM-VTON'),
      );
      const first = await send();
      expect(first.status).toBe(202);
      expect(first.body.data.look.status).toBe('processing');
      const failed = await waitForLook(agent, first.body.data.look._id);
      expect(failed.look).toMatchObject({ status: 'failed', errorCode: 'quota', retryAfterSec: 600, engine: 'huggingface', resultImageUrl: '', personImageUrl: '' });
      // The shopper's photo is deleted with the failed render.
      const personFile = path.join(env.paths.uploadDir, String(first.body.data.look.personImageUrl).replace('/uploads/', ''));
      await expect(fs.access(personFile)).rejects.toThrow();
      expect(failed.credits.remaining).toBe(9);

      // A backup Space makes it: the result matches the 3:4 person crop and one credit is used.
      const image = await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#a8442a' } }).jpeg().toBuffer();
      generate.mockResolvedValueOnce({ image, model: 'jallenjia/Change-Clothes-AI', usedBackup: true });
      const second = await send();
      const done = await waitForLook(agent, second.body.data.look._id);
      expect(done.look).toMatchObject({ status: 'done', model: 'jallenjia/Change-Clothes-AI', usedFallback: true, engine: 'huggingface' });
      expect(done.credits.remaining).toBe(8);
      for (const url of [done.look.personImageUrl, done.look.resultImageUrl]) {
        const meta = await sharp(path.join(env.paths.uploadDir, url.replace('/uploads/', ''))).metadata();
        expect((meta.width ?? 0) / (meta.height ?? 1)).toBeCloseTo(0.75, 2);
      }
      expect(generate).toHaveBeenCalledTimes(2);

      // The same photo again: the finished look comes back at once, with no render and no credit.
      const repeat = await send();
      expect(repeat.status).toBe(200);
      expect(repeat.body.data).toMatchObject({ cached: true, look: { _id: done.look._id, status: 'done' }, credits: { remaining: 8 } });
      expect(generate).toHaveBeenCalledTimes(2);
    } finally {
      generate.mockRestore();
      tryOnEnv.hfToken = '';
      await User.updateOne({ email: 'aanya@example.test' }, { $set: { 'credits.used': 1 } });
    }
  });

  it('extends a waist-up photo to full body before the try-on, and returns the credit when that fails', async () => {
    const tryOnEnv = env.tryOn as { hfToken: string };
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const saree = await Dress.findOne({ slug: 'test-saree' });
    const photo = await photoJpeg(600, 800);
    const send = () => agent.post('/api/tryon/photo').field('dressId', String(saree?._id)).field('extend', 'true').attach('photo', photo, 'half.jpg');
    const credits = async () => (await agent.get('/api/auth/me')).body.data.credits.remaining;

    // Smart Pose-Fit cannot extend a photo: refused before a credit is used.
    const start = await credits();
    expect((await send()).status).toBe(400);
    expect(await credits()).toBe(start);

    tryOnEnv.hfToken = 'hf_test_only';
    const generate = vi.spyOn(HuggingFaceProvider.prototype, 'generate');
    const painted = await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#335577' } }).jpeg().toBuffer();
    const realFetch = globalThis.fetch;
    const download = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => (String(input).startsWith('https://space.test/') ? new Response(new Uint8Array(painted)) : realFetch(input, init)));
    try {
      // Out of GPU time at the extension step: the look fails with that reason, the credit comes back, no try-on runs.
      space.events.push([
        { type: 'status', stage: 'pending', position: 0 },
        { type: 'status', stage: 'error', message: 'You have exceeded your free ZeroGPU quota (60s requested vs. 0s left). Try again in 0:05:00' },
      ]);
      const first = await send();
      expect(first.status).toBe(202);
      const failed = await waitForLook(agent, first.body.data.look._id);
      expect(failed.look).toMatchObject({ status: 'failed', errorCode: 'quota', retryAfterSec: 300, model: 'multimodalart/flux-fill-outpaint', extended: true });
      expect(failed.look.error).toMatch(/^Extending the photo to full body did not work/);
      expect(failed.credits.remaining).toBe(start);
      expect(generate).not.toHaveBeenCalled();

      // The Space answers with the extended photo and a mask preview: the photo is used, and the outfit is tried on it.
      space.events.push([
        { type: 'status', stage: 'generating' },
        { type: 'data', data: [{ url: 'https://space.test/extended.webp' }, { url: 'https://space.test/mask.webp' }] },
      ]);
      generate.mockResolvedValueOnce({ image: painted, model: 'jallenjia/Change-Clothes-AI', usedBackup: true });
      const second = await send();
      const done = await waitForLook(agent, second.body.data.look._id);
      expect(done.look).toMatchObject({ status: 'done', extended: true });
      expect(done.credits.remaining).toBe(start - 1);
      expect(space.payloads.at(-1)).toMatchObject({ width: 768, height: 1024, alignment: 'Top', resize_option: 'Custom', overlap_top: false });
      expect(download.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('https://space.test/'))).toEqual(['https://space.test/extended.webp']);
      // The try-on got the extended (blue) photo, not the original (beige) one.
      const [red, , blue] = (await sharp(generate.mock.calls[0][0].personJpeg).stats()).channels;
      expect(blue.mean).toBeGreaterThan(red.mean);
      // The extended photo replaced the original as the "before" picture; the original is deleted.
      expect(done.look.personImageUrl).not.toBe(second.body.data.look.personImageUrl);
      const original = path.join(env.paths.uploadDir, String(second.body.data.look.personImageUrl).replace('/uploads/', ''));
      await expect(fs.access(original)).rejects.toThrow();
    } finally {
      generate.mockRestore();
      download.mockRestore();
      tryOnEnv.hfToken = '';
      await User.updateOne({ email: 'aanya@example.test' }, { $set: { 'credits.used': 1 } });
    }
  });

  it('reports the engine without exposing keys', async () => {
    const res = await request(app).get('/api/tryon/engine');
    expect(res.body.data).toEqual({ effective: 'smartfit', ai: false });
  });
});

describe('account and plans', () => {
  it('starts a new month with fresh credits and moves a cancelled paid plan to Free', async () => {
    const before = (await User.findOne({ email: 'aanya@example.test' }).lean())!;
    const resets = await CreditTxn.countDocuments({ user: before._id, kind: 'reset' });
    const past = new Date(Date.now() - 60_000);
    await User.updateOne(
      { _id: before._id },
      { $set: { 'subscription.plan': 'pro', 'subscription.status': 'cancelled', 'subscription.renewsAt': past, 'credits.allowance': 150, 'credits.used': 40, 'credits.periodEnd': past } },
    );
    try {
      const agent = await signIn('aanya@example.test', 'Shopping2026');
      const credits = (await agent.get('/api/auth/me')).body.data.credits;
      expect(credits).toMatchObject({ plan: 'free', status: 'active', allowance: 10, used: 0 });
      expect(new Date(credits.periodEnd).getTime()).toBeGreaterThan(Date.now());
      expect(await CreditTxn.countDocuments({ user: before._id, kind: 'reset' })).toBe(resets + 1);
    } finally {
      await User.updateOne({ _id: before._id }, { $set: { credits: before.credits, subscription: before.subscription } });
    }
  });

  it('manages the wishlist, measurements and plan', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const saree = await Dress.findOne({ slug: 'test-saree' });
    expect((await agent.post(`/api/account/wishlist/${saree?._id}`)).body.data).toEqual([String(saree?._id)]);
    expect((await agent.get('/api/account/wishlist')).body.data[0].slug).toBe('test-saree');
    await agent.delete(`/api/account/wishlist/${saree?._id}`);
    expect((await agent.get('/api/account/wishlist')).body.data).toHaveLength(0);

    const m = await agent.put('/api/account/measurements').send({ heightCm: 163, weightKg: 56, bustCm: 86, waistCm: 71, hipCm: 94, fitPreference: 'regular' });
    expect(m.body.data.measurements.suggestedSize).toBe('S');

    const plan = await agent.post('/api/subscription/change').send({ plan: 'pro' });
    expect(plan.body.data.credits).toMatchObject({ plan: 'pro', allowance: 150, remaining: 150 });
    const cancel = await agent.post('/api/subscription/change').send({ plan: 'free' });
    expect(cancel.body.data.credits.status).toBe('cancelled');
  });
});

describe('admin', () => {
  it('is closed to shoppers', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    expect((await agent.get('/api/admin/analytics')).status).toBe(403);
    expect((await request(app).get('/api/admin/analytics')).status).toBe(401);
  });

  it('shows analytics, creates a product with a drawn layer, and manages users and orders', async () => {
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const stats = await admin.get('/api/admin/analytics?range=30');
    expect(stats.status).toBe(200);
    expect(stats.body.data.series).toHaveLength(30);

    const data = {
      name: 'Admin Jade Anarkali',
      style: 'ethnic',
      type: 'anarkali',
      occasions: ['festive'],
      price: 4990,
      mrp: 6490,
      color: { name: 'Jade', hex: '#1f5a47' },
      sizes: [{ size: 'M', stock: 4 }],
      status: 'published',
    };
    const created = await admin.post('/api/admin/dresses').field('data', JSON.stringify(data)).attach('images', await photoJpeg(), 'jade.jpg');
    expect(created.status).toBe(201);
    expect(created.body.data.slug).toBe('admin-jade-anarkali');
    expect(created.body.data.tryOn.layerUrl).toMatch(/^\/uploads\/layers\/.+\.png$/);
    expect((await request(app).get('/api/dresses/admin-jade-anarkali')).status).toBe(200);

    const badMrp = await admin.post('/api/admin/dresses').field('data', JSON.stringify({ ...data, mrp: 10 })).attach('images', await photoJpeg(), 'x.jpg');
    expect(badMrp.status).toBe(400);

    const users = await admin.get('/api/admin/users?q=aanya');
    const shopper = users.body.data.items[0];
    const adjusted = await admin.post(`/api/admin/users/${shopper._id}/credits`).send({ amount: 25, reason: 'Festive goodwill' });
    expect(adjusted.body.data.bonus).toBe(25);
    const self = await User.findOne({ email: ADMIN.email });
    expect((await admin.patch(`/api/admin/users/${self?._id}`).send({ role: 'user' })).status).toBe(400);

    const orders = await admin.get('/api/admin/orders');
    const order = orders.body.data.items[0];
    expect(order.status).toBe('placed'); // the cash-on-delivery order from the checkout test
    expect((await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'delivered' })).status).toBe(400);
    const midiStock = async () => (await Dress.findOne({ slug: 'test-midi' }))?.sizes.find((s) => s.size === 'M')?.stock;
    const before = await midiStock();
    const confirmed = await admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'confirmed', note: 'Called the shopper' });
    expect(confirmed.body.data.status).toBe('confirmed');
    expect(confirmed.body.data.user.email).toBe('aanya@example.test');
    // Admin and shopper cancel at once: one wins, the stock goes back once, cash on delivery stays unpaid.
    const shopper2 = await signIn('aanya@example.test', 'Shopping2026');
    const both = await Promise.all([
      admin.patch(`/api/admin/orders/${order._id}/status`).send({ status: 'cancelled' }),
      shopper2.post(`/api/orders/${order.number}/cancel`),
    ]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await midiStock()).toBe(before! + 1);
    const final = await Order.findById(order._id).lean();
    expect(final?.status).toBe('cancelled');
    expect(final?.payment.status).toBe('pending');
    expect(final?.timeline.map((t) => t.status)).toEqual(['placed', 'confirmed', 'cancelled']);
  });

  it('records each tracking step with its exact time, place and a tracking number', async () => {
    const email = 'aanya@example.test';
    const agent = await signIn(email, 'Shopping2026');
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const midi = await Dress.findOne({ slug: 'test-midi' });
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    const addressId = (await agent.get('/api/auth/me')).body.data.addresses[0]._id;
    const placed = (await agent.post('/api/orders').send({ addressId, paymentMethod: 'cod', codCode: await codCode(agent, email) })).body.data;
    const created = Date.parse(placed.createdAt);
    expect([1, 2]).toContain(Math.round((Date.parse(placed.estimatedShipDate) - created) / 86_400_000));
    expect(Date.parse(placed.estimatedShipDate)).toBeLessThan(Date.parse(placed.expectedBy));
    expect(placed.trackingNumber).toBe(''); // no tracking number before the seller confirms
    expect(Math.abs(Date.parse(placed.timeline[0].at) - created)).toBeLessThan(1000); // the exact moment it was placed

    const move = async (status: string, extra = {}) => {
      const before = Date.now();
      const res = await admin.patch(`/api/admin/orders/${placed._id}/status`).send({ status, ...extra });
      expect(res.status).toBe(200);
      const step = res.body.data.timeline.at(-1);
      expect(step.status).toBe(status);
      expect(Date.parse(step.at)).toBeGreaterThanOrEqual(before - 1000);
      expect(Date.parse(step.at)).toBeLessThanOrEqual(Date.now());
      return res.body.data;
    };
    const confirmed = await move('confirmed');
    expect(confirmed.trackingNumber).toMatch(/^TN-IN-[0-9A-F]{8}$/);
    expect(confirmed.courierName).toBe('Taana Express');
    expect(confirmed.timeline.at(-1)).toMatchObject({ location: 'Taana Fulfilment Centre, Mumbai', note: 'The seller confirmed your order.' });
    const packed = await move('packed', { location: 'Jaipur Fulfilment Centre', note: 'Gift wrapped.' });
    expect(packed.timeline.at(-1)).toMatchObject({ location: 'Jaipur Fulfilment Centre', note: 'Gift wrapped.' });
    await move('shipped');
    const out = await move('out_for_delivery');
    expect(out.timeline.at(-1).location).toBe(`${placed.address.city} delivery hub`);
    const delivered = await move('delivered');
    expect(delivered.trackingNumber).toBe(confirmed.trackingNumber); // one number for the whole journey
    expect(delivered.payment.status).toBe('paid'); // cash collected at the door
    expect(delivered.timeline.map((e: { status: string }) => e.status)).toEqual(['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered']);
    expect(mail.orders.filter((m) => m.startsWith(placed.number))).toEqual(
      ['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'].map((s) => `${placed.number} ${s}`),
    );
  });

  it('reports store analytics to admins only, leaving cancelled orders out of revenue', async () => {
    const shopper = await signIn('aanya@example.test', 'Shopping2026');
    expect((await request(app).get('/api/admin/analytics')).status).toBe(401);
    expect((await shopper.get('/api/admin/analytics')).status).toBe(403);
    expect((await shopper.get('/api/admin/orders/export.csv')).status).toBe(403);

    const admin = await signIn(ADMIN.email, ADMIN.password);
    const res = await admin.get('/api/admin/analytics?range=7');
    expect(res.status).toBe(200);
    const a = res.body.data;
    // Worked out here straight from the orders, independently of the aggregation.
    const all = await Order.find({}).lean();
    const kept = all.filter((o) => o.status !== 'cancelled');
    const sum = (list: typeof all) => list.reduce((n, o) => n + o.total, 0);
    expect(all.some((o) => o.status === 'cancelled')).toBe(true);
    expect(a.totals.revenue).toBe(sum(kept));
    expect(a.totals.revenue).toBeLessThan(sum(all));
    expect(a.totals.orders).toBe(kept.length);
    expect(a.totals.avgOrderValue).toBe(Math.round(sum(kept) / kept.length));
    const cod = kept.filter((o) => o.payment.method === 'cod');
    expect(a.payments.cod).toEqual({ revenue: sum(cod), orders: cod.length });
    expect(a.payments.online.revenue + a.payments.cod.revenue).toBe(a.totals.revenue);
    // Seven India-time days, today last, adding up to the same revenue.
    expect(a.series).toHaveLength(7);
    expect(a.series.at(-1).day).toBe(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
    expect(a.series.reduce((n: number, d: { revenue: number }) => n + d.revenue, 0)).toBe(a.totals.revenue);
    const byStatus = Object.fromEntries(a.ordersByStatus.map((s: { status: string; count: number }) => [s.status, s.count]));
    expect(byStatus.cancelled).toBe(all.length - kept.length);

    const sold = kept.flatMap((o) => o.items).filter((i) => i.slug === 'test-midi').reduce((n, i) => n + i.qty, 0);
    expect(a.topSelling.find((p: { slug: string }) => p.slug === 'test-midi')?.sold).toBe(sold);
    const saree = a.lowStock.find((p: { slug: string }) => p.slug === 'test-saree');
    expect(saree.sizes.every((s: { stock: number }) => s.stock <= a.lowStockThreshold)).toBe(true);
    expect(a.lowStock.some((p: { slug: string }) => p.slug === 'test-draft')).toBe(false); // drafts are not on sale
    expect(a.tryOnHealth).toMatchObject({ done: expect.any(Number), failed: expect.any(Number), activeUsers: expect.any(Number) });

    const csv = await admin.get('/api/admin/orders/export.csv');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="?taana-orders-\d{4}-\d{2}-\d{2}\.csv"?$/);
    expect(csv.text.startsWith('\uFEFF')).toBe(true); // so Excel reads ₹ and Hindi names as UTF-8
    const lines = csv.text.slice(1).trim().split('\r\n');
    expect(lines[0]).toMatch(/^Order ID,Placed \(IST\),Status,Customer,Email/);
    expect(lines).toHaveLength(all.length + 1);
    expect(csv.text).toContain(all[0].number);
  });

  it('lets admins choose which product photo the AI try-on drapes', async () => {
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const data = {
      name: 'Admin Linen Midi',
      style: 'western',
      type: 'midi',
      occasions: ['casual'],
      price: 2490,
      mrp: 2990,
      color: { name: 'Sand', hex: '#c4ab93' },
      sizes: [{ size: 'S', stock: 3 }],
      status: 'draft',
    };
    const save = (id: string, body: object) => admin.patch(`/api/admin/dresses/${id}`).field('data', JSON.stringify({ ...data, ...body }));

    // A new upload can be the AI photo while another photo stays the main image.
    const created = await admin
      .post('/api/admin/dresses')
      .field('data', JSON.stringify({ ...data, aiPhoto: { upload: 1 } }))
      .attach('images', await photoJpeg(), 'on-model.jpg')
      .attach('images', await photoJpeg(500, 700), 'flat.jpg');
    expect(created.status).toBe(201);
    const id = created.body.data._id as string;
    const [main, flat] = created.body.data.images as { url: string }[];
    expect(created.body.data.tryOn.aiGarmentUrl).toBe(flat.url);

    // Saving without a choice keeps it; picking a kept photo switches to it.
    expect((await save(id, { keepImages: [main.url, flat.url] })).body.data.tryOn.aiGarmentUrl).toBe(flat.url);
    expect((await save(id, { keepImages: [main.url, flat.url], aiPhoto: { url: main.url } })).body.data.tryOn.aiGarmentUrl).toBe(main.url);

    // Photos the product does not have are refused, and nothing changes.
    const stranger = await save(id, { keepImages: [main.url, flat.url], aiPhoto: { url: '/uploads/dresses/not-this-one.webp' } });
    expect(stranger.status).toBe(400);
    expect(stranger.body.errors.aiPhoto).toBeTruthy();
    expect((await save(id, { keepImages: [main.url, flat.url], aiPhoto: { upload: 0 } })).status).toBe(400);
    expect((await Dress.findById(id))?.tryOn.aiGarmentUrl).toBe(main.url);

    // Removing the AI photo falls back to the new main photo.
    expect((await save(id, { keepImages: [flat.url] })).body.data.tryOn.aiGarmentUrl).toBe(flat.url);

    // A save without sizes keeps the live stock (a sale while the editor was open is not undone).
    await Dress.updateOne({ _id: id, 'sizes.size': 'S' }, { $inc: { 'sizes.$.stock': -1 } });
    expect((await save(id, { keepImages: [flat.url], sizes: undefined })).body.data.sizes).toMatchObject([{ size: 'S', stock: 2 }]);
    expect((await admin.post('/api/admin/dresses').field('data', JSON.stringify({ ...data, sizes: undefined }))).body.errors.sizes).toBeTruthy();
  });

  it('switches the engine mode and falls back when a key is missing', async () => {
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const res = await admin.put('/api/admin/engine').send({ mode: 'fashn' });
    expect(res.body.data.mode).toBe('fashn');
    expect(res.body.data.effective).toBe('smartfit');
    expect(res.body.data.providers.find((p: { key: string }) => p.key === 'fashn').configured).toBe(false);
  });
});

describe('online payments (Razorpay test mode)', () => {
  const keys = env.payments as { keyId: string; keySecret: string; webhookSecret: string };
  const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('hex');
  const webhook = (event: string, signature: string) =>
    request(app).post('/api/payments/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', signature).send(event);
  const captured = (orderId: string, paymentId: string) =>
    JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });
  let created = 0;
  const razorpay = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    created += 1;
    const { amount } = JSON.parse(String(init?.body)) as { amount: number };
    return new Response(JSON.stringify({ id: `order_Test${created}`, amount, currency: 'INR' }), { status: 200 });
  });
  let fetchSpy: { mockRestore(): void };

  beforeAll(() => {
    Object.assign(keys, { keyId: 'rzp_test_TaanaKey', keySecret: 'test-key-secret-2026', webhookSecret: 'test-webhook-secret-2026' });
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(razorpay as typeof fetch);
  });
  afterAll(() => {
    Object.assign(keys, { keyId: '', keySecret: '', webhookSecret: '' });
    fetchSpy.mockRestore();
  });

  it('confirms an online order only when the payment signature is valid', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    const me = await agent.get('/api/auth/me');
    const placed = await agent.post('/api/orders').send({ addressId: me.body.data.addresses[0]._id, paymentMethod: 'upi', total: 1, amount: 100 });
    expect(placed.status).toBe(201);
    expect(placed.body.data).toMatchObject({ status: 'placed', payment: { method: 'upi', status: 'pending' } });
    const { checkout, number } = placed.body.data;
    const amount = (1890 + shippingFor(1890)) * 100;
    expect(checkout).toMatchObject({ keyId: 'rzp_test_TaanaKey', currency: 'INR', amount });
    expect(JSON.parse(String(razorpay.mock.calls.at(-1)?.[1]?.body)).amount).toBe(amount);
    // Not even an admin can confirm it before the money arrives.
    const admin = await signIn(ADMIN.email, ADMIN.password);
    expect((await admin.patch(`/api/admin/orders/${placed.body.data._id}/status`).send({ status: 'confirmed' })).status).toBe(400);

    const paymentId = 'pay_TestOrder1';
    const invoice = (who: Agent) => who.get(`/api/orders/${number}/invoice`).responseType('blob');
    expect((await invoice(agent)).status).toBe(400); // no invoice before the order is confirmed
    const proof = { razorpay_order_id: checkout.razorpayOrderId, razorpay_payment_id: paymentId };
    // Signed with a guessed secret, or a real signature for another payment: both refused.
    for (const razorpay_signature of [sign(`${checkout.razorpayOrderId}|${paymentId}`, 'guessed-secret'), sign(`${checkout.razorpayOrderId}|pay_Other`, keys.keySecret)]) {
      expect((await agent.post('/api/payments/verify').send({ ...proof, razorpay_signature })).status).toBe(400);
    }
    expect((await agent.get(`/api/orders/${number}`)).body.data).toMatchObject({ status: 'placed', payment: { status: 'pending' } });
    expect((await agent.post(`/api/orders/${number}/pay`)).body.data.razorpayOrderId).toBe(checkout.razorpayOrderId);

    // The first confirmation email fails, so the webhook that arrives next sends it instead.
    vi.mocked(sendOrderEmail).mockResolvedValueOnce(false);
    const verified = await agent.post('/api/payments/verify').send({ ...proof, razorpay_signature: sign(`${checkout.razorpayOrderId}|${paymentId}`, keys.keySecret) });
    expect(verified.status).toBe(200);
    expect(verified.body.data.order).toMatchObject({ status: 'confirmed', payment: { status: 'paid', reference: paymentId } });
    await vi.waitFor(async () => expect((await Order.findOne({ number }))?.confirmationEmailSent).toBe(false));
    expect(mail.orders.filter((m) => m.startsWith(number))).toEqual([]);
    // The webhook for the same payment arrives, more than once; the order is confirmed and emailed once.
    const event = captured(checkout.razorpayOrderId, paymentId);
    const deliveries = await Promise.all([1, 2, 3].map(() => webhook(event, sign(event, keys.webhookSecret))));
    expect(deliveries.map((r) => r.status)).toEqual([200, 200, 200]);
    await vi.waitFor(() => expect(mail.orders.filter((m) => m.startsWith(number))).toEqual([`${number} placed`]));
    const order = await Order.findOne({ number }).lean();
    expect(order?.timeline.filter((e) => e.status === 'confirmed')).toHaveLength(1);
    expect((await agent.post(`/api/orders/${number}/pay`)).status).toBe(400);

    // The confirmed order has a GST invoice; nobody else can download it.
    const pdf = await invoice(agent);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toContain(`Taana-invoice-${number}.pdf`);
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await invoice(await signIn('kabir@example.test', 'Shopping2026'))).status).toBe(404);
  });

  it('answers with a readable JSON error, logs why, and undoes the order when Razorpay refuses or never answers', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const midi = await Dress.findOne({ slug: 'test-midi' });
    const addressId = (await agent.get('/api/auth/me')).body.data.addresses[0]._id;
    const stock = async () => (await Dress.findById(midi?._id))!.sizes.find((s) => s.size === 'M')!.stock;
    await agent.delete('/api/cart');
    await agent.post('/api/cart/items').send({ dressId: String(midi?._id), size: 'M', qty: 1 });
    const before = { stock: await stock(), orders: await Order.countDocuments() };
    const pay = () => agent.post('/api/orders').send({ addressId, paymentMethod: 'upi', idempotencyKey: 'a3c1f0de-5b7a-4c1e-9d55-2f6f0c9b1a77' });

    const refusal = (status: number, description: string) => async () => Response.json({ error: { code: 'BAD_REQUEST_ERROR', description } }, { status });
    const failures: [string, () => Promise<Response>, string, RegExp][] = [
      ['wrong keys', refusal(401, 'Authentication failed'), 'PAYMENT_KEYS_REJECTED', /HTTP 401, BAD_REQUEST_ERROR.*Authentication failed.*RAZORPAY_KEY_ID/],
      ['amount over the limit', refusal(400, 'Amount exceeds maximum amount allowed.'), 'PAYMENT_REFUSED', /HTTP 400, BAD_REQUEST_ERROR.*Amount exceeds maximum/],
      ['an HTML error page', async () => new Response('<html>Bad gateway</html>', { status: 502 }), 'PAYMENT_REFUSED', /HTTP 502/],
      ['no order id', async () => Response.json({}), 'PAYMENT_REFUSED', /HTTP 200/],
      ['no answer', async () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), 'PAYMENT_TIMEOUT', /within 10 seconds/],
      ['no connection', async () => Promise.reject(new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND api.razorpay.com') })), 'PAYMENT_UNREACHABLE', /ENOTFOUND/],
    ];
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const [name, answer, code, reason] of failures) {
      logged.mockClear();
      razorpay.mockImplementationOnce(answer);
      const res = await pay();
      expect(res.status, name).toBe(503);
      expect(res.body, name).toEqual({ success: false, code, message: expect.stringContaining('nothing was charged') });
      const log = logged.mock.calls.flat().join(' ');
      expect(log, name).toMatch(reason);
      expect(log, name).not.toContain(keys.keySecret);
      expect({ stock: await stock(), orders: await Order.countDocuments() }, name).toEqual(before);
      expect((await agent.get('/api/cart')).body.data.items, name).toHaveLength(1);
    }
    logged.mockRestore();

    // The same checkout goes through once Razorpay answers again.
    const placed = await pay();
    expect(placed.status).toBe(201);
    expect(placed.body.data.checkout.keyId).toBe(keys.keyId);
  });

  it('checks the keys at start-up and logs the verdict without the secret', async () => {
    const lines: string[] = [];
    const spies = (['log', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...args) => void lines.push(args.join(' '))));
    razorpay.mockImplementationOnce(async () => Response.json({ entity: 'collection', count: 0, items: [] }));
    await checkRazorpayKeys();
    razorpay.mockImplementationOnce(async () => Response.json({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } }, { status: 401 }));
    await checkRazorpayKeys();
    spies.forEach((s) => s.mockRestore());
    expect(lines[0]).toBe('[payments] Razorpay accepted the test keys.');
    expect(lines[1]).toMatch(/HTTP 401, BAD_REQUEST_ERROR.*Authentication failed/);
    expect(lines.join(' ')).not.toContain(keys.keySecret);
  });

  it('starts a paid plan only after Razorpay confirms the payment', async () => {
    const agent = await signIn('aanya@example.test', 'Shopping2026');
    const before = (await agent.get('/api/auth/me')).body.data.credits;
    const res = await agent.post('/api/subscription/change').send({ plan: 'studio' });
    expect(res.status).toBe(200);
    expect(res.body.data.checkout.amount).toBe(299_900);
    // Asking is not paying: no Brand Studio and no 2,000 credits yet.
    expect(res.body.data.credits).toMatchObject({ plan: before.plan, allowance: before.allowance });

    const event = captured(res.body.data.checkout.razorpayOrderId, 'pay_TestPlan1');
    expect((await webhook(event, sign(event, 'wrong-secret'))).status).toBe(400);
    expect((await agent.get('/api/auth/me')).body.data.credits.plan).toBe(before.plan);

    expect((await webhook(event, sign(event, keys.webhookSecret))).status).toBe(200);
    expect((await agent.get('/api/auth/me')).body.data.credits).toMatchObject({ plan: 'studio', status: 'active', allowance: 2000, used: 0 });
  });
});
