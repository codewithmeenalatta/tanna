import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PasswordInput } from '../../components/AuthShell';
import LanguageSwitch from '../../components/LanguageSwitch';
import { SizeChart } from '../../components/SizeFinder';
import { Field } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage, fieldErrors, patch, post, put } from '../../lib/api';
import { useTitle } from '../../lib/useApi';

function Section({ id, title, intro, children }) {
  return (
    <section aria-labelledby={id} className="border-b border-line py-8 first:pt-0 last:border-b-0">
      <h2 id={id} className="font-display text-2xl">
        {title}
      </h2>
      {intro ? <p className="mt-1 max-w-prose text-taupe">{intro}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function useForm(initial) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return { form, setForm, set, errors, setErrors, busy, setBusy };
}

export default function Profile() {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const toast = useToast();
  useTitle(t('account.profile'));

  const personal = useForm({ name: user.name, phone: user.phone ?? '' });
  const m = user.measurements ?? {};
  const body = useForm({
    heightCm: m.heightCm ?? '',
    weightKg: m.weightKg ?? '',
    bustCm: m.bustCm ?? '',
    waistCm: m.waistCm ?? '',
    hipCm: m.hipCm ?? '',
    fitPreference: m.fitPreference ?? 'regular',
  });
  const pw = useForm({ currentPassword: '', newPassword: '' });

  const save = (state, send, successKey, after) => async (e) => {
    e.preventDefault();
    state.setBusy(true);
    state.setErrors({});
    try {
      const res = await send();
      if (res.data) setUser(res.data);
      toast.success(t(successKey));
      after?.();
    } catch (err) {
      state.setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      state.setBusy(false);
    }
  };

  const num = (state, key, labelKey) => (
    <Field id={`m-${key}`} label={t(labelKey)} error={state.errors[key]?.[0]} optional>
      <input id={`m-${key}`} type="number" inputMode="decimal" className="field" value={state.form[key]} onChange={state.set(key)} aria-invalid={Boolean(state.errors[key])} />
    </Field>
  );

  return (
    <div>
      <h1 className="mb-8 font-display text-3xl sm:text-4xl">{t('account.profile')}</h1>

      <Section id="personal" title={t('account.personal')}>
        <form onSubmit={save(personal, () => patch('/account/profile', personal.form), 'toast.saved')} className="grid max-w-xl gap-4" noValidate>
          <Field id="p-name" label={t('account.name')} error={personal.errors.name?.[0]}>
            <input id="p-name" className="field" autoComplete="name" value={personal.form.name} onChange={personal.set('name')} required />
          </Field>
          <Field id="p-email" label={t('account.email')}>
            <input id="p-email" className="field bg-sand/50 text-taupe" value={user.email} readOnly />
          </Field>
          <Field id="p-phone" label={t('account.phone')} error={personal.errors.phone?.[0]} optional>
            <input id="p-phone" className="field" inputMode="tel" autoComplete="tel-national" value={personal.form.phone} onChange={personal.set('phone')} />
          </Field>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium">{t('account.language')}</span>
            <LanguageSwitch />
          </div>
          <button type="submit" className="btn btn-primary justify-self-start" disabled={personal.busy}>
            {personal.busy ? t('common.saving') : t('common.save')}
          </button>
        </form>
      </Section>

      <Section id="measure" title={t('account.measurements')} intro={t('account.measurementsHint')}>
        <div className="grid gap-8 xl:grid-cols-[1fr_1fr]">
          <form onSubmit={save(body, () => put('/account/measurements', body.form), 'toast.measurementsSaved')} className="space-y-4" noValidate>
            <div className="grid grid-cols-2 gap-3">
              {num(body, 'heightCm', 'sizeFinder.height')}
              {num(body, 'weightKg', 'sizeFinder.weight')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {num(body, 'bustCm', 'sizeFinder.bust')}
              {num(body, 'waistCm', 'sizeFinder.waist')}
              {num(body, 'hipCm', 'sizeFinder.hip')}
            </div>
            <fieldset>
              <legend className="label">{t('sizeFinder.fitPref')}</legend>
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['slim', 'sizeFinder.fitSlim'],
                  ['regular', 'sizeFinder.fitRegular'],
                  ['relaxed', 'sizeFinder.fitRelaxed'],
                ].map(([value, key]) => (
                  <label
                    key={value}
                    className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 text-center text-sm ${
                      body.form.fitPreference === value ? 'border-jade bg-jade-tint text-jade' : 'border-line hover:border-ink/40'
                    }`}
                  >
                    <input type="radio" name="fit" value={value} className="sr-only" checked={body.form.fitPreference === value} onChange={body.set('fitPreference')} />
                    {t(key)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-4">
              <button type="submit" className="btn btn-primary" disabled={body.busy}>
                {body.busy ? t('common.saving') : t('common.save')}
              </button>
              {user.measurements?.suggestedSize ? (
                <p className="text-[15px]">
                  {t('account.usualSize')}: <strong className="font-medium">{user.measurements.suggestedSize}</strong>
                </p>
              ) : null}
            </div>
          </form>
          <SizeChart highlight={user.measurements?.suggestedSize} />
        </div>
      </Section>

      <Section id="pw" title={t('account.password')}>
        <form
          onSubmit={save(pw, () => post('/account/password', pw.form), 'toast.passwordChanged', () => pw.setForm({ currentPassword: '', newPassword: '' }))}
          className="grid max-w-xl gap-4"
          noValidate
        >
          <PasswordInput
            id="pw-current"
            label={t('account.currentPassword')}
            value={pw.form.currentPassword}
            onChange={pw.set('currentPassword')}
            error={pw.errors.currentPassword?.[0]}
            autoComplete="current-password"
          />
          <PasswordInput
            id="pw-new"
            label={t('account.newPassword')}
            value={pw.form.newPassword}
            onChange={pw.set('newPassword')}
            error={pw.errors.newPassword?.[0]}
            hint={t('auth.passwordHint')}
            autoComplete="new-password"
          />
          <button type="submit" className="btn btn-outline justify-self-start" disabled={pw.busy}>
            {t('account.updatePassword')}
          </button>
        </form>
      </Section>
    </div>
  );
}
