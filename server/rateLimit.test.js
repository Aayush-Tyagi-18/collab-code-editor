const test = require('node:test');
const assert = require('node:assert');
const { createRateLimiter } = require('./rateLimit');

test('allows up to the limit, then refuses', () => {
  const allow = createRateLimiter({ limit: 2, windowMs: 1000, now: () => 0 });
  assert.strictEqual(allow('a'), true);
  assert.strictEqual(allow('a'), true);
  assert.strictEqual(allow('a'), false);
});

test('keys are counted separately', () => {
  const allow = createRateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
  assert.strictEqual(allow('a'), true);
  assert.strictEqual(allow('b'), true);
});

test('allows again once the window has passed', () => {
  let t = 0;
  const allow = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t });
  assert.strictEqual(allow('a'), true);
  assert.strictEqual(allow('a'), false);
  t = 1001;
  assert.strictEqual(allow('a'), true);
});
