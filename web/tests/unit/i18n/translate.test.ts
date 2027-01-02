import assert from 'node:assert/strict';
import test from 'node:test';

test('prototype-polluting keys never throw and echo back', async () => {
  const { t } = await import('../../../src/lib/i18n');
  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(t('en', key), key, `Key "${key}" must echo back`);
    assert.equal(t('vi', key), key, `Key "${key}" must echo back for vi`);
  }
});

test('unknown locales fall back to English instead of throwing', async () => {
  const { t, getIntlLocale } = await import('../../../src/lib/i18n');
  const bogus = 'xx' as never;
  assert.equal(t(bogus, 'Overview'), 'Overview');
  assert.equal(t(bogus, '__proto__'), '__proto__');
  assert.equal(getIntlLocale(bogus), 'en-US');
  assert.equal(getIntlLocale('vi'), 'vi-VN');
});

test('translation interpolation never leaks prototype values', async () => {
  const { t } = await import('../../../src/lib/i18n');
  assert.equal(t('en', 'Loading {page}…', { page: '__proto__' }), 'Loading __proto__…');
  const poisoned = JSON.parse('{ "toString": "pwned" }');
  assert.equal(t('en', 'Loading {page}…', poisoned), 'Loading {page}…');
});

test('backend-controlled details are never treated as translation keys', async () => {
  const { localizedError } = await import('../../../src/lib/errors');
  const { ApiError } = await import('../../../src/lib/api');
  const tr = (key: string) => `TR:${key}`;
  assert.equal(localizedError(new ApiError('__proto__', 500), 'fallback', tr), '__proto__');
  assert.equal(localizedError(new ApiError('Overview', 500), 'fallback', tr), 'TR:Overview');
  assert.equal(
    localizedError(new ApiError('Request failed (418).', 418), 'fallback', tr),
    'Request failed (418).'
  );
});

test('saveLocale ignores values outside the locale allowlist', async () => {
  const { getStoredLocale, saveLocale } = await import('../../../src/lib/i18n');
  const storage = new Map<string, string>();
  const originalLocalStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
    },
    configurable: true,
    writable: true,
  });
  try {
    storage.clear();
    saveLocale('__proto__' as never);
    assert.equal(storage.get('exoroute.locale'), undefined);
    assert.equal(getStoredLocale(), 'en');
    saveLocale('vi');
    saveLocale('xx' as never);
    assert.equal(storage.get('exoroute.locale'), 'vi');
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  }
});

test('missing keys and missing plurals warn once instead of failing silently', async () => {
  const { t } = await import('../../../src/lib/i18n');
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { warnings.push(args.join(' ')); };
  try {
    // Unknown key echoes back but is reported.
    assert.equal(t('en', 'definitely-missing-key-xyz'), 'definitely-missing-key-xyz');
    assert.ok(warnings.some((w) => w.includes('definitely-missing-key-xyz')), 'missing key should warn');
    const before = warnings.length;
    assert.equal(t('en', 'definitely-missing-key-xyz'), 'definitely-missing-key-xyz');
    assert.equal(warnings.length, before, 'missing key warning should fire only once');
    // Count without any plural form warns about the missing plural.
    assert.equal(t('en', '{count} widgets', { count: 2 }), '2 widgets');
    assert.ok(warnings.some((w) => w.includes('{count} widgets')), 'missing plural should warn');
  } finally {
    console.warn = originalWarn;
  }
});

test('plural selection uses Intl plural categories per locale', async () => {
  const { t, ensureLocale } = await import('../../../src/lib/i18n');
  await Promise.all([ensureLocale('en'), ensureLocale('fr'), ensureLocale('ar'), ensureLocale('vi')]);
  // English: one vs other
  assert.equal(t('en', '{count} key', { count: 1 }), '1 key');
  assert.equal(t('en', '{count} key', { count: 2 }), '2 keys');
  // Vietnamese has only the other category.
  assert.match(t('vi', '{count} key', { count: 1 }), /^1 /);
  // French: 0 and 1 are singular (one).
  assert.match(t('fr', '{count} key', { count: 0 }), /^0 /);
  assert.match(t('fr', '{count} key', { count: 1 }), /^1 /);
  // Arabic has six categories; at least the mapped forms must not echo the raw key.
  for (const n of [0, 1, 2, 3, 11, 100]) {
    const out = t('ar', '{count} key', { count: n });
    assert.ok(out.startsWith(String(n)), `ar plural for ${n} should start with the count, got: ${out}`);
    assert.ok(!out.includes('{count}'), 'placeholder must be replaced');
  }
});

test('server error codes and known messages localize through the dictionary', async () => {
  const { localizedError } = await import('../../../src/lib/errors');
  const { ApiError } = await import('../../../src/lib/api');
  const { t } = await import('../../../src/lib/i18n');
  const trVi = (key: string, vars?: Record<string, string | number>) => t('vi', key, vars);
  // By code (new server contract)
  const busy = new ApiError('The database is busy. Retry this request shortly.', 503, false, false, 'database_busy');
  assert.notEqual(localizedError(busy, 'fallback', trVi), busy.message, 'busy error should be translated to Vietnamese');
  // By exact known message (older servers without codes)
  const legacy = new ApiError('An internal database operation failed.', 500);
  assert.match(localizedError(legacy, 'fallback', trVi), /cơ sở dữ liệu/i);
  // Unknown server detail is passed through untouched
  assert.equal(localizedError(new ApiError('some backend detail', 500), 'fallback', trVi), 'some backend detail');
});
