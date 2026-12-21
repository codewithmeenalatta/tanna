import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, get } from './api';

/**
 * Loads `url` (with optional params) and keeps { data, error, loading }. Re-runs when the url or
 * params change; stale responses from earlier requests are ignored.
 */
export function useApi(url, params, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, error: '', loading: Boolean(url && enabled) });
  const key = url ? `${url}?${JSON.stringify(params ?? {})}` : '';
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (!url || !enabled) return;
    const id = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await get(url, params);
      if (id === latest.current) setState({ data, error: '', loading: false });
    } catch (err) {
      if (id === latest.current) setState((s) => ({ ...s, error: errorMessage(err), loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  const setData = useCallback((updater) => setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater })), []);
  return { ...state, reload: load, setData };
}

/** Sets the document title while a page is mounted. */
export function useTitle(title) {
  useEffect(() => {
    if (title) document.title = `${title} | Taana`;
  }, [title]);
}
