import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { AuthShell, PasswordInput } from '../components/AuthShell';
import { Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage, fieldErrors, post } from '../lib/api';
import { useTitle } from '../lib/useApi';
import { CodeInput } from './VerifyEmail';

const first = (v) => (Array.isArray(v) ? v[0] : v);

/** Two steps: ask for a code by email, then set a new password with it (and get signed in). */
export default function ForgotPassword() {
  const { t } = useTranslation();
  const { setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [step, setStep] = useState('email');
  const [form, setForm] = useState({ email: '', code: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle(t('reset.title'));

  const run = async (e, action) => {
    e?.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage('');
    try {
      await action();
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (e) =>
    run(e, async () => {
      await post('/auth/password/forgot', { email: form.email });
      setStep('reset');
      toast.success(t('reset.sent'));
    });

  const reset = (e) =>
    run(e, async () => {
      const res = await post('/auth/password/reset', form);
      setUser(res.data);
      toast.success(t('reset.done'));
      navigate('/account', { replace: true });
    });

  return (
    <AuthShell title={t('reset.title')} body={step === 'email' ? t('reset.body') : t('reset.codeBody', { email: form.email })}>
      <form onSubmit={step === 'email' ? sendCode : reset} className="space-y-5" noValidate>
        {message ? (
          <p role="alert" className="rounded-lg bg-sindoor-tint px-4 py-3 text-sm text-sindoor">
            {message}
          </p>
        ) : null}
        {step === 'email' ? (
          <Field id="email" label={t('auth.email')} error={first(errors.email)}>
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
        ) : (
          <>
            <Field id="code" label={t('verify.code')} hint={t('verify.codeHint')}>
              <CodeInput id="code" value={form.code} onChange={(code) => setForm((f) => ({ ...f, code }))} />
            </Field>
            <PasswordInput
              id="password"
              label={t('reset.newPassword')}
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              error={first(errors.password)}
              hint={t('auth.passwordHint')}
              autoComplete="new-password"
            />
          </>
        )}
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>
          {step === 'email' ? (busy ? t('verify.sending') : t('reset.sendCode')) : busy ? t('common.saving') : t('reset.submit')}
        </button>
      </form>
      <p className="mt-6 flex flex-wrap gap-x-4 text-[15px] text-taupe">
        {step === 'reset' ? (
          <button type="button" className="link min-h-11 text-ink" onClick={() => sendCode()} disabled={busy}>
            {t('verify.resend')}
          </button>
        ) : null}
        <Link to="/login" className="link inline-flex min-h-11 items-center text-ink">
          {t('reset.back')}
        </Link>
      </p>
    </AuthShell>
  );
}
