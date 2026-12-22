import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { AuthShell, PasswordInput, safeNext } from '../components/AuthShell';
import { Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage, fieldErrors } from '../lib/api';
import { useTitle } from '../lib/useApi';

export default function Login() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle(t('nav.signIn'));

  if (user && !busy) return <Navigate to={next} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage('');
    try {
      const res = await login(form.email, form.password);
      toast.success(t('toast.welcomeBack', { name: res.data.name.split(' ')[0] }));
      navigate(next, { replace: true });
    } catch (err) {
      setErrors(fieldErrors(err));
      setMessage(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('auth.signInTitle')} body={t('auth.signInBody')}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        {message ? (
          <p role="alert" className="rounded-lg bg-sindoor-tint px-4 py-3 text-sm text-sindoor">
            {message}
          </p>
        ) : null}
        <Field id="email" label={t('auth.email')} error={errors.email?.[0]}>
          <input
            id="email"
            type="email"
            className="field"
            autoComplete="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            required
            aria-invalid={Boolean(errors.email)}
          />
        </Field>
        <PasswordInput
          id="password"
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
          error={errors.password?.[0]}
          autoComplete="current-password"
        />
        <p className="-mt-2 text-right text-sm">
          <Link to="/forgot-password" className="link inline-flex min-h-11 items-center text-taupe hover:text-ink">
            {t('reset.forgotLink')}
          </Link>
        </p>
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>
          {busy ? t('auth.signingIn') : t('auth.signIn')}
        </button>
      </form>
      <p className="mt-6 text-[15px] text-taupe">
        {t('auth.noAccount')}{' '}
        <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="link text-ink">
          {t('auth.createOne')}
        </Link>
      </p>
      <p className="mt-8 border-t border-line pt-5 text-sm text-taupe">{t('auth.demoHint')}</p>
    </AuthShell>
  );
}
