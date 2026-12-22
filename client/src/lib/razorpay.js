import { post } from './api';

let loading;

/** Loads Razorpay Checkout once, when the first payment starts. */
function loadCheckout() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => {
      loading = undefined;
      reject(new Error('The payment window could not load. Check your connection and try again.'));
    };
    document.body.append(script);
  });
  return loading;
}

/**
 * Opens Razorpay Checkout for a payment the server created, then has the server check the
 * signature. Resolves with the server's answer, or null when the shopper closes the window.
 */
export async function payOnline(checkout, { description, user, method }) {
  await loadCheckout();
  const result = await new Promise((resolve) => {
    new window.Razorpay({
      key: checkout.keyId,
      order_id: checkout.razorpayOrderId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: 'Taana',
      description,
      prefill: { name: user?.name, email: user?.email, contact: user?.phone || undefined, method },
      theme: { color: '#1f5a47' },
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
  return result ? post('/payments/verify', result) : null;
}
