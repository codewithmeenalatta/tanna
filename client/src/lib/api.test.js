import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { api, errorMessage, onSessionLost } from './api.js';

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
