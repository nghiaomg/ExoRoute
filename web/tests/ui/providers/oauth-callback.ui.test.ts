import { waitFor } from '@testing-library/dom';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderOAuthCallbackFlowSolid from '../../../src/features/providers/oauth/ProviderOAuthCallbackFlow';
import { providerApi, setAdminAccessToken } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key) => key;

afterEach(() => {
  cleanupSolid();
  vi.restoreAllMocks();
  setAdminAccessToken('');
  window.history.replaceState(null, '', '/');
});

describe('OAuth callback flow', () => {
  test('holds a callback until the admin session is ready, then refreshes Providers', async () => {
    const complete = vi.spyOn(providerApi, 'completeProviderAuthCallback').mockResolvedValue({
      flow_id: 'flow-1',
      provider_id: 'openai',
      status: 'connected',
    });
    const onNavigate = vi.fn();
    const onRefresh = vi.fn();
    const onNoticeChange = vi.fn();
    const onNoticeToneChange = vi.fn();
    const [authVersion, setAuthVersion] = createSignal(0);
    const props = {
      tr,
      get authVersion() { return authVersion(); },
      mustChangePassword: false,
      onNavigate,
      onRefresh,
      notice: '',
      noticeTone: 'info' as const,
      onNoticeChange,
      onNoticeToneChange,
    };

    const callbackUrl = `${window.location.origin}/callback?code=oauth-code&state=state-1`;
    window.history.replaceState(null, '', callbackUrl);
    renderSolid(ProviderOAuthCallbackFlowSolid, props);
    await waitFor(() => expect(window.location.pathname).toBe('/providers'));
    expect(complete).not.toHaveBeenCalled();

    setAdminAccessToken('admin-session', 600);
    setAuthVersion(1);
    await waitFor(() => expect(complete).toHaveBeenCalledWith(callbackUrl));
    expect(onNoticeChange).toHaveBeenCalledWith('Provider sign-in completed and the account is connected.');
    expect(onNoticeToneChange).toHaveBeenCalledWith('success');
    expect(onNavigate).toHaveBeenCalledWith('providers', false);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
