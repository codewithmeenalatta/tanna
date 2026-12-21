import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useApi, useTitle } from '../../lib/useApi';
import { errorMessage, fieldErrors, patch, post } from '../../lib/api';
import { formatDate, formatINR, formatNumber } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ErrorState, Field, Modal, Spinner } from '../../components/ui';
import { AdminHeader, FilterTabs, ORDER_STATUS_TONE, Pager, Pill, SearchInput, TableShell, td, th, useDebounced } from './adminUi';

const PLANS = ['free', 'pro', 'studio'];

function UserPanel({ userId, onChanged }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useApi(`/admin/users/${userId}`);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState('');

  const update = async (body, key) => {
    setBusy(key);
    try {
      await patch(`/admin/users/${userId}`, body);
      toast.success(t('admin.users.saved'));
      reload();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const adjust = async (e) => {
    e.preventDefault();
    setErrors({});
    setBusy('credits');
    try {
      await post(`/admin/users/${userId}/credits`, { amount: Number(amount), reason: reason.trim() });
      toast.success(t('admin.users.saved'));
      setAmount('');
      setReason('');
      reload();
      onChanged();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading && !data) return <Spinner />;
  const self = me?.id === data._id;
  const c = data.credits;
  const m = data.measurements ?? {};

  return (
    <div className="space-y-6">
      <div>
        <p className="text-taupe">{data.email}</p>
        <p className="text-sm text-taupe">
          {t('admin.users.joinedOn', { date: formatDate(data.createdAt, i18n.language) })}
          {data.phone ? `, ${data.phone}` : ''}
        </p>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <Field id="u-plan" label={t('admin.users.plan')}>
          <select id="u-plan" className="field" value={c.plan} disabled={busy === 'plan'} onChange={(e) => update({ plan: e.target.value }, 'plan')}>
            {PLANS.map((p) => (
              <option key={p} value={p}>
                {t(`plans.names.${p}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="u-role" label={t('admin.users.role')}>
          <select id="u-role" className="field" value={data.role} disabled={self || busy === 'role'} onChange={(e) => update({ role: e.target.value }, 'role')}>
            <option value="user">{t('admin.users.roles.user')}</option>
            <option value="admin">{t('admin.users.roles.admin')}</option>
          </select>
        </Field>
        <div>
          <span className="label">{t('admin.users.account')}</span>
          <label className="flex min-h-11 items-center gap-2 text-[15px]">
            <input
              type="checkbox"
              className="size-4 accent-jade"
              checked={data.isActive}
              disabled={self || busy === 'active'}
              onChange={(e) => update({ isActive: e.target.checked }, 'active')}
            />
            {t('admin.users.activeLabel')}
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-line bg-paper p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-medium">{t('admin.users.adjust')}</h3>
          <p className="text-sm text-taupe">{t('admin.users.creditSummary', { remaining: c.remaining, allowance: c.allowance, bonus: c.bonus })}</p>
        </div>
        <form onSubmit={adjust} className="mt-3 grid gap-3 sm:grid-cols-[140px_minmax(0,1fr)_auto] sm:items-end">
          <Field id="u-amount" label={t('admin.users.amount')} error={errors.amount}>
            <input id="u-amount" type="number" inputMode="numeric" className="field" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field id="u-reason" label={t('admin.users.reason')} error={errors.reason}>
            <input id="u-reason" className="field" value={reason} maxLength={160} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <button type="submit" disabled={busy === 'credits' || !amount} className="btn btn-primary">
            {busy === 'credits' ? t('admin.common.saving') : t('admin.users.apply')}
          </button>
        </form>
        <p className="mt-2 text-sm text-taupe">{t('admin.users.amountHint')}</p>
      </section>

      <section>
        <h3 className="mb-2 text-[15px] font-medium">{t('admin.users.history')}</h3>
        {data.history.length ? (
          <ul className="max-h-56 divide-y divide-line overflow-auto text-sm">
            {data.history.map((h) => (
              <li key={h._id} className="flex items-baseline gap-3 py-2">
                <span className={`w-12 shrink-0 text-right font-medium tabular-nums ${h.amount < 0 ? 'text-sindoor' : 'text-jade'}`}>
                  {h.amount > 0 ? `+${h.amount}` : h.amount}
                </span>
                <span className="min-w-0 flex-1">{h.reason}</span>
                <span className="shrink-0 text-taupe">{formatDate(h.createdAt, i18n.language)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-taupe">{t('admin.common.none')}</p>
        )}
      </section>

      <div className="grid gap-6 sm:grid-cols-2">
        <section>
          <h3 className="mb-2 text-[15px] font-medium">{t('admin.users.recentOrders')}</h3>
          {data.orders.length ? (
            <ul className="space-y-2 text-sm">
              {data.orders.map((o) => (
                <li key={o._id} className="flex items-center justify-between gap-2">
                  <span>{o.number}</span>
                  <Pill tone={ORDER_STATUS_TONE[o.status]}>{t(`orders.status.${o.status}`)}</Pill>
                  <span className="tabular-nums">{formatINR(o.total)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-taupe">{t('admin.common.none')}</p>
          )}
        </section>
        <section>
          <h3 className="mb-2 text-[15px] font-medium">{t('admin.users.measurements')}</h3>
          {m.heightCm || m.bustCm ? (
            <dl className="grid grid-cols-2 gap-1 text-sm">
              <dt className="text-taupe">{t('admin.users.height')}</dt>
              <dd>{m.heightCm ? `${m.heightCm} cm` : ''}</dd>
              <dt className="text-taupe">{t('admin.users.bwh')}</dt>
              <dd>{[m.bustCm, m.waistCm, m.hipCm].filter(Boolean).join(' / ')}</dd>
              <dt className="text-taupe">{t('account.usualSize')}</dt>
              <dd>{m.suggestedSize ?? ''}</dd>
            </dl>
          ) : (
            <p className="text-sm text-taupe">{t('account.sizeUnknown')}</p>
          )}
        </section>
      </div>
    </div>
  );
}

export default function Users() {
  const { t, i18n } = useTranslation();
  useTitle(t('admin.users.title'));
  const [params, setParams] = useSearchParams();
  const plan = params.get('plan') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [open, setOpen] = useState(null);
  const { data, error, loading, reload } = useApi('/admin/users', { plan: plan || undefined, q: query || undefined, page, limit: 20 });

  const set = (key, value) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    });

  return (
    <div>
      <AdminHeader title={t('admin.users.title')} intro={t('admin.users.intro')}>
        <SearchInput value={q} onChange={setQ} label={t('admin.common.search')} placeholder={t('admin.users.searchPlaceholder')} />
      </AdminHeader>
      <div className="mb-4">
        <FilterTabs
          label={t('admin.users.plan')}
          value={plan}
          onChange={(v) => set('plan', v)}
          options={['', ...PLANS].map((p) => ({ value: p, label: p ? t(`plans.names.${p}`) : t('admin.common.all') }))}
        />
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Spinner />
      ) : !data.items.length ? (
        <p className="rounded-xl border border-dashed border-line px-6 py-12 text-center text-taupe">{t('admin.common.none')}</p>
      ) : (
        <>
          <TableShell label={t('admin.users.title')}>
            <thead>
              <tr>
                <th className={th}>{t('admin.users.customer')}</th>
                <th className={th}>{t('admin.users.plan')}</th>
                <th className={`${th} text-right`}>{t('admin.users.credits')}</th>
                <th className={`${th} text-right`}>{t('admin.users.photoTryOns')}</th>
                <th className={`${th} text-right`}>{t('admin.users.orders')}</th>
                <th className={`${th} text-right`}>{t('admin.users.spent')}</th>
                <th className={th}>{t('admin.users.joined')}</th>
              </tr>
            </thead>
            <tbody className={loading ? 'opacity-60' : ''}>
              {data.items.map((u) => (
                <tr key={u._id} className="hover:bg-paper">
                  <td className={td}>
                    <button type="button" onClick={() => setOpen(u)} className="text-left font-medium text-jade hover:underline">
                      {u.name}
                    </button>
                    <p className="text-xs text-taupe">
                      {u.email}
                      {u.role === 'admin' ? `, ${t('admin.users.roles.admin').toLowerCase()}` : ''}
                      {!u.isActive ? `, ${t('admin.users.inactive').toLowerCase()}` : ''}
                    </p>
                  </td>
                  <td className={td}>
                    <Pill tone={u.credits.plan === 'free' ? 'neutral' : 'jade'}>{t(`plans.names.${u.credits.plan}`)}</Pill>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>
                    {formatNumber(u.credits.remaining)} <span className="text-taupe">/ {formatNumber(u.credits.allowance + u.credits.bonus)}</span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{formatNumber(u.photoTryOns)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatNumber(u.orders)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatINR(u.spent)}</td>
                  <td className={`${td} whitespace-nowrap text-taupe`}>{formatDate(u.createdAt, i18n.language)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <Pager page={data.page} pages={data.pages} onChange={(p) => set('page', String(p))} />
        </>
      )}

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.name ?? ''} wide>
        {open && <UserPanel userId={open._id} onChanged={reload} />}
      </Modal>
    </div>
  );
}
