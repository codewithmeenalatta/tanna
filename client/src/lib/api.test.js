import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { api, errorCode, errorMessage, fieldErrors, onSessionLost } from './api.js';

// Answers every request with this status instead of going to the network.
function answerWith(status) {
  api.defaults.adapter = async (config) => {
    throw new AxiosError('failed', 'ERR_BAD_REQUEST', config, null, { status, data: {}, headers: {}, config });
  };
}

test('a 401 signs the shopper out in the app, but a wrong password at sign-in does not', async () => {
  let lost = 0;
  const stop = onSessionLost(() => {
    lost += 1;
  });
  answerWith(401);
  await assert.rejects(api.post('/cart/items', {}));
  assert.equal(lost, 1);
  await assert.rejects(api.post('/auth/login', {}));
  assert.equal(lost, 1);
  answerWith(403);
  await assert.rejects(api.post('/cart/items', {}));
  assert.equal(lost, 1);
  stop();
  answerWith(401);
  await assert.rejects(api.post('/cart/items', {}));
  assert.equal(lost, 1);
});

test('errors made for the shopper show their own message', () => {
  assert.equal(errorMessage({ userMessage: 'Your browser blocked the cookie.' }), 'Your browser blocked the cookie.');
});

test("a server error keeps its message and code; anything else gets a readable fallback", () => {
  const answered = { response: { data: { success: false, code: 'PAYMENT_TIMEOUT', message: 'The payment service took too long to answer.' } } };
  assert.equal(errorMessage(answered), 'The payment service took too long to answer.');
  assert.equal(errorCode(answered), 'PAYMENT_TIMEOUT');
  // A proxy's HTML error page has neither.
  const page = { response: { status: 502, data: '<html>Bad gateway</html>' } };
  assert.match(errorMessage(page), /Something went wrong/);
  assert.equal(errorCode(page), '');
  assert.match(errorMessage({ code: 'ECONNABORTED' }), /took too long/);
  assert.equal(errorCode({ code: 'ECONNABORTED' }), '');
});

test('field errors reach the forms as whole sentences, not their first letter', () => {
  const err = { response: { data: { errors: { 'address.fullName': 'Enter the recipient name.' } } } };
  assert.equal(fieldErrors(err)['address.fullName']?.[0], 'Enter the recipient name.');
  assert.deepEqual(fieldErrors({ code: 'ERR_NETWORK' }), {});
});
