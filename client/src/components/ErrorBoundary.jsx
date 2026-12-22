import { Component } from 'react';
import { useTranslation } from 'react-i18next';

/** The screen shown when part of the app crashes: what happened and a way back. */
export function CrashScreen() {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <div className="arch mb-6 h-24 w-16 border border-line bg-sand/60" aria-hidden />
      <h1 className="font-display text-3xl">{t('crash.title')}</h1>
      <p className="mt-2 text-taupe">{t('crash.body')}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          {t('crash.reload')}
        </button>
        <a href="/" className="btn btn-outline">
          {t('crash.home')}
        </a>
      </div>
    </div>
  );
}

/** Catches errors outside the routes (providers, router setup); routes use CrashScreen as their errorElement. */
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error('[taana] The page crashed:', error, info.componentStack);
  }

  render() {
    return this.state.failed ? <CrashScreen /> : this.props.children;
  }
}
