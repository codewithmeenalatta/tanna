import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Download, Heart, Share2, Trash2 } from 'lucide-react';
import { CardsSkeleton, EmptyState, ErrorState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { assetUrl, del, errorMessage, patch } from '../../lib/api';
import { downloadImage, needsWatermark, shareImage } from '../../lib/download';
import { formatDate } from '../../lib/format';
import { useApi, useTitle } from '../../lib/useApi';

const FILTERS = [
  ['', 'gallery.all'],
  ['photo', 'gallery.photo'],
  ['live', 'gallery.live'],
];

export default function Gallery() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [mode, setMode] = useState('');
  useTitle(t('gallery.title'));
  const { data, error, loading, reload, setData } = useApi('/tryon/looks', { saved: 'true', limit: 60, mode: mode || undefined });

  const updateLook = (id, changes) => setData((d) => ({ ...d, items: d.items.map((l) => (l._id === id ? { ...l, ...changes } : l)) }));

  // Same rules as the studio: free-plan downloads and shares carry the watermark.
  const fileOf = (look) => ({ url: assetUrl(look.resultImageUrl), filename: `taana-${look.dress?.slug ?? 'look'}.jpg`, watermark: needsWatermark(user) });
  const download = (look) => {
    const { url, filename, watermark } = fileOf(look);
    downloadImage(url, filename, { watermark }).catch(() => toast.error(t('gallery.downloadFailed')));
  };
  const share = async (look) => {
    const { url, filename, watermark } = fileOf(look);
    const name = look.dress?.name ?? 'Taana';
    const page = look.dress ? `${window.location.origin}/product/${look.dress.slug}` : window.location.origin;
    if ((await shareImage(url, { filename, title: name, text: name, url: page, watermark })) === 'copied') toast.success(t('studio.photo.linkCopied'));
  };

  const toggleFavourite = async (look) => {
    updateLook(look._id, { isFavorite: !look.isFavorite });
    try {
      await patch(`/tryon/looks/${look._id}`, { isFavorite: !look.isFavorite });
    } catch (err) {
      updateLook(look._id, { isFavorite: look.isFavorite });
      toast.error(errorMessage(err));
    }
  };

  const remove = async (look) => {
    if (!window.confirm(t('gallery.deleteConfirm'))) return;
    try {
      await del(`/tryon/looks/${look._id}`);
      setData((d) => ({ ...d, items: d.items.filter((l) => l._id !== look._id), total: d.total - 1 }));
      toast.success(t('toast.lookDeleted'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const items = data?.items ?? [];

  return (
    <div>
      <h1 className="font-display text-3xl sm:text-4xl">{t('gallery.title')}</h1>
      <p className="mt-1 max-w-prose text-taupe">{t('gallery.intro')}</p>

      <div role="tablist" aria-label={t('gallery.title')} className="mt-6 inline-flex gap-1 rounded-full bg-sand p-1">
        {FILTERS.map(([value, key]) => (
          <button
            key={value || 'all'}
            role="tab"
            type="button"
            aria-selected={mode === value}
            onClick={() => setMode(value)}
            className={`min-h-9 rounded-full px-4 text-sm transition-colors ${mode === value ? 'bg-ivory font-medium shadow-sm' : 'text-taupe hover:text-ink'}`}
          >
            {t(key)}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <CardsSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('gallery.emptyTitle')}
          body={t('gallery.emptyBody')}
          action={
            <Link to="/studio" className="btn btn-primary">
              {t('gallery.openStudio')}
            </Link>
          }
        />
      ) : (
        <ul className={`mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 ${loading ? 'opacity-60' : ''}`}>
          {items.map((look) => (
            <li key={look._id} className="group">
              <div className="relative overflow-hidden rounded-xl bg-sand">
                <img src={assetUrl(look.resultImageUrl)} alt={look.dress ? look.dress.name : ''} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                <span className="absolute left-2 top-2 rounded-full bg-ivory/95 px-2.5 py-1 text-xs">{t(`gallery.engine.${look.engine}`)}</span>
                <button
                  type="button"
                  onClick={() => toggleFavourite(look)}
                  aria-pressed={look.isFavorite}
                  aria-label={look.isFavorite ? t('gallery.unfavourite') : t('gallery.favourite')}
                  className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-ivory/95 shadow-sm"
                >
                  <Heart className={`size-[18px] ${look.isFavorite ? 'fill-sindoor text-sindoor' : ''}`} aria-hidden />
                </button>
              </div>
              <div className="mt-2.5">
                {look.dress ? (
                  <Link to={`/product/${look.dress.slug}`} className="block truncate text-[15px] hover:underline">
                    {look.dress.name}
                  </Link>
                ) : null}
                <p className="text-sm text-taupe">{formatDate(look.createdAt, i18n.language)}</p>
                <div className="mt-1 flex gap-1">
                  <button
                    type="button"
                    onClick={() => download(look)}
                    className="grid size-10 place-items-center rounded-full text-taupe hover:bg-sand hover:text-ink"
                    aria-label={t('gallery.download')}
                    title={t('gallery.download')}
                  >
                    <Download className="size-[18px]" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => share(look)}
                    className="grid size-10 place-items-center rounded-full text-taupe hover:bg-sand hover:text-ink"
                    aria-label={t('gallery.share')}
                    title={t('gallery.share')}
                  >
                    <Share2 className="size-[18px]" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(look)}
                    className="grid size-10 place-items-center rounded-full text-taupe hover:bg-sindoor-tint hover:text-sindoor"
                    aria-label={t('gallery.deletePhoto')}
                    title={t('gallery.deletePhoto')}
                  >
                    <Trash2 className="size-[18px]" aria-hidden />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
