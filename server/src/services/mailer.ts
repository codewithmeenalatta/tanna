import nodemailer from 'nodemailer';
import { env } from '../config/env';
import type { OtpPurpose } from '../models/User';
import { ApiError } from '../utils/ApiError';

const transport = env.smtp.host
  ? nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    })
  : null;

const SUBJECTS: Record<OtpPurpose, string> = {
  verify: 'Your Taana sign-up code',
  reset: 'Your Taana password reset code',
};

/** Emails a 6-digit code. Without SMTP, development prints it to the console; production refuses. */
export async function sendOtpEmail(to: string, code: string, purpose: OtpPurpose): Promise<void> {
  const text = `Your code is ${code}. It works for 10 minutes. If you did not ask for it, you can ignore this email.`;
  if (transport) {
    await transport.sendMail({ from: `"Taana" <${env.smtp.user || `no-reply@${env.smtp.host}`}>`, to, subject: SUBJECTS[purpose], text });
    return;
  }
  if (env.isProduction) throw new ApiError(503, 'Email is not set up on this server yet, so no code could be sent.');
  console.log(`\n[mail] ${SUBJECTS[purpose]} for ${to}: ${code}  (SMTP is not set, so the code is shown here)\n`);
}
