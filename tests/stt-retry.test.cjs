const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const appSource = readFileSync(resolve(__dirname, '../app.js'), 'utf8');

function section(start, end) {
  const from = appSource.indexOf(start);
  const to = appSource.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`Missing app section: ${start}`);
  return appSource.slice(from, to);
}

function loadWithRetry() {
  const sandbox = { console: { warn() {} } };
  vm.createContext(sandbox);
  vm.runInContext(`
    let cancelled = false;
    class GroqQuotaError extends Error {}
    function isFatalApiError() { return false; }
    async function sleep() {}
    ${section('async function withRetry(', '// ─────')}
    globalThis.withRetry = withRetry;
    globalThis.GroqQuotaError = GroqQuotaError;
  `, sandbox);
  return sandbox;
}

test('does not resend audio after the Groq daily limit is exhausted', async () => {
  const { withRetry, GroqQuotaError } = loadWithRetry();
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls++; throw new GroqQuotaError('daily limit'); }),
    (err) => err instanceof GroqQuotaError,
  );
  assert.equal(calls, 1);
});

test('still retries transient failures', async () => {
  const { withRetry } = loadWithRetry();
  let calls = 0;
  const result = await withRetry(async () => {
    calls++;
    if (calls < 3) throw new Error('Failed to fetch');
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
});
