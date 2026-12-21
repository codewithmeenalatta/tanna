import type { Request, Response } from 'express';
import type { z } from 'zod';
import { PLANS, PLAN_KEYS } from '../config/plans';
import { currentUser } from '../middlewares/auth';
import { logCredit, refreshCreditPeriod, creditSummary } from '../services/credits';
import { userView } from '../services/views';
import { ApiError } from '../utils/ApiError';
import { ok } from '../utils/respond';
import type { upgradeSchema } from '../validators/schemas';

export async function listPlans(_req: Request, res: Response) {
  return ok(res, PLAN_KEYS.map((key) => PLANS[key]));
}

export async function mySubscription(req: Request, res: Response) {
  const user = await refreshCreditPeriod(currentUser(req));
  return ok(res, creditSummary(user));
}

function addMonth(from: Date): Date {
  const d = new Date(from);
  d.setMonth(d.getMonth() + 1);
  return d;
}

/**
 * Switches plan. Paid plans start a fresh monthly period at once (payment is simulated in this
 * build). Choosing Free cancels the paid plan, which keeps working until the period ends.
 */
export async function changePlan(req: Request, res: Response) {
  const user = await refreshCreditPeriod(currentUser(req));
  const body = req.body as z.infer<typeof upgradeSchema>;
  const current = user.subscription.plan;

  if (body.plan === 'free') {
    if (current === 'free') throw ApiError.badRequest('You are already on the Free plan.');
    user.subscription.status = 'cancelled';
    await user.save();
    return ok(res, userView(user), 200, `${PLANS[current].name} is cancelled. It stays active until ${user.credits.periodEnd.toDateString()}.`);
  }

  if (body.plan === current && user.subscription.status === 'active') {
    throw ApiError.badRequest(`You are already on ${PLANS[current].name}.`);
  }

  const plan = PLANS[body.plan];
  const now = new Date();
  user.subscription.plan = body.plan;
  user.subscription.status = 'active';
  user.subscription.startedAt = now;
  user.subscription.renewsAt = addMonth(now);
  user.credits.allowance = plan.tryOnCredits;
  user.credits.used = 0;
  user.credits.periodStart = now;
  user.credits.periodEnd = addMonth(now);
  await user.save();
  await logCredit({ user: user._id, kind: 'grant', amount: plan.tryOnCredits, reason: `${plan.name} plan started (test payment)` });
  return ok(res, userView(user), 200, `You're on ${plan.name}. ${plan.tryOnCredits} photo try-ons are ready.`);
}
