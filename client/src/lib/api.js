import axios from 'axios';

const base = import.meta.env.VITE_API_URL || '/api';

export const api = axios.create({ baseURL: base, withCredentials: true, timeout: 150_000 });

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
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ERR_NETWORK') return 'Cannot reach the server. Check that the API is running.';
  if (err?.code === 'ECONNABORTED') return 'The server took too long to answer. Please try again.';
  return fallback;
}

export function fieldErrors(err) {
  return err?.response?.data?.errors ?? {};
}

/** Upload URLs are relative (/uploads/...); prefix the API origin when the API lives elsewhere. */
const apiOrigin = /^https?:\/\//.test(base) ? new URL(base).origin : '';
/** Full address of an API path, for plain links such as file downloads. */
export const apiUrl = (path) => `${base}${path}`;

export function assetUrl(url) {
  if (!url) return '';
  if (url.startsWith('/uploads/') && apiOrigin) return apiOrigin + url;
  return url;
}
