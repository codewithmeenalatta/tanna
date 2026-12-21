import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useApi, useTitle } from '../../lib/useApi';
import { assetUrl, del, errorMessage } from '../../lib/api';
import { formatDate, formatINR, formatNumber } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import { ErrorState, Modal, Spinner } from '../../components/ui';
import { AdminHeader, DRESS_STATUS_TONE, FilterTabs, Pager, Pill, SearchInput, TableShell, td, th, useDebounced } from './adminUi';

const STATUSES = ['', 'published', 'draft', 'archived'];
const SOURCES = ['seed', 'admin', 'dummyjson', 'platzi', 'feed'];

export default function Products() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  useTitle(t('admin.products.title'));
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const source = params.get('source') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDebounced(q.trim());
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data, error, loading, reload } = useApi('/admin/dresses', {
    q: query || undefined,
    status: status || undefined,
    source: source || undefined,
    page,
    limit: 20,
  });

  const set = (key, value) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== 'page') next.delete('page');
      return next;
    });

  const remove = async () => {
    setDeleting(true);
    try {
      await del(`/admin/dresses/${confirm._id}`);
      toast.success(t('admin.products.deleted'));
      setConfirm(null);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const counts = data?.counts ?? {};
  const all = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div>
      <AdminHeader title={t('admin.products.title')} intro={t('admin.products.intro')}>
        <Link to="/admin/products/new" className="btn btn-primary">
          <Plus className="size-4" aria-hidden />
          {t('admin.products.new')}
        </Link>
      </AdminHeader>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          label={t('admin.common.status')}
          value={status}
          onChange={(v) => set('status', v)}
          options={STATUSES.map((s) => ({ value: s, label: s ? t(`admin.status.${s}`) : t('admin.common.all'), count: s ? counts[s] ?? 0 : all }))}
        />
        <div className="flex w-full flex-wrap gap-3 sm:w-auto">
          <label className="w-full sm:w-44">
            <span className="sr-only">{t('admin.products.source')}</span>
            <select value={source} onChange={(e) => set('source', e.target.value)} className="field">
              <option value="">{t('admin.products.anySource')}</option>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {t(`admin.products.sources.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              if (page !== 1) set('page', '');
            }}
            label={t('admin.common.search')}
            placeholder={t('admin.products.searchPlaceholder')}
          />
        </div>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Spinner />
      ) : !data.items.length ? (
        <p className="rounded-xl border border-dashed border-line px-6 py-12 text-center text-taupe">{t('admin.common.none')}</p>
      ) : (
        <>
          <TableShell label={t('admin.products.title')}>
            <thead>
              <tr>
                <th className={th}>{t('admin.products.product')}</th>
                <th className={th}>{t('admin.products.type')}</th>
                <th className={`${th} text-right`}>{t('admin.products.price')}</th>
                <th className={`${th} text-right`}>{t('admin.products.stock')}</th>
                <th className={`${th} text-right`}>{t('admin.products.tryOns')}</th>
                <th className={th}>{t('admin.common.status')}</th>
                <th className={th}>{t('admin.products.updated')}</th>
                <th className={`${th} text-right`}>
                  <span className="sr-only">{t('admin.common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className={loading ? 'opacity-60' : ''}>
              {data.items.map((d) => {
                const stock = d.sizes?.reduce((sum, s) => sum + s.stock, 0) ?? 0;
                return (
                  <tr key={d._id} className="hover:bg-paper">
                    <td className={td}>
                      <div className="flex items-center gap-3">
                        <img src={assetUrl(d.images?.[0]?.url)} alt="" className="h-14 w-11 shrink-0 rounded-t-[999px] rounded-b object-cover" />
                        <div className="min-w-0">
                          <Link to={`/admin/products/${d._id}`} className="block max-w-[260px] truncate font-medium hover:underline">
                            {d.name}
                          </Link>
                          <p className="text-xs text-taupe">
                            {t(`admin.products.sources.${d.source?.provider ?? 'seed'}`)}
                            {d.isFeatured ? `, ${t('admin.products.featured').toLowerCase()}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className={td}>{t(`catalog.type.${d.type}`, { defaultValue: d.type })}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatINR(d.price)}</td>
                    <td className={`${td} text-right tabular-nums ${stock === 0 ? 'text-sindoor' : ''}`}>{formatNumber(stock)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatNumber(d.stats?.tryOns ?? 0)}</td>
                    <td className={td}>
                      <Pill tone={DRESS_STATUS_TONE[d.status]}>{t(`admin.status.${d.status}`)}</Pill>
                    </td>
                    <td className={`${td} whitespace-nowrap text-taupe`}>{formatDate(d.updatedAt, i18n.language)}</td>
                    <td className={`${td} text-right`}>
                      <div className="flex justify-end gap-1">
                        <Link to={`/admin/products/${d._id}`} className="btn btn-ghost min-h-9 px-2.5" aria-label={`${t('admin.common.edit')}: ${d.name}`}>
                          <Pencil className="size-4" aria-hidden />
                        </Link>
                        <button type="button" onClick={() => setConfirm(d)} className="btn btn-ghost min-h-9 px-2.5 text-sindoor" aria-label={`${t('admin.common.delete')}: ${d.name}`}>
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableShell>
          <Pager page={data.page} pages={data.pages} onChange={(p) => set('page', String(p))} />
        </>
      )}

      <Modal open={Boolean(confirm)} onClose={() => setConfirm(null)} title={t('admin.products.deleteTitle')}>
        <p>{t('admin.products.deleteConfirm', { name: confirm?.name })}</p>
        <p className="mt-2 text-sm text-taupe">{t('admin.products.deleteHint')}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={() => setConfirm(null)} className="btn btn-ghost">
            {t('common.cancel')}
          </button>
          <button type="button" onClick={remove} disabled={deleting} className="btn bg-sindoor text-ivory hover:bg-[#8f3923]">
            {deleting ? t('admin.common.saving') : t('admin.common.delete')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
