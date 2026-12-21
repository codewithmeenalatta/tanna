import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';
import { assetUrl } from '../lib/api';
import { Field } from './ui';

/** Two-column frame for the sign-in and register pages. */
export function AuthShell({ title, body, children }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-10 sm:px-6 md:py-16 lg:grid-cols-2 lg:px-8">
      <div className="mx-auto w-full max-w-md">
        <h1 className="font-display text-4xl leading-tight">{title}</h1>
        <p className="mt-2 text-taupe">{body}</p>
        <div className="mt-8">{children}</div>
      </div>
      <aside className="hidden lg:block">
        <div className="arch mx-auto max-w-sm overflow-hidden border-[10px] border-ivory bg-sand outline outline-1 outline-line">
          <img src={assetUrl('/uploads/catalog/powder-blue-sharara-set.webp')} alt="" className="aspect-[4/5] w-full object-cover" />
        </div>
        <p className="mx-auto mt-6 max-w-sm font-display text-2xl">{t('auth.asideTitle')}</p>
        <p className="mx-auto mt-2 max-w-sm text-taupe">{t('auth.asideBody')}</p>
      </aside>
    </div>
  );
}

export function PasswordInput({ id, value, onChange, error, hint, autoComplete, label }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  return (
    <Field id={id} label={label ?? t('auth.password')} error={error} hint={hint}>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          className="field pr-12"
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center text-taupe hover:text-ink"
          aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
          aria-pressed={show}
        >
          {show ? <EyeOff className="size-[18px]" aria-hidden /> : <Eye className="size-[18px]" aria-hidden />}
        </button>
      </div>
    </Field>
  );
}

/** Only same-site paths are allowed as a post-login destination. */
export function safeNext(value, fallback = '/account') {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}
