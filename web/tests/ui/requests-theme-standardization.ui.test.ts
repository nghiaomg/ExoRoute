import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../src/features/requests/DashboardRequestsPage';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import { statisticsFixture } from './support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from './ui-test-utils';

const source = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('requests design-system standardization', () => {
  test('the detail view uses semantic dialog and canonical spacing', () => {
    const text = source('src/components/ui/RequestDetailDrawer.tsx');
    expect(text).toContain('request-detail-drawer');
    expect(text).toContain('modal-heading drawer-header');
    expect(text).toContain('class="modal-body"');
    expect(source('src/features/requests/DashboardRequestsPage.tsx')).toContain('RequestDetailDrawerSolid');
  });
  test('the visibility menu uses shared classes and theme tokens only', () => {
    const text = source('src/features/requests/DashboardRequestsPage.tsx');
    expect(source('src/features/requests/RequestColumnVisibilityMenu.tsx')).toContain('req-vis-dropdown');
    expect(text).toContain('RequestColumnVisibilityMenu');
    expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
  test('an empty request list does not mount a detail drawer', async () => {
    vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
    const requests = vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], next_cursor: null, page_size: 50 });
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());
    render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
    await waitFor(() => expect(requests).toHaveBeenCalled());
    expect(document.querySelector('dialog.request-detail-drawer')).toBeNull();
  });
});
