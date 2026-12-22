import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { AuthShell, PasswordInput, safeNext } from '../components/AuthShell';
import { Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage, fieldErrors } from '../lib/api';
import { useTitle } from '../lib/useApi';

export default function Register() {
  const { t } = useTranslation();
  const { user, register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle(t('auth.register'));

  if (user && !busy) return <Navigate to={next} replace />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage('');
    try {
      await register(form);
      toast.success(t('toast.accountReady'));
      navigate(`/verify-email?next=${encodeURIComponent(next)}`, { replace: true });
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      if (!Object.keys(fe).length) setMessage(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('auth.registerTitle')} body={t('auth.registerBody')}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        {message ? (
          <p role="alert" className="rounded-lg bg-sindoor-tint px-4 py-3 text-sm text-sindoor">
            {message}
          </p>
        ) : null}
        <Field id="name" label={t('auth.name')} error={errors.name?.[0]}>
          <input id="name" className="field" autoComplete="name" value={form.name} onChange={set('name')} required aria-invalid={Boolean(errors.name)} />
        </Field>
        <Field id="email" label={t('auth.email')} error={errors.email?.[0]}>
          <input id="email" type="email" className="field" autoComplete="email" value={form.email} onChange={set('email')} required aria-invalid={Boolean(errors.email)} />
        </Field>
        <PasswordInput id="password" value={form.password} onChange={set('password')} error={errors.password?.[0]} hint={t('auth.passwordHint')} autoComplete="new-password" />
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>
          {busy ? t('auth.registering') : t('auth.register')}
        </button>
      </form>
      <p className="mt-6 text-[15px] text-taupe">
        {t('auth.haveAccount')}{' '}
        <Link to={`/login${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="link text-ink">
          {t('auth.signInInstead')}
        </Link>
      </p>
    </AuthShell>
  );
}
