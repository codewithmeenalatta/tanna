import { useTranslation } from 'react-i18next';
import PlanCards from '../../components/Plans';
import { Spinner } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatDateTime } from '../../lib/format';
import { useApi, useTitle } from '../../lib/useApi';

/** Remaining photo try-ons as a bar, with bonus credits and the period end. */
export function CreditMeter({ credits }) {
  const { t, i18n } = useTranslation();
  const total = credits.allowance + credits.bonus;
  const share = total > 0 ? Math.min(1, credits.remaining / total) : 0;
  return (
    <div className="mt-3">
      <p className="text-[15px]">
        <span className="font-display text-3xl">{credits.remaining}</span>{' '}
        <span className="text-taupe">{t('plans.summary.remaining', { remaining: credits.remaining, total })}</span>
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-sand" role="meter" aria-valuemin={0} aria-valuemax={total} aria-valuenow={credits.remaining} aria-label={t('account.statCredits')}>
        <div className="h-full rounded-full bg-jade transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
      </div>
      <p className="mt-2 text-sm text-taupe">
        {credits.status === 'cancelled'
          ? t('plans.summary.cancelled', { date: formatDate(credits.renewsAt, i18n.language) })
          : t('plans.summary.period', { date: formatDate(credits.periodEnd, i18n.language) })}
        {credits.bonus > 0 ? `. ${t('plans.summary.bonus', { count: credits.bonus })}` : ''}
      </p>
    </div>
  );
}

export default function Plan() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  useTitle(t('plans.summary.title'));
  // Re-fetch whenever the plan changes so the history shows the new grant.
  const { data } = useApi('/account/credits', { plan: user.credits?.plan });

  return (
    <div>
      <h1 className="font-display text-3xl sm:text-4xl">{t('plans.summary.title')}</h1>
      <section className="mt-6 rounded-2xl border border-line p-6" aria-label={t(`plans.names.${user.credits.plan}`)}>
        <p className="font-display text-xl">{t(`plans.names.${user.credits.plan}`)}</p>
        <CreditMeter credits={data?.summary ?? user.credits} />
      </section>

      <div className="mt-10">
        <PlanCards compact />
      </div>

      <section className="mt-12" aria-labelledby="history-title">
        <h2 id="history-title" className="font-display text-2xl">
          {t('plans.summary.history')}
        </h2>
        {!data ? (
          <Spinner />
        ) : data.history.length === 0 ? (
          <p className="mt-4 text-taupe">{t('plans.summary.noHistory')}</p>
        ) : (
          <div className="relative mt-4 overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-[15px]">
              <tbody>
                {data.history.map((row) => (
                  <tr key={row._id} className="border-b border-line">
                    <td className="py-3 pr-4 text-sm text-taupe">{formatDateTime(row.createdAt, i18n.language)}</td>
                    <td className="py-3 pr-4">
                      {t(`plans.kind.${row.kind}`)}
                      {row.reason ? <span className="block text-sm text-taupe">{row.reason}</span> : null}
                    </td>
                    <td className={`py-3 text-right tabular-nums ${row.amount < 0 ? 'text-sindoor' : 'text-jade'}`}>{row.amount > 0 ? `+${row.amount}` : row.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
