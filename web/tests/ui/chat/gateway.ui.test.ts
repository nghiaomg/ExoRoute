import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { gatewayModels, streamGatewayChat } from '../../../src/lib/api/endpoints/gateway-chat';
import ChatRouteControls from '../../../src/features/chat/ChatRouteControls';
import { tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

afterEach(() => { cleanupSolid(); vi.unstubAllGlobals(); });

describe('chat through the gateway', () => {
  test('streams an OpenAI-style reply with the pasted key', async () => {
    const chunks = [
      { model: 'combo', choices: [{ delta: { reasoning_content: 'hm' } }] },
      { model: 'combo', choices: [{ delta: { content: 'hello' }, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 3, completion_tokens: 1 } },
    ].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
    const fetchMock = vi.fn().mockResolvedValue(new Response(chunks, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const seen: string[] = [];
    let done: unknown;
    await streamGatewayChat('secret-key', { provider_id: 'gateway', model: 'combo', message: 'hi', history: [{ role: 'assistant', text: 'before' }] }, {
      onTextDelta: (delta) => seen.push(delta),
      onReasoningDelta: (delta) => seen.push(delta),
      onDone: (value) => { done = value; },
      onError: (message) => seen.push(`error ${message}`),
    });
    expect(seen).toEqual(['hm', 'hello']);
    expect(done).toMatchObject({ input_tokens: 3, output_tokens: 1, finish_reason: 'stop' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer secret-key');
    expect(JSON.parse(init.body).messages).toEqual([{ role: 'assistant', content: 'before' }, { role: 'user', content: 'hi' }]);
  });

  test('reports the gateway error of a refused key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'invalid API key' } }), { status: 401 })));
    await expect(gatewayModels('bad')).rejects.toThrow('invalid API key');
  });

  test('connects with the pasted key and does not keep it in the field', async () => {
    const onConnect = vi.fn();
    render(ChatRouteControls, { props: { viaGateway: true, connected: false, busy: false, tr, onRoute: () => {}, onConnect } });
    const input = screen.getByLabelText('Gateway API key') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'k-1' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onConnect).toHaveBeenCalledWith('k-1');
    expect(input.value).toBe('');
  });
});
