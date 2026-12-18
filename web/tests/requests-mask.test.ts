import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import {
  countMaskedColumns,
  DEFAULT_MASKED_COLUMNS,
  maskTextValue,
  type MaskedColumnsState,
} from '../src/features/requests/request.mask';

test('maskTextValue masks text up to a maximum of 3 asterisks', () => {
  assert.equal(maskTextValue(null), '—');
  assert.equal(maskTextValue(undefined), '—');
  assert.equal(maskTextValue(''), '—');
  assert.equal(maskTextValue('   '), '—');
  assert.equal(maskTextValue('—'), '—');
  assert.equal(maskTextValue('a'), '*');
  assert.equal(maskTextValue('ab'), '**');
  assert.equal(maskTextValue('abc'), '***');
  assert.equal(maskTextValue('abcd'), '***');
  assert.equal(maskTextValue('combo-123'), '***');
  assert.equal(maskTextValue('my-super-long-custom-combo-name'), '***');
});

test('countMaskedColumns counts active masked columns correctly', () => {
  assert.equal(countMaskedColumns(DEFAULT_MASKED_COLUMNS), 0);

  const oneMasked: MaskedColumnsState = { ...DEFAULT_MASKED_COLUMNS, alias: true };
  assert.equal(countMaskedColumns(oneMasked), 1);

  const allMasked: MaskedColumnsState = {
    alias: true,
    cost: true,
    key: true,
    model: true,
    provider: true,
    sensitive: false,
    status: true,
    tokens: true,
  };
  assert.equal(countMaskedColumns(allMasked), 7);

  const sensitive: MaskedColumnsState = { ...DEFAULT_MASKED_COLUMNS, sensitive: true };
  assert.equal(countMaskedColumns(sensitive), 7, 'sensitive implies every maskable column');
});
