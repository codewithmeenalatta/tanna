import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Loader2 } from 'lucide-react';
import { useApi, useTitle } from '../../lib/useApi';
import { errorMessage, fieldErrors, get, post } from '../../lib/api';
import { formatDateTime, formatNumber } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import { ErrorState, Field, Spinner } from '../../components/ui';
import { AdminHeader, Card, Pill, TableShell, td, th } from './adminUi';

const RUN_TONE = { running: 'gold', done: 'jade', failed: 'sindoor' };

export default function Sync() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  useTitle(t('admin.sync.title'));
  const overview = useApi('/admin/sync');
  const [source, setSource] = useState('dummyjson');
  const [feedUrl, setFeedUrl] = useState('');
  const [publish, setPublish] = useState(false);
  const [errors, setErrors] = useState({});
  const [run, setRun] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const poll = (id) => {
    timer.current = setTimeout(async () => {
      try {
        const next = await get(`/admin/sync/runs/${id}`);
        setRun(next);
        if (next.status === 'running') return poll(id);
        overview.reload();
        if (next.status === 'done') toast.success(t('admin.sync.result', { created: next.created, updated: next.updated, skipped: next.skipped }));
        else toast.error(next.errors?.[0] ?? t('admin.sync.failed'));
      } catch (err) {
        toast.error(errorMessage(err));
      }
    }, 1500);
  };

  const start = async (e) => {
    e.preventDefault();
    setErrors({});
    try {
      const res = await post('/admin/sync', { source, publish, ...(source === 'feed' ? { feedUrl } : {}) });
      setRun(res.data);
      poll(res.data._id);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
  };

  const publishAll = async () => {
    setPublishing(true);
    try {
      const res = await post('/admin/sync/publish');
      toast.success(t('admin.sync.publishedCount', { count: res.data.published }));
      overview.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPublishing(false);
    }
  };

  if (overview.error) return <ErrorState message={overview.error} onRetry={overview.reload} />;
  if (!overview.data) return <Spinner />;

  const { sources, runs, imported } = overview.data;
  const drafts = imported.reduce((sum, i) => sum + i.drafts, 0);
  const running = run?.status === 'running';

  return (
    <div>
      <AdminHeader title={t('admin.sync.title')} intro={t('admin.sync.intro')} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card title={t('admin.sync.source')}>
          <form onSubmit={start}>
            <fieldset className="space-y-2">
              <legend className="sr-only">{t('admin.sync.source')}</legend>
              {sources.map((s) => (
                <label
                  key={s.key}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors ${source === s.key ? 'border-jade bg-jade-tint/50' : 'border-line hover:border-ink'}`}
                >
                  <input type="radio" name="source" value={s.key} checked={source === s.key} onChange={() => setSource(s.key)} className="mt-1 size-4 accent-jade" />
                  <span className="min-w-0">
                    <span className="block font-medium">{s.name}</span>
                    <span className="block break-all text-sm text-taupe">{s.url || t('admin.sync.feedHint')}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {source === 'feed' && (
              <div className="mt-4">
                <Field id="feed-url" label={t('admin.sync.feedUrl')} error={errors.feedUrl}>
                  <input id="feed-url" type="url" className="field" placeholder="https://" value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} />
                </Field>
              </div>
            )}
            <label className="mt-4 flex min-h-9 items-center gap-2 text-[15px]">
              <input type="checkbox" className="size-4 accent-jade" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
              {t('admin.sync.publishNow')}
            </label>
            <button type="submit" disabled={running} className="btn btn-primary mt-4">
              {running && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {running ? t('admin.sync.running') : t('admin.sync.start')}
            </button>
            {run && (
              <p className="mt-3 text-sm" role="status">
                {run.status === 'running'
                  ? t('admin.sync.progress', { fetched: run.fetched })
                  : run.status === 'done'
                    ? t('admin.sync.result', { created: run.created, updated: run.updated, skipped: run.skipped })
                    : run.errors?.[0] ?? t('admin.sync.failed')}
              </p>
            )}
          </form>
        </Card>

        <Card title={t('admin.sync.imported')}>
          {imported.length ? (
            <ul className="space-y-2 text-sm">
              {imported.map((i) => (
                <li key={i._id} className="flex justify-between gap-3">
                  <Link to={`/admin/products?source=${i._id}`} className="hover:underline">
                    {t(`admin.products.sources.${i._id}`)}
                  </Link>
                  <span className="tabular-nums text-taupe">
                    {formatNumber(i.count)}
                    {i.drafts ? `, ${t('admin.sync.draftCount', { count: i.drafts })}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-taupe">{t('admin.sync.noImports')}</p>
          )}
          {drafts > 0 && (
            <div className="mt-5 flex flex-wrap gap-3">
              <Link to="/admin/products?status=draft" className="btn btn-outline">
                {t('admin.sync.reviewDrafts')}
              </Link>
              <button type="button" onClick={publishAll} disabled={publishing} className="btn btn-primary">
                {publishing ? t('admin.common.saving') : t('admin.sync.publishAll', { count: drafts })}
              </button>
            </div>
          )}
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-[15px] font-medium">{t('admin.sync.runs')}</h2>
      {runs.length ? (
        <TableShell label={t('admin.sync.runs')}>
          <thead>
            <tr>
              <th className={th}>{t('admin.common.date')}</th>
              <th className={th}>{t('admin.sync.source')}</th>
              <th className={th}>{t('admin.common.status')}</th>
              <th className={`${th} text-right`}>{t('admin.sync.fetched')}</th>
              <th className={`${th} text-right`}>{t('admin.sync.created')}</th>
              <th className={`${th} text-right`}>{t('admin.sync.updated')}</th>
              <th className={`${th} text-right`}>{t('admin.sync.skipped')}</th>
              <th className={th}>{t('admin.sync.by')}</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r._id}>
                <td className={`${td} whitespace-nowrap`}>{formatDateTime(r.createdAt, i18n.language)}</td>
                <td className={td}>{t(`admin.products.sources.${r.source}`)}</td>
                <td className={td}>
                  <Pill tone={RUN_TONE[r.status]}>{t(`admin.sync.statuses.${r.status}`)}</Pill>
                  {r.errors?.length ? <p className="mt-1 max-w-xs truncate text-xs text-sindoor" title={r.errors.join('\n')}>{r.errors[0]}</p> : null}
                </td>
                <td className={`${td} text-right tabular-nums`}>{r.fetched}</td>
                <td className={`${td} text-right tabular-nums`}>{r.created}</td>
                <td className={`${td} text-right tabular-nums`}>{r.updated}</td>
                <td className={`${td} text-right tabular-nums`}>{r.skipped}</td>
                <td className={td}>{r.startedBy?.name ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      ) : (
        <p className="text-sm text-taupe">{t('admin.sync.noRuns')}</p>
      )}
    </div>
  );
}
