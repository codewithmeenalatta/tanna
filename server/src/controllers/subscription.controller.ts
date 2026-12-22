import type { Request, Response } from 'express';
import type { z } from 'zod';
import { PLANS, PLAN_KEYS } from '../config/plans';
import { currentUser } from '../middlewares/auth';
import { creditSummary, refreshCreditPeriod, startPlan } from '../services/credits';
import { onlinePaymentsSimulated, openPayment } from '../services/payments';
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

/**
 * Switches plan. A paid plan starts only after Razorpay confirms the payment (settlePayment); without
 * Razorpay keys, development and tests simulate it. Choosing Free cancels the paid plan, which keeps
 * working until the period ends.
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
  if (onlinePaymentsSimulated()) {
    await startPlan(user, body.plan, 'test payment');
    return ok(res, userView(user), 200, `You're on ${plan.name}. ${plan.tryOnCredits} photo try-ons are ready.`);
  }
  // The amount comes from the plan table, never from the browser.
  const checkout = await openPayment({ user: user._id, purpose: 'plan', order: null, plan: body.plan, amount: plan.priceMonthly * 100 });
  return ok(res, { ...userView(user), checkout }, 200, `Complete the payment to start ${plan.name}.`);
}
