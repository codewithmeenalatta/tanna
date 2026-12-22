import type { Types } from 'mongoose';
import { PLANS, type PlanKey } from '../config/plans';
import { CreditTxn } from '../models/misc';
import { User, type UserDocument } from '../models/User';

function addMonth(from: Date): Date {
  const d = new Date(from);
  d.setMonth(d.getMonth() + 1);
  return d;
}

/**
 * Starts a new monthly period when the current one is over (no cron needed: it runs whenever
 * the user is loaded for something credit-related). Cancelled paid plans drop to Free at renewal.
 */
export async function refreshCreditPeriod(user: UserDocument): Promise<UserDocument> {
  const now = new Date();
  if (now < user.credits.periodEnd) return user;

  if (user.subscription.status === 'cancelled' && now >= user.subscription.renewsAt) {
    user.subscription.plan = 'free';
    user.subscription.status = 'active';
  }
  const plan = PLANS[user.subscription.plan];
  user.credits.allowance = plan.tryOnCredits;
  user.credits.used = 0;
  user.credits.periodStart = now;
  user.credits.periodEnd = addMonth(now);
  if (user.subscription.status === 'active') user.subscription.renewsAt = user.credits.periodEnd;
  await user.save();
  await CreditTxn.create({ user: user._id, kind: 'reset', amount: plan.tryOnCredits, reason: `New ${plan.name} period` });
  return user;
}

export interface CreditSummary {
  plan: UserDocument['subscription']['plan'];
  planName: string;
  status: UserDocument['subscription']['status'];
  allowance: number;
  used: number;
  bonus: number;
  remaining: number;
  periodStart: Date;
  periodEnd: Date;
  renewsAt: Date;
}

export function creditSummary(user: UserDocument): CreditSummary {
  const { allowance, used, bonus, periodStart, periodEnd } = user.credits;
  return {
    plan: user.subscription.plan,
    planName: PLANS[user.subscription.plan].name,
    status: user.subscription.status,
    allowance,
    used,
    bonus,
    remaining: Math.max(0, allowance - used) + bonus,
    periodStart,
    periodEnd,
    renewsAt: user.subscription.renewsAt,
  };
}

export type CreditSource = 'allowance' | 'bonus';

/** Atomically takes one credit (monthly allowance first, then bonus). Returns null when none are left. */
export async function reserveCredit(userId: Types.ObjectId): Promise<CreditSource | null> {
  const fromAllowance = await User.updateOne(
    { _id: userId, $expr: { $lt: ['$credits.used', '$credits.allowance'] } },
    { $inc: { 'credits.used': 1 } },
  );
  if (fromAllowance.modifiedCount === 1) return 'allowance';
  const fromBonus = await User.updateOne({ _id: userId, 'credits.bonus': { $gt: 0 } }, { $inc: { 'credits.bonus': -1 } });
  return fromBonus.modifiedCount === 1 ? 'bonus' : null;
}

export async function releaseCredit(userId: Types.ObjectId, source: CreditSource): Promise<void> {
  if (source === 'allowance') {
    await User.updateOne({ _id: userId, 'credits.used': { $gt: 0 } }, { $inc: { 'credits.used': -1 } });
  } else {
    await User.updateOne({ _id: userId }, { $inc: { 'credits.bonus': 1 } });
  }
}

export async function logCredit(entry: {
  user: Types.ObjectId;
  kind: 'grant' | 'use' | 'refund' | 'adjust' | 'reset';
  amount: number;
  reason: string;
  look?: Types.ObjectId | null;
  by?: Types.ObjectId | null;
}): Promise<void> {
  await CreditTxn.create({ look: null, by: null, ...entry });
}

/** Starts a paid plan with a fresh monthly period and its credits. Only after a verified (or simulated) payment. */
export async function startPlan(user: UserDocument, key: PlanKey, paidWith: string): Promise<void> {
  const plan = PLANS[key];
  const now = new Date();
  user.subscription.plan = key;
  user.subscription.status = 'active';
  user.subscription.startedAt = now;
  user.subscription.renewsAt = addMonth(now);
  user.credits.allowance = plan.tryOnCredits;
  user.credits.used = 0;
  user.credits.periodStart = now;
  user.credits.periodEnd = addMonth(now);
  await user.save();
  await logCredit({ user: user._id, kind: 'grant', amount: plan.tryOnCredits, reason: `${plan.name} plan started (${paidWith})` });
}
