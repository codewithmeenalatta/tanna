import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { AuthShell, safeNext } from '../components/AuthShell';
import { Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage, post } from '../lib/api';
import { useTitle } from '../lib/useApi';

/** A 6-digit input: keeps the digits of whatever is typed or pasted ("123 456", "Code: 123456"). */
export function CodeInput({ id, value, onChange }) {
  return (
    <input
      id={id}
      className="field text-center font-medium tracking-[0.4em] text-xl"
      inputMode="numeric"
      autoComplete="one-time-code"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      required
    />
  );
}

export default function VerifyEmail() {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'), '/studio');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  // Sign-up says whether the first code really went out.
  const [codeSent, setCodeSent] = useState(user?.codeSent !== false);
  useTitle(t('verify.title'));

  if (user?.emailVerified && !busy) return <Navigate to={next} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const res = await post('/auth/verify-email', { code });
      setUser(res.data);
      toast.success(t('verify.done'));
      navigate(next, { replace: true });
    } catch (err) {
      setMessage(errorMessage(err));
      setBusy(false);
    }
  };

  const resend = async () => {
    setSending(true);
    setMessage('');
    try {
      await post('/auth/verify-email/send');
      setCodeSent(true);
      toast.success(t('verify.sent', { email: user?.email }));
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthShell title={t('verify.title')} body={t(codeSent ? 'verify.body' : 'verify.bodyNotSent', { email: user?.email })}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        {message ? (
          <p role="alert" className="rounded-lg bg-sindoor-tint px-4 py-3 text-sm text-sindoor">
            {message}
          </p>
        ) : null}
        <Field id="code" label={t('verify.code')} hint={t('verify.codeHint')}>
          <CodeInput id="code" value={code} onChange={setCode} />
        </Field>
        <button type="submit" className="btn btn-primary w-full" disabled={busy || code.length !== 6}>
          {busy ? t('verify.checking') : t('verify.submit')}
        </button>
      </form>
      <p className="mt-6 text-[15px] text-taupe">
        {t('verify.noCode')}{' '}
        <button type="button" className="link min-h-11 text-ink" onClick={resend} disabled={sending}>
          {sending ? t('verify.sending') : t('verify.resend')}
        </button>
      </p>
    </AuthShell>
  );
}
