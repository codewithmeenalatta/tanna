const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const plain = new Intl.NumberFormat('en-IN');

export function formatINR(value) {
  return inr.format(Math.round(Number(value) || 0));
}

export function formatNumber(value) {
  return plain.format(Number(value) || 0);
}

export function discountPercent(price, mrp) {
  if (!mrp || mrp <= price) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}

export function formatDate(value, lang = 'en', opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '';
  // India time everywhere, so a shopper abroad sees the same dates as the emails.
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', ...opts }).format(new Date(value));
}

/** "22 Dec 2026, 4:10 PM" */
export function formatDateTime(value, lang = 'en') {
  return formatDate(value, lang, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\b([ap])m\b/, (m) => m.toUpperCase());
}

/** Builds a query string from an object, skipping empty values. */
export function toQuery(params) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    q.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  return q.toString();
}
