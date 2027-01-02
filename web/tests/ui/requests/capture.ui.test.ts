import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import CapturedContentPanel from '../../../src/components/ui/CapturedContentPanel';
import { ApiError } from '../../../src/lib/api/core';
import { requestApi } from '../../../src/lib/api/endpoints/requests';
import { replyText } from '../../../src/lib/requests/reply-text';
import { tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('captured request content', () => {
  test('replays the captured body under another model and shows both replies', async () => {
    vi.spyOn(requestApi, 'capture').mockResolvedValue({
      protocol: 'chat_completions', request: '{"model":"a","stream":true,"messages":[]}',
      response: 'data: {"choices":[{"delta":{"content":"old "}}]}\n\ndata: {"choices":[{"delta":{"content":"reply"}}]}\n\ndata: [DONE]\n\n',
      request_truncated: false, response_truncated: false, created_at: 1, expires_at: 2,
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: 'b' }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'new reply' } }] })));
    vi.stubGlobal('fetch', fetchMock);
    render(CapturedContentPanel, { props: { id: 'row-1', tr } });

    await waitFor(() => expect(screen.getByText('old reply')).toBeTruthy());
    await fireEvent.input(screen.getByLabelText('Gateway API key'), { target: { value: 'k' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => screen.getByRole('button', { name: 'Replay' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Replay' }));

    await waitFor(() => expect(screen.getByText('new reply')).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ model: 'b', stream: false, messages: [] });
  });

  test('says when nothing was captured', async () => {
    vi.spyOn(requestApi, 'capture').mockRejectedValue(new ApiError('no captured content', 404));
    render(CapturedContentPanel, { props: { id: 'row-2', tr } });
    await waitFor(() => expect(screen.getByText(/Nothing was captured/)).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('reads text from Responses and Messages replies', () => {
    expect(replyText('{"output":[{"content":[{"type":"output_text","text":"r"}]}]}')).toBe('r');
    expect(replyText('{"content":[{"type":"text","text":"m"}]}')).toBe('m');
    expect(replyText('event: x\ndata: {"type":"content_block_delta","delta":{"text":"d"}}\n')).toBe('d');
  });
});
