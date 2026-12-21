import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import AddressForm, { AddressText } from '../../components/AddressForm';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { del, errorMessage, fieldErrors, post, put } from '../../lib/api';
import { useTitle } from '../../lib/useApi';

export default function Addresses() {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState(null); // address id, 'new' or null
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  useTitle(t('account.addresses'));

  const run = async (fn, successKey = 'toast.addressSaved') => {
    setBusy(true);
    setErrors({});
    try {
      const res = await fn();
      setUser(res.data);
      toast.success(t(successKey));
      setEditing(null);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const addresses = user.addresses ?? [];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl sm:text-4xl">{t('account.addresses')}</h1>
        {editing !== 'new' && addresses.length < 8 ? (
          <button type="button" className="btn btn-outline" onClick={() => setEditing('new')}>
            <Plus className="size-4" aria-hidden />
            {t('checkout.addAddress')}
          </button>
        ) : null}
      </div>

      {editing === 'new' ? (
        <div className="mt-6 rounded-2xl border border-line bg-ivory p-6">
          <AddressForm
            idPrefix="new"
            initial={{ fullName: user.name, phone: user.phone ?? '', isDefault: addresses.length === 0 }}
            errors={errors}
            busy={busy}
            submitLabel={t('common.save')}
            onCancel={() => setEditing(null)}
            onSubmit={(form) => run(() => post('/account/addresses', form))}
          />
        </div>
      ) : null}

      {addresses.length === 0 && editing !== 'new' ? <p className="mt-6 text-taupe">{t('account.noAddresses')}</p> : null}

      <ul className="mt-6 grid gap-4 md:grid-cols-2">
        {addresses.map((a) =>
          editing === a._id ? (
            <li key={a._id} className="rounded-2xl border border-jade bg-ivory p-6 md:col-span-2">
              <AddressForm
                idPrefix={`e-${a._id}`}
                initial={a}
                errors={errors}
                busy={busy}
                submitLabel={t('common.save')}
                onCancel={() => setEditing(null)}
                onSubmit={(form) => run(() => put(`/account/addresses/${a._id}`, form))}
              />
            </li>
          ) : (
            <li key={a._id} className="flex flex-col rounded-2xl border border-line p-5">
              <p className="mb-2 text-sm text-taupe">
                {a.label === 'Work' ? t('checkout.labelWork') : t('checkout.labelHome')}
                {a.isDefault ? <span className="ml-2 rounded-full bg-jade-tint px-2 py-0.5 text-xs text-jade">{t('checkout.default')}</span> : null}
              </p>
              <AddressText address={a} />
              <div className="mt-auto flex flex-wrap gap-x-4 pt-4 text-sm">
                <button type="button" className="min-h-9 text-ink underline-offset-4 hover:underline" onClick={() => setEditing(a._id)}>
                  {t('common.edit')}
                </button>
                {!a.isDefault ? (
                  <button type="button" className="min-h-9 text-ink underline-offset-4 hover:underline" disabled={busy} onClick={() => run(() => put(`/account/addresses/${a._id}`, { ...a, isDefault: true }))}>
                    {t('account.makeDefault')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="min-h-9 text-sindoor underline-offset-4 hover:underline"
                  disabled={busy}
                  onClick={() => window.confirm(t('account.deleteAddressConfirm')) && run(() => del(`/account/addresses/${a._id}`), 'toast.addressRemoved')}
                >
                  {t('common.delete')}
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
