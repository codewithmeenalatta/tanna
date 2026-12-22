import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage, post } from '../lib/api';
import { formatDate, formatINR, formatNumber } from '../lib/format';
import { payOnline } from '../lib/razorpay';
import { useApi } from '../lib/useApi';
import { Modal, Spinner } from './ui';

/** The three plans side by side, with an upgrade/downgrade flow (Razorpay, or simulated without keys). */
export default function PlanCards({ compact = false }) {
  const { t, i18n } = useTranslation();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const { data: plans } = useApi('/plans');
  const [choice, setChoice] = useState(null);
  const [method, setMethod] = useState('upi');
  const [busy, setBusy] = useState(false);

  if (!plans) return <Spinner />;
  const current = user?.credits?.plan;
  const cancelled = user?.credits?.status === 'cancelled';

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await post('/subscription/change', { plan: choice.key, paymentMethod: method });
      if (res.data.checkout) {
        // The plan starts only after the server verifies the Razorpay payment.
        const paid = await payOnline(res.data.checkout, { description: t('pay.planDescription', { name: t(`plans.names.${choice.key}`) }), user, method });
        if (!paid) return;
        setUser(paid.data.user);
      } else {
        setUser(res.data);
      }
      toast.success(
        choice.key === 'free'
          ? t('toast.planCancelled', { name: t(`plans.names.${current}`), date: formatDate(res.data.credits.renewsAt, i18n.language) })
          : t('toast.planChanged', { name: t(`plans.names.${choice.key}`) }),
      );
      setChoice(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={`grid gap-5 ${compact ? 'xl:grid-cols-3' : 'md:grid-cols-3'}`}>
        {plans.map((plan) => {
          const isCurrent = current === plan.key;
          const highlight = plan.key === 'pro';
          return (
            <article
              key={plan.key}
              className={`flex flex-col rounded-2xl border p-6 sm:p-7 ${highlight ? 'border-jade bg-ivory shadow-[0_20px_40px_-28px_rgba(31,90,71,0.6)]' : 'border-line bg-ivory/60'}`}
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-2xl">{t(`plans.names.${plan.key}`)}</h3>
                {isCurrent ? <span className="rounded-full bg-jade px-3 py-1 text-xs font-medium text-ivory">{t('plans.current')}</span> : null}
              </div>
              <p className="mt-4">
                <span className="font-display text-4xl">{formatINR(plan.priceMonthly)}</span>
                <span className="text-taupe">{t('plans.perMonth')}</span>
              </p>
              <p className="mt-2 text-[15px] font-medium text-jade">{t('plans.credits', { count: formatNumber(plan.tryOnCredits) })}</p>
              <ul className="mt-5 space-y-2.5 border-t border-line pt-5 text-[15px]">
                {plan.perks.map((perk) => (
                  <li key={perk} className="flex gap-2.5">
                    <Check className="mt-1 size-4 shrink-0 text-jade" aria-hidden />
                    {t(`plans.perks.${perk}`)}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-7">
                {!user ? (
                  <Link to="/login?next=/pricing" className={`btn w-full ${highlight ? 'btn-primary' : 'btn-outline'}`}>
                    {t('plans.signInFirst')}
                  </Link>
                ) : isCurrent ? (
                  <p className="text-center text-sm text-taupe">
                    {cancelled ? t('plans.endsOn', { date: formatDate(user.credits.renewsAt, i18n.language) }) : plan.priceMonthly ? t('plans.renews', { date: formatDate(user.credits.renewsAt, i18n.language) }) : '\u00a0'}
                  </p>
                ) : (
                  <button type="button" className={`btn w-full ${highlight ? 'btn-primary' : 'btn-outline'}`} onClick={() => setChoice(plan)}>
                    {plan.key === 'free' ? t('plans.downgrade') : t('plans.choose', { name: t(`plans.names.${plan.key}`) })}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <Modal open={Boolean(choice)} onClose={() => !busy && setChoice(null)} title={choice ? t('plans.confirmTitle', { name: t(`plans.names.${choice.key}`) }) : ''}>
        {choice ? (
          <div className="space-y-5">
            {choice.key === 'free' ? (
              <p className="text-[15px] text-taupe">{t('plans.confirmCancel', { date: formatDate(user?.credits?.periodEnd, i18n.language) })}</p>
            ) : (
              <>
                <p className="text-[15px] text-taupe">{t('plans.confirmBody', { price: formatINR(choice.priceMonthly) })}</p>
                <fieldset>
                  <legend className="label">{t('checkout.payment')}</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {['upi', 'card'].map((m) => (
                      <label
                        key={m}
                        className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-[15px] ${method === m ? 'border-jade bg-jade-tint text-jade' : 'border-line'}`}
                      >
                        <input type="radio" name="plan-method" className="sr-only" checked={method === m} onChange={() => setMethod(m)} />
                        {t(`checkout.${m}`)}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-sm text-taupe">{t(`checkout.${method}Hint`)}</p>
                </fieldset>
              </>
            )}
            <div className="flex gap-3">
              <button type="button" className="btn btn-primary flex-1" onClick={confirm} disabled={busy}>
                {busy ? t('common.saving') : t('plans.confirm')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setChoice(null)} disabled={busy}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
