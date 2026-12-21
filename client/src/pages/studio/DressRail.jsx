import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { assetUrl } from '../../lib/api';

/**
 * The outfit switcher: a vertical rail beside the stage on large screens, a horizontal strip
 * under it on phones. Arrow keys move between outfits.
 */
export default function DressRail({ dresses, selectedId, onSelect }) {
  const { t } = useTranslation();
  const [style, setStyle] = useState('');
  const listRef = useRef(null);
  const shown = style ? dresses.filter((d) => d.style === style) : dresses;

  // Keep the selected outfit in view inside the rail (never scrolls the page itself).
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector('[aria-checked="true"]');
    if (!list || !item) return;
    const box = list.getBoundingClientRect();
    const r = item.getBoundingClientRect();
    if (r.top < box.top) list.scrollTop += r.top - box.top - 8;
    else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom + 8;
    if (r.left < box.left) list.scrollLeft += r.left - box.left - 16;
    else if (r.right > box.right) list.scrollLeft += r.right - box.right + 16;
  }, [selectedId, style]);

  const onKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) return;
    e.preventDefault();
    const index = shown.findIndex((d) => d._id === selectedId);
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    const next = shown[(index + step + shown.length) % shown.length];
    if (next) {
      onSelect(next);
      requestAnimationFrame(() => listRef.current?.querySelector(`[data-id="${next._id}"]`)?.focus({ preventScroll: true }));
    }
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div role="group" aria-label={t('studio.outfits')} className="mb-3 flex gap-1 rounded-full bg-sand p-1 text-sm">
        {[
          ['', t('studio.all')],
          ['ethnic', t('catalog.style.ethnic')],
          ['western', t('catalog.style.western')],
        ].map(([value, label]) => (
          <button
            key={value || 'all'}
            type="button"
            aria-pressed={style === value}
            onClick={() => setStyle(value)}
            className={`min-h-8 flex-1 rounded-full px-2 transition-colors ${style === value ? 'bg-ivory font-medium shadow-sm' : 'text-taupe hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        ref={listRef}
        role="radiogroup"
        aria-label={t('studio.chooseOutfit')}
        onKeyDown={onKeyDown}
        className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:grid lg:max-h-[calc(100dvh-15rem)] lg:grid-cols-2 lg:overflow-y-auto lg:overflow-x-hidden lg:px-0 lg:pr-1"
      >
        {shown.map((d) => {
          const active = d._id === selectedId;
          return (
            <button
              key={d._id}
              type="button"
              role="radio"
              aria-checked={active}
              data-id={d._id}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(d)}
              className="group w-[84px] shrink-0 text-left lg:w-auto"
            >
              <span className={`block overflow-hidden rounded-t-[999px] rounded-b-md border-2 transition-colors ${active ? 'border-jade' : 'border-transparent group-hover:border-line'}`}>
                <img src={assetUrl(d.images?.[0]?.url)} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover" />
              </span>
              <span className={`mt-1 line-clamp-2 text-xs leading-snug ${active ? 'font-medium text-jade' : 'text-ink'}`}>{d.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
