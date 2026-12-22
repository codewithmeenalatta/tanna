import assert from 'node:assert/strict';
import { test } from 'node:test';
import { framingOf, needsFullBody } from './pose.js';

/** A 33-point MediaPipe pose with the given points visible at the given heights. */
function pose(visible) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 1.4, visibility: 0.1 }));
  for (const [i, y] of Object.entries(visible)) lm[i] = { x: 0.5, y, visibility: 0.9 };
  return lm;
}

test('tells a waist-up photo from a full-body one', () => {
  assert.equal(framingOf([pose({ 11: 0.3, 12: 0.3 })]), 'half'); // hips out of frame
  assert.equal(framingOf([pose({ 11: 0.4, 12: 0.4, 23: 0.92, 24: 0.93 })]), 'half'); // hips at the bottom edge
  assert.equal(framingOf([pose({ 11: 0.2, 12: 0.2, 23: 0.5, 24: 0.5, 25: 0.7 })]), 'full');
  assert.equal(framingOf([pose({ 11: 0.2, 12: 0.2, 23: 0.45, 24: 0.46 })]), 'full'); // knees hidden by a long skirt
});

test('flags photos the try-on cannot read', () => {
  assert.equal(framingOf([]), 'none');
  assert.equal(framingOf([pose({ 11: 0.3 }), pose({ 12: 0.3 })]), 'multiple');
  assert.equal(framingOf([pose({ 23: 0.5, 24: 0.5 })]), 'unclear'); // no shoulders
});

test('only outfits that reach below the waist need a full-body photo', () => {
  assert.equal(needsFullBody('lehenga'), true);
  assert.equal(needsFullBody('maxi'), true);
  assert.equal(needsFullBody('blazer'), false);
  assert.equal(needsFullBody(undefined), false);
});
