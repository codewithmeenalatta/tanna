import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Camera, Heart } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { assetUrl, errorMessage } from '../lib/api';
import { Price, Rating } from './ui';

export function WishlistButton({ dressId, className = '', withLabel = false }) {
  const { t } = useTranslation();
  const { wishlist, toggleWishlist } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const saved = wishlist.has(dressId);

  const onClick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      const result = await toggleWishlist(dressId);
      if (result.needsLogin) {
        toast.error(t('toast.signInForWishlist'), { label: t('nav.signIn'), onClick: () => navigate('/login') });
      } else {
        toast.success(result.added ? t('toast.wishlistAdded') : t('toast.wishlistRemoved'));
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={saved}
      aria-label={saved ? t('shop.removeFromWishlist') : t('shop.addToWishlist')}
      className={className}
    >
      <Heart className={`size-[18px] transition-colors ${saved ? 'fill-sindoor text-sindoor' : 'text-ink'}`} aria-hidden />
      {withLabel ? <span>{saved ? t('product.saved') : t('product.wishlist')}</span> : null}
    </button>
  );
}

export default function ProductCard({ dress, priority = false }) {
  const { t } = useTranslation();
  const image = dress.images?.[0];
  const second = dress.images?.[1];
  const totalStock = (dress.sizes ?? []).reduce((n, s) => n + s.stock, 0);
  const soldOut = dress.sizes && totalStock === 0;
  const fewLeft = dress.sizes && totalStock > 0 && totalStock <= 5;

  return (
    <article className="group relative flex flex-col">
      <Link to={`/product/${dress.slug}`} className="relative block overflow-hidden rounded-t-[999px] rounded-b-md bg-sand">
        <img
          src={assetUrl(image?.url)}
          alt={image?.alt || dress.name}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          className="aspect-[3/4] w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        {second ? (
          <img
            src={assetUrl(second.url)}
            alt=""
            loading="lazy"
            aria-hidden
            className="absolute inset-0 aspect-[3/4] w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          />
        ) : null}
        {soldOut ? (
          <span className="absolute bottom-3 left-3 rounded-full bg-ivory/95 px-3 py-1 text-xs font-medium text-ink">{t('shop.soldOut')}</span>
        ) : fewLeft ? (
          <span className="absolute bottom-3 left-3 rounded-full bg-ivory/95 px-3 py-1 text-xs font-medium text-sindoor">{t('shop.onlyLeft', { count: totalStock })}</span>
        ) : null}
      </Link>

      <WishlistButton
        dressId={dress._id}
        className="absolute right-2.5 top-[42%] grid size-10 place-items-center rounded-full bg-ivory/90 shadow-sm backdrop-blur transition hover:bg-ivory"
      />

      <div className="flex flex-1 flex-col gap-1 pt-3">
        <p className="text-xs text-taupe">{t(`catalog.type.${dress.type}`)}</p>
        <h3 className="text-[15px] leading-snug text-ink">
          <Link to={`/product/${dress.slug}`} className="hover:underline hover:underline-offset-4">
            {dress.name}
          </Link>
        </h3>
        <Price price={dress.price} mrp={dress.mrp} />
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <Rating value={dress.rating?.average} compact />
          <Link
            to={`/studio?dress=${dress.slug}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm text-ink transition-colors hover:border-jade hover:text-jade"
          >
            <Camera className="size-4" aria-hidden />
            {t('shop.tryOn')}
          </Link>
        </div>
      </div>
    </article>
  );
}
