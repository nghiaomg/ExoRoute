import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fallbackChoiceFrom,
  fallbackValueFrom,
  formatUpstreamProviders,
  parseUpstreamProviders,
  upstreamProvidersProblem,
} from '../../../src/features/providers/models/openrouter-routing';

describe('OpenRouter routing editor helpers', () => {
  test('parses comma and newline lists, trims, and drops duplicates and blanks', () => {
    assert.deepEqual(parseUpstreamProviders(' deepinfra/fp4 ,\n together, deepinfra/fp4,, '), ['deepinfra/fp4', 'together']);
    assert.deepEqual(parseUpstreamProviders('   '), []);
  });

  test('flags too many providers and slugs with unsupported characters', () => {
    assert.equal(upstreamProvidersProblem(['deepinfra/fp4', 'together']), null);
    assert.equal(upstreamProvidersProblem(['bad slug']), 'invalid_slug');
    assert.equal(upstreamProvidersProblem(['a'.repeat(129)]), 'invalid_slug');
    assert.equal(upstreamProvidersProblem(Array.from({ length: 33 }, (_, index) => `p${index}`)), 'too_many');
  });

  test('maps fallback choice to and from the saved boolean', () => {
    assert.equal(fallbackValueFrom('allow'), true);
    assert.equal(fallbackValueFrom('deny'), false);
    assert.equal(fallbackValueFrom('default'), null);
    assert.equal(fallbackChoiceFrom(true), 'allow');
    assert.equal(fallbackChoiceFrom(false), 'deny');
    assert.equal(fallbackChoiceFrom(null), 'default');
    assert.equal(fallbackChoiceFrom(undefined), 'default');
  });

  test('formats saved providers for the input', () => {
    assert.equal(formatUpstreamProviders(['deepinfra/fp4', 'together']), 'deepinfra/fp4, together');
    assert.equal(formatUpstreamProviders(null), '');
  });
});
