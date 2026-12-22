import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Camera, ImageUp } from 'lucide-react';
import { useApi, useTitle } from '../lib/useApi';
import { assetUrl } from '../lib/api';
import { DEFAULT_ADJUSTMENTS, adjustmentsFor } from '../lib/overlay';
import { useAuth } from '../context/AuthContext';
import { ErrorState, Price, Spinner } from '../components/ui';
import DressRail from './studio/DressRail';
import AlignControls from './studio/AlignControls';
import LiveCamera from './studio/LiveCamera';
import PhotoTryOn from './studio/PhotoTryOn';

const LIST_PARAMS = { limit: 48, sort: 'popular' };

export default function Studio() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  useTitle(t('studio.title'));

  const mode = params.get('mode') === 'photo' ? 'photo' : 'live';
  const slug = params.get('dress');

  const list = useApi('/dresses', LIST_PARAMS);
  const engine = useApi('/tryon/engine');
  const dresses = useMemo(() => list.data?.items ?? [], [list.data]);
  const inList = dresses.find((d) => d.slug === slug);
  // A linked outfit outside the first page of the list is fetched on its own.
  const linked = useApi(slug && list.data && !inList ? `/dresses/${slug}` : null);
  const dress = inList ?? linked.data?.dress ?? (slug && !list.data ? null : dresses[0]) ?? null;

  const [adjust, setAdjust] = useState(DEFAULT_ADJUSTMENTS);
  // A frame captured in live mode, handed to photo mode for an AI render.
  const [handoff, setHandoff] = useState(null);
  const aiPhoto = Boolean(engine.data?.ai);
  useEffect(() => {
    if (dress) setAdjust(adjustmentsFor(dress));
  }, [dress?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (key, value) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );

  const upperBody = dresses.find((d) => d.type === 'top' || d.type === 'blazer');
  const railDresses = useMemo(() => (dress && !dresses.some((d) => d._id === dress._id) ? [dress, ...dresses] : dresses), [dress, dresses]);

  if (list.error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20">
        <ErrorState message={list.error} onRetry={list.reload} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-16 pt-6 md:px-8 md:pt-10">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">{t('studio.title')}</h1>
          <p className="mt-2 max-w-prose text-taupe">{t('studio.intro')}</p>
        </div>
        <div>
          <div role="group" aria-label={t('studio.title')} className="inline-flex rounded-full border border-line bg-ivory p-1">
            {[
              ['live', Camera, t('studio.modeLive')],
              ['photo', ImageUp, t('studio.modePhoto')],
            ].map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => update('mode', value)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[15px] transition-colors sm:px-5 ${
                  mode === value ? 'bg-jade text-ivory' : 'text-ink hover:bg-sand'
                }`}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-taupe">{mode === 'live' ? t('studio.modeLiveHint') : t('studio.modePhotoHint')}</p>
        </div>
      </header>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[232px_minmax(0,1fr)_300px] xl:gap-10">
        <section className="order-1 min-w-0 lg:order-2" aria-label={mode === 'live' ? t('studio.modeLive') : t('studio.modePhoto')}>
          <div className="mx-auto w-full max-w-[min(100%,calc((100dvh-11rem)*0.75))]">
            {!dress ? (
              <div className="flex aspect-[3/4] items-center justify-center rounded-t-[999px] rounded-b-2xl bg-sand sm:rounded-t-[320px]">
                <Spinner label={t('common.loading')} />
              </div>
            ) : mode === 'live' ? (
              <LiveCamera
                dress={dress}
                adjustments={adjust}
                aiEnabled={aiPhoto}
                onAiCapture={(file) => {
                  setHandoff({ id: Date.now(), file });
                  update('mode', 'photo');
                }}
              />
            ) : (
              <PhotoTryOn
                dress={dress}
                adjustments={adjust}
                engine={engine.data}
                handoff={handoff}
                onHandoffUsed={() => setHandoff(null)}
                onPickUpper={upperBody ? () => update('dress', upperBody.slug) : null}
              />
            )}
          </div>
        </section>

        <aside className="order-2 min-w-0 lg:sticky lg:top-36 lg:order-1 lg:self-start">
          <h2 className="mb-3 text-[15px] font-medium">{t('studio.outfits')}</h2>
          {list.loading && !dresses.length ? (
            <Spinner />
          ) : (
            <DressRail dresses={railDresses} selectedId={dress?._id} onSelect={(d) => update('dress', d.slug)} />
          )}
        </aside>

        <aside className="order-3 min-w-0 space-y-8 lg:sticky lg:top-36 lg:self-start">
          {dress && (
            <div className="flex gap-4">
              <img src={assetUrl(dress.images?.[0]?.url)} alt="" className="h-28 w-21 shrink-0 rounded-t-[999px] rounded-b-md object-cover" />
              <div className="min-w-0">
                <p className="text-sm text-taupe">{t('studio.wearing')}</p>
                <p className="font-display text-xl leading-snug">{dress.name}</p>
                <Price price={dress.price} mrp={dress.mrp} size="sm" className="mt-1" />
                <Link to={`/product/${dress.slug}`} className="link mt-2 inline-block text-sm">
                  {t('studio.addToBag')}
                </Link>
              </div>
            </div>
          )}

          {mode === 'photo' && (
            <dl className="space-y-1 text-sm">
              {engine.data && (
                <div className="flex justify-between gap-3">
                  <dt className="text-taupe">{t('studio.engineLabel')}</dt>
                  <dd>{t(`gallery.engine.${engine.data.effective}`)}</dd>
                </div>
              )}
              {user?.credits && (
                <div className="flex justify-between gap-3">
                  <dt className="text-taupe">{t(`plans.names.${user.credits.plan}`)}</dt>
                  <dd>{t('studio.creditsLeft', { count: user.credits.remaining })}</dd>
                </div>
              )}
            </dl>
          )}

          {mode === 'live' ? (
            <AlignControls value={adjust} onChange={setAdjust} onReset={() => dress && setAdjust(adjustmentsFor(dress))} />
          ) : (
            <section aria-labelledby="photo-tips">
              <h2 id="photo-tips" className="text-[15px] font-medium">
                {t('studio.tips.title')}
              </h2>
              <ul className="mt-3 space-y-2 text-sm text-taupe">
                {['one', 'frame', 'clothes', 'light'].map((key) => (
                  <li key={key} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-jade" aria-hidden />
                    {t(`studio.tips.${key}`)}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
