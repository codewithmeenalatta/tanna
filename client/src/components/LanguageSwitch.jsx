import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { LANGUAGES } from '../i18n';

/** Two-option toggle; the active language is announced to screen readers. */
export default function LanguageSwitch({ className = 'inline-flex' }) {
  const { t, i18n } = useTranslation();
  const { setLanguage } = useAuth();
  return (
    <div role="group" aria-label={t('nav.language')} className={`rounded-full border border-line p-0.5 ${className}`}>
      {LANGUAGES.map((lng) => {
        const active = i18n.language === lng.code;
        return (
          <button
            key={lng.code}
            type="button"
            lang={lng.code}
            aria-pressed={active}
            title={lng.label}
            onClick={() => !active && setLanguage(lng.code)}
            className={`min-h-8 min-w-9 rounded-full px-2.5 text-sm transition-colors ${active ? 'bg-ink text-ivory' : 'text-taupe hover:text-ink'}`}
          >
            {lng.short}
          </button>
        );
      })}
    </div>
  );
}
