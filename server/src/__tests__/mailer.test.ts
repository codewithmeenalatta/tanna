import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { env, setupSummary } from '../config/env';
import { sendOrderEmail, sendOtpEmail } from '../services/mailer';
import { User } from '../models/User';

// The settings are read-only for the app; each test sets the ones it needs and puts them back.
const settings = env as unknown as {
  brevo: { apiKey: string; sender: string; senderName: string };
  smtp: { host: string; port: number; user: string; pass: string; from: string };
  mail: { timeoutMs: number };
};
const KEY = 'xkeysib-test-key-2026';
let saved: string;
let fetchSpy: MockInstance<typeof fetch>;

beforeEach(() => {
  saved = JSON.stringify({ brevo: settings.brevo, smtp: settings.smtp, mail: settings.mail });
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ messageId: '<1@brevo>' }, { status: 201 }));
});
afterEach(() => {
  const before = JSON.parse(saved) as typeof settings;
  Object.assign(settings.brevo, before.brevo);
  Object.assign(settings.smtp, before.smtp);
  Object.assign(settings.mail, before.mail);
  vi.restoreAllMocks();
});

/** An address that accepts connections and never says a word, like a filtered SMTP port. */
async function silentServer() {
  const sockets = new Set<net.Socket>();
  let connections = 0;
  const server = net.createServer((socket) => {
    connections += 1;
    sockets.add(socket);
    socket.on('error', () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as net.AddressInfo).port,
    connections: () => connections,
    close: () => {
      sockets.forEach((s) => s.destroy());
      server.close();
    },
  };
}

describe('sending email', () => {
  it('sends codes over the Brevo HTTPS API when its key is set, even with SMTP configured', async () => {
    Object.assign(settings.brevo, { apiKey: KEY, sender: 'Taana Store <orders@taana.test>' });
    Object.assign(settings.smtp, { host: 'smtp.gmail.com', port: 587 });
    await sendOtpEmail('shopper@example.test', '482913', 'cod', 5);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init).toMatchObject({ method: 'POST', headers: { 'api-key': KEY } });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    expect(body).toMatchObject({
      sender: { name: 'Taana Store', email: 'orders@taana.test' },
      to: [{ email: 'shopper@example.test' }],
      subject: 'Your Taana code to confirm cash on delivery',
    });
    expect(body.textContent).toContain('482913');
    expect(body.htmlContent).toContain('482913');
  });

  it('reads the sender as an address or "Name <address>", with BREVO_SENDER_NAME first and Taana last', async () => {
    const senderOf = async (sender: string, senderName = '') => {
      Object.assign(settings.brevo, { apiKey: KEY, sender, senderName });
      await sendOtpEmail('shopper@example.test', '482913', 'cod');
      return (JSON.parse(String(fetchSpy.mock.calls.at(-1)![1]?.body)) as { sender: unknown }).sender;
    };
    expect(await senderOf('orders@taana.test')).toEqual({ name: 'Taana', email: 'orders@taana.test' });
    expect(await senderOf('<orders@taana.test>')).toEqual({ name: 'Taana', email: 'orders@taana.test' });
    expect(await senderOf(' "Taana Store"  < orders@taana.test > ')).toEqual({ name: 'Taana Store', email: 'orders@taana.test' });
    expect(await senderOf('Old Name <orders@taana.test>', 'Taana Orders')).toEqual({ name: 'Taana Orders', email: 'orders@taana.test' });
  });

  it('says why Brevo refused, without printing the key or the code', async () => {
    Object.assign(settings.brevo, { apiKey: KEY, sender: 'orders@taana.test' });
    const failure = async (answer: Response) => {
      fetchSpy.mockResolvedValueOnce(answer);
      return String(await sendOtpEmail('shopper@example.test', '482913', 'cod').catch((err: Error) => err));
    };
    const refused = await failure(Response.json({ code: 'unauthorized', message: 'Key not found' }, { status: 401 }));
    expect(refused).toContain('Brevo refused the email (HTTP 401): {"code":"unauthorized","message":"Key not found"}');
    const page = await failure(new Response('<html>Service unavailable</html>', { status: 503 }));
    expect(page).toContain('(HTTP 503): <html>Service unavailable</html>');
    expect(refused + page).not.toMatch(new RegExp(`${KEY}|482913`));
  });

  it('needs a sender address for Brevo', async () => {
    Object.assign(settings.brevo, { apiKey: KEY, sender: '' });
    await expect(sendOtpEmail('shopper@example.test', '482913', 'cod')).rejects.toThrow('BREVO_SENDER_EMAIL');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('gives up on a Brevo call that never answers', async () => {
    Object.assign(settings.brevo, { apiKey: KEY, sender: 'orders@taana.test' });
    settings.mail.timeoutMs = 100;
    fetchSpy.mockImplementation((_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))));
    await expect(sendOtpEmail('shopper@example.test', '482913', 'cod')).rejects.toThrow('Brevo did not answer');
  }, 5_000);

  it('falls back to SMTP without a Brevo key, and gives up on a server that never answers', async () => {
    const smtp = await silentServer();
    Object.assign(settings.brevo, { apiKey: '' });
    Object.assign(settings.smtp, { host: '127.0.0.1', port: smtp.port });
    settings.mail.timeoutMs = 200;
    try {
      await expect(sendOtpEmail('shopper@example.test', '482913', 'cod')).rejects.toThrow();
      expect(smtp.connections()).toBe(1);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      smtp.close();
    }
  }, 5_000);

  it('never throws from an order email: the failure is logged and the order stands', async () => {
    Object.assign(settings.brevo, { apiKey: KEY, sender: 'orders@taana.test' });
    fetchSpy.mockRejectedValue(new TypeError('fetch failed'));
    vi.spyOn(User, 'findById').mockReturnValue({ lean: async () => ({ email: 'shopper@example.test', name: 'Ananya Rao' }) } as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const order = {
      number: 'TA261223-00001',
      status: 'placed',
      items: [],
      shipping: 0,
      total: 1890,
      payment: { method: 'cod', status: 'pending' },
      address: { fullName: 'Ananya Rao', phone: '9823012345', line1: '302 Lotus', line2: '', city: 'Pune', state: 'Maharashtra', pincode: '411045' },
      timeline: [],
      expectedBy: new Date(),
    };
    await expect(sendOrderEmail(order as never, 'placed')).resolves.toBe(false);
    expect(warn.mock.calls.flat().join(' ')).toMatch(/TA261223-00001 failed.*Brevo/);
    fetchSpy.mockResolvedValue(Response.json({ messageId: '<2@brevo>' }, { status: 201 }));
    await expect(sendOrderEmail(order as never, 'placed')).resolves.toBe(true);
  });

  it('names the email service in the setup line, never its key', () => {
    Object.assign(settings.smtp, { host: 'smtp.gmail.com', port: 587, pass: 'app-password' });
    expect(setupSummary('smartfit')).toContain('[setup] Email: SMTP (smtp.gmail.com:587) |');
    Object.assign(settings.brevo, { apiKey: KEY, sender: 'Taana <orders@taana.test>' });
    expect(setupSummary('smartfit')).toContain('[setup] Email: Brevo HTTPS API (sender: Taana <orders@taana.test>) |');
    settings.brevo.sender = '';
    expect(setupSummary('smartfit')).toContain('set BREVO_SENDER_EMAIL');
    expect(setupSummary('smartfit')).not.toMatch(new RegExp(`${KEY}|app-password`));
  });
});
