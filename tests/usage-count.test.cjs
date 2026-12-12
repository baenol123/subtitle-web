const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

const fnUrl = pathToFileURL(resolve(__dirname, '../functions/api/count.js')).href;

function fakeKv() {
  const store = new Map();
  return {
    store,
    async get(key, type) {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(key, value) { store.set(key, value); },
  };
}

function post(body) {
  return new Request('https://makesubtitles.com/api/count', { method: 'POST', body });
}

test('count adds one run and the file count to today\'s KST key', async () => {
  const { onRequestPost, kstDay } = await import(fnUrl);
  const STATS = fakeKv();
  assert.equal((await onRequestPost({ request: post('3'), env: { STATS } })).status, 204);
  assert.equal((await onRequestPost({ request: post('1'), env: { STATS } })).status, 204);
  assert.deepEqual(JSON.parse(STATS.store.get(`day:${kstDay()}`)), { runs: 2, files: 4 });
  assert.equal(STATS.store.size, 1);
});

test('count rejects anything but a small positive integer and stores nothing', async () => {
  const { onRequestPost } = await import(fnUrl);
  const STATS = fakeKv();
  for (const body of ['', '0', '-1', '2.5', 'abc', '1001', 'gsk_secret']) {
    assert.equal((await onRequestPost({ request: post(body), env: { STATS } })).status, 400, body);
  }
  assert.equal(STATS.store.size, 0);
});

test('count is a no-op without a KV binding', async () => {
  const { onRequestPost } = await import(fnUrl);
  assert.equal((await onRequestPost({ request: post('2'), env: {} })).status, 204);
});

test('kstDay rolls over at midnight Korea time', async () => {
  const { kstDay } = await import(fnUrl);
  assert.equal(kstDay(new Date('2026-12-12T14:59:59Z')), '2026-12-12');
  assert.equal(kstDay(new Date('2026-12-12T15:00:00Z')), '2026-12-13');
});

test('app sends only the completed file count, same-origin, after results', () => {
  const app = readFileSync(resolve(__dirname, '../app.js'), 'utf8');
  const fn = app.slice(app.indexOf('function reportUsage('), app.indexOf('async function run()'));
  assert.match(fn, /fetch\('\/api\/count'/);
  assert.match(fn, /body: String\(Math\.min\(fileCount, 1000\)\)/);
  assert.doesNotMatch(fn, /localStorage|Key\(|fileName|\.name\b/);
  assert.match(app, /const okResults = allResults\.filter\(\(r\) => !r\.error\);\n  reportUsage\(okResults\.length\);/);
});

test('reportUsage stays silent off the production host', () => {
  const { loadApp } = require('./helpers/load-app.cjs');
  const calls = [];
  const app = loadApp({ location: { hostname: 'localhost' }, fetch: (...a) => { calls.push(a); return Promise.resolve(); } });
  app.reportUsage(3);
  assert.equal(calls.length, 0);
  const prod = loadApp({ location: { hostname: 'makesubtitles.com' }, fetch: (...a) => { calls.push(a); return Promise.resolve(); } });
  prod.reportUsage(0);
  assert.equal(calls.length, 0);
  prod.reportUsage(2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/count');
  assert.equal(calls[0][1].body, '2');
});
