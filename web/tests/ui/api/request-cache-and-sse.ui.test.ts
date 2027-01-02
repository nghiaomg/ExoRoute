import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError, authorizedRequest, request } from '../../../src/lib/api/core';
import { createSseEventCoalescer, retryAfterDelayMs, streamAdminEvents } from '../../../src/lib/requests/sseClient';

describe('network speedup and SSE coalescing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('concurrent GETs share one in-flight request and reuse the cached payload', async () => {
    const first = request<{ ok: boolean }>('/same-endpoint');
    const second = request<{ ok: boolean }>('/same-endpoint');
    expect(first).toBe(second);

    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(1);

    const cached = await request<{ ok: boolean }>('/same-endpoint');
    expect(cached).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1501);
    await request<{ ok: boolean }>('/same-endpoint');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('force bypasses the 1.5s cache', async () => {
    await request('/forced');
    expect(fetch).toHaveBeenCalledTimes(1);
    await request('/forced', { force: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('mutations invalidate the GET cache', async () => {
    await request('/cached-value');
    expect(fetch).toHaveBeenCalledTimes(1);
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(null, { status: 204 }));
    await request('/mutate', { method: 'POST', body: JSON.stringify({ value: 1 }) });
    await request('/cached-value');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  test('a 429 arms a global cooldown that blocks further fetches until Retry-After expires', async () => {
    // Fake timers from the start so the cooldown expiry can be driven
    // deterministically with setSystemTime. The setup installs fake timers
    // only in beforeEach via vi.useFakeTimers(); the real-time flows above
    // (cache) use advanceTimersByTime, never the wall clock.
    const startedAt = Date.now();
    const retryAfterSeconds = 60;
    const baseFetchCalls = (fetch as ReturnType<typeof vi.fn>).mock.calls.length;
    // First call: server rate limit with a 60s Retry-After.
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(
      JSON.stringify({ error: { code: 'rate_limited', message: 'admin API rate limit exceeded' } }),
      { status: 429, headers: { 'content-type': 'application/json', 'Retry-After': String(retryAfterSeconds) } },
    ));
    await expect(request('/api-keys')).rejects.toMatchObject({ status: 429 });
    expect(fetch).toHaveBeenCalledTimes(baseFetchCalls + 1);

    // Every further admin request (read or mutation, direct or via
    // authorizedRequest) is rejected locally without touching the network.
    await expect(request<{ ok: boolean }>('/providers', { force: true })).rejects.toMatchObject({ status: 429, retryAfterSeconds: 60, code: 'rate_limited' });
    await expect(request('/api-keys', { method: 'POST', body: '{}' })).rejects.toMatchObject({ status: 429 });
    await expect(authorizedRequest('/statistics')).rejects.toBeInstanceOf(ApiError);
    expect(fetch).toHaveBeenCalledTimes(baseFetchCalls + 1);

    // Auth endpoints stay reachable so the user can still sign in.
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(
      JSON.stringify({ authenticated: true, access_token: 'tok', access_expires_in_seconds: 600, must_change_password: false }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    const authResponse = await authorizedRequest('/auth/refresh', { method: 'POST' });
    expect(authResponse.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(baseFetchCalls + 2);

    // After the cooldown expires requests flow again.
    vi.setSystemTime(startedAt + (retryAfterSeconds + 1) * 1000);
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    await expect(request('/providers', { force: true })).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(baseFetchCalls + 3);
  });

  test('SSE coalescer emits one trailing event for a burst and pauses while hidden', () => {
    const handler = vi.fn();
    const coalescer = createSseEventCoalescer(handler, { delayMs: 10 });

    for (let index = 0; index < 100; index += 1) {
      coalescer.handle('refresh', String(index));
    }
    expect(handler).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenLastCalledWith('refresh', '99');

    const hiddenHandler = vi.fn();
    const hiddenCoalescer = createSseEventCoalescer(hiddenHandler, { delayMs: 10 });
    Object.defineProperty(document, 'hidden', { value: true, configurable: true, writable: true });
    hiddenCoalescer.handle('refresh', 'hidden');
    vi.advanceTimersByTime(20);
    expect(hiddenHandler).not.toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true, writable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10);
    expect(hiddenHandler).toHaveBeenCalledTimes(1);

    coalescer.dispose();
    hiddenCoalescer.dispose();
  });

  test('Retry-After parsing honors delta-seconds and HTTP-date with a cap', () => {
    expect(retryAfterDelayMs('12')).toBe(12_000);
    expect(retryAfterDelayMs('0')).toBe(0);
    expect(retryAfterDelayMs('999999')).toBe(300_000);
    expect(retryAfterDelayMs(null)).toBe(5_000);
    expect(retryAfterDelayMs('not-a-date')).toBe(5_000);
    const future = new Date(Date.now() + 20_000).toUTCString();
    const parsed = retryAfterDelayMs(future);
    expect(parsed).toBeGreaterThan(15_000);
    expect(parsed).toBeLessThanOrEqual(20_000);
  });

  test('SSE client waits Retry-After after 429 instead of the 500ms backoff', async () => {
    const controller = new AbortController();
    let first = true;
    const authorizedRequest = vi.fn(async () => {
      if (first) {
        first = false;
        return new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'slow down' } }), {
          status: 429,
          headers: { 'Retry-After': '8', 'content-type': 'application/json' },
        });
      }
      return new Response('event: refresh\ndata: {}\n\n', {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    });
    const statuses: string[] = [];
    const done = streamAdminEvents('/requests/events', vi.fn(), controller.signal, 1024, {
      authorizedRequest,
      readErrorPayload: async (response) => {
        const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
        return { detail: payload.error?.message ?? '', code: '', mustChangePassword: false };
      },
      announceMustChangePassword: vi.fn(),
      invalidateAdminAccess: vi.fn(),
    }, (state) => { statuses.push(state); });

    await vi.waitFor(() => expect(authorizedRequest).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(500);
    expect(authorizedRequest).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(7_499);
    expect(authorizedRequest).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(authorizedRequest).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(statuses).toContain('connected'));
    controller.abort();
    await done;
  });
});
