import axios from 'axios';

// import.meta.env is Vite's; plain Node (the tests) has none.
const base = import.meta.env?.VITE_API_URL || '/api';

export const api = axios.create({ baseURL: base, withCredentials: true, timeout: 150_000 });

/**
 * Runs `handler` whenever the API answers 401: this browser has no session there, because it
 * expired or the browser never kept the cookie. A wrong password at sign-in is a 401 too, but
 * says nothing about a session. Returns a function that stops listening.
 */
export function onSessionLost(handler) {
  const id = api.interceptors.response.use(undefined, (err) => {
    if (err?.response?.status === 401 && err.config?.url !== '/auth/login') handler();
    return Promise.reject(err);
  });
  return () => api.interceptors.response.eject(id);
}

/** Calls the API and returns the `data` field of a { success, data } response. */
export async function get(url, params) {
  return (await api.get(url, { params })).data.data;
}
export async function post(url, body, config) {
  return (await api.post(url, body, config)).data;
}
export async function patch(url, body, config) {
  return (await api.patch(url, body, config)).data;
}
export async function put(url, body) {
  return (await api.put(url, body)).data;
}
export async function del(url) {
  return (await api.delete(url)).data;
}

/** A readable message for any failed request. */
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.userMessage) return err.userMessage;
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ERR_NETWORK') return 'Cannot reach the server. Check that the API is running.';
  if (err?.code === 'ECONNABORTED') return 'The server took too long to answer. Please try again.';
  return fallback;
}

/** The API's fixed name for a problem (CODE_ALREADY_SENT, PAYMENT_TIMEOUT...), or '' when it gave none. */
export function errorCode(err) {
  return err?.response?.data?.code ?? '';
}

/** The API's { field: message } errors as { field: [message] }, the shape the forms read. */
export function fieldErrors(err) {
  return Object.fromEntries(Object.entries(err?.response?.data?.errors ?? {}).map(([field, message]) => [field, [message].flat()]));
}

/** Upload URLs are relative (/uploads/...); prefix the API origin when the API lives elsewhere. */
const apiOrigin = /^https?:\/\//.test(base) ? new URL(base).origin : '';

export function assetUrl(url) {
  if (!url) return '';
  if (url.startsWith('/uploads/') && apiOrigin) return apiOrigin + url;
  return url;
}
