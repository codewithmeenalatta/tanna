import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { LANGUAGES } from '../i18n';

/**
 * One button that switches to the other language, for narrow headers. It is labelled with the
 * target language in its own script ("हिन्दी" / "English"), the usual pattern for language links.
 */
export function LanguageToggle({ className = '' }) {
  const { i18n } = useTranslation();
  const { setLanguage } = useAuth();
  const next = LANGUAGES.find((l) => l.code !== i18n.language) ?? LANGUAGES[0];
  return (
    <button
      type="button"
      lang={next.code}
      aria-label={next.label}
      title={next.label}
      onClick={() => setLanguage(next.code)}
      className={`grid size-11 place-items-center rounded-full text-[15px] font-medium text-ink hover:bg-sand ${className}`}
    >
      {next.short}
    </button>
  );
}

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
