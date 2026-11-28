import test from 'node:test';
import assert from 'node:assert/strict';
import { media } from '../src/media.js';

test('media', () => {
  assert.equal(media(2, 4), 3);
});
