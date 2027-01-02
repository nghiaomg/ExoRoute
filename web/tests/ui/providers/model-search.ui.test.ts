import { render, screen } from '../support/ui-testing-library';
import { describe, expect, test } from 'vitest';
import ProviderModelTests from '../../../src/features/providers/models/ProviderModelTests';
import type { Translate } from '../../../src/lib/format';
import type { Provider } from '../../../src/lib/types';
const tr: Translate = (k) => k;
const provider: Provider = { id: 'p1', adapter_id: 'p1', name: 'P', base_url: 'http://localhost', enabled: true, auth_type: 'none', preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'] };
describe('saved-model search', () => {
  test('the label owns the visible border and focus outline', () => {
    render(ProviderModelTests, { props: { provider, models: [{ provider_id: 'p1', model: 'm1' }], tr, onDeleteModel: async () => {} } });
    const input = screen.getByLabelText('Search saved models') as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    const wrapper = input.closest('label');
    expect(wrapper).toBeTruthy();
    expect(wrapper?.querySelector('svg')).toBeTruthy();
    expect(wrapper?.classList.contains('border')).toBe(true);
    expect(wrapper?.classList.contains('focus-within:outline-2')).toBe(true);
    const inputDecorations = [...input.classList].filter((token) =>
      /(?:^|:)(?:border|ring|outline)(?:-|$)/.test(token),
    );
    expect(inputDecorations).toEqual(['border-0', 'outline-none!']);
  });
});
