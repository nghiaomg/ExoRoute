import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProxyEndpointEditorSolid from '../../../src/features/proxies/ProxyEndpointEditor';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';
import type { Translate } from '../../../src/lib/format';
import type { ProxyEndpoint } from '../../../src/lib/types';
const tr: Translate = (k) => k;
const endpoint: ProxyEndpoint = { endpoint_id: 'e1', url: 'http://10.0.0.1:8080', priority: 0, enabled: true };
afterEach(() => cleanupSolid());

describe('proxy endpoint mode toggle', () => {
  test('active segment exposes aria-pressed and data-active, click switches mode', async () => {
    const onChange = vi.fn();
    renderSolid(ProxyEndpointEditorSolid, { endpoint, index: 0, tr, optionsState: { options: [], loading: false, query: '', hasMore: false, onSearch: () => {}, onMore: () => {} }, onChange, onMove: () => {}, onRemove: () => {} });
    const url = screen.getByRole('button', { name: 'Proxy URL' });
    const embed = screen.getByRole('button', { name: 'Embed proxy group' });
    expect(url.getAttribute('data-active')).toBe('true');
    expect(url.getAttribute('aria-pressed')).toBe('true');
    expect(embed.getAttribute('data-active')).toBe('false');
    expect(embed.getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(embed);
    expect(onChange).toHaveBeenCalled();
  });
});
