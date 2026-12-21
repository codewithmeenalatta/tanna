import { useTranslation } from 'react-i18next';
import PlanCards from '../components/Plans';
import { useTitle } from '../lib/useApi';

export default function Pricing() {
  const { t } = useTranslation();
  useTitle(t('nav.pricing'));
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 lg:px-8">
      <header className="max-w-2xl">
        <h1 className="font-display text-4xl leading-tight sm:text-5xl">{t('plans.title')}</h1>
        <p className="mt-4 text-lg text-taupe">{t('plans.intro')}</p>
      </header>
      <div className="mt-10">
        <PlanCards />
      </div>
      <section className="mt-20 grid gap-10 border-t border-line pt-10 md:grid-cols-[0.6fr_1.4fr]" aria-labelledby="faq-title">
        <h2 id="faq-title" className="font-display text-3xl">
          {t('plans.faqTitle')}
        </h2>
        <dl className="divide-y divide-line">
          {[1, 2, 3].map((n) => (
            <div key={n} className="py-5 first:pt-0">
              <dt className="text-lg font-medium">{t(`plans.faq${n}q`)}</dt>
              <dd className="mt-1.5 max-w-prose text-taupe">{t(`plans.faq${n}a`)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
