import { getStoredLocale, t } from '../../i18n';

const MAX_FRAME_CHARS = 256 * 1024;
const MAX_TOTAL_CHARS = 2 * 1024 * 1024;
const IDLE_TIMEOUT_MS = 150_000;
const SEPARATOR = /\r\n\r\n|\n\n|\r\r/;

function parseFrame(frame: string): { event: string; data: string } | null {
  let event = '';
  const data: string[] = [];
  for (const line of frame.split(/\r\n|\r|\n/)) {
    if (!line || line.startsWith(':')) continue;
    const separator = line.indexOf(':');
    const field = separator < 0 ? line : line.slice(0, separator);
    let value = separator < 0 ? '' : line.slice(separator + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  return data.length ? { event, data: data.join('\n') } : null;
}

/**
 * Reads a bounded reply stream. `onFrame` returns true once the reply is
 * complete; a stream that ends, stalls or overflows before that is reported
 * through `onError` exactly once.
 */
export async function readSseFrames(
  body: ReadableStream<Uint8Array>,
  onFrame: (event: string, data: string) => boolean,
  onError: (message: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const localized = (message: string): string => t(getStoredLocale(), message);
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let totalBytes = 0;
  let finished = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const armIdleTimer = (): void => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { void reader.cancel().catch(() => undefined); }, IDLE_TIMEOUT_MS);
  };
  const fail = (message: string): void => {
    if (finished) return;
    finished = true;
    onError(localized(message));
  };
  const dispatch = (raw: string): void => {
    const frame = parseFrame(raw);
    if (frame && onFrame(frame.event, frame.data)) finished = true;
  };
  const tooLarge = async (): Promise<void> => {
    await reader.cancel().catch(() => undefined);
    fail('The chat reply exceeded the size limit.');
  };

  armIdleTimer();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > MAX_TOTAL_CHARS - totalBytes) return await tooLarge();
      totalBytes += value.byteLength;
      pending += decoder.decode(value, { stream: true });
      armIdleTimer();
      let match: RegExpExecArray | null;
      while ((match = SEPARATOR.exec(pending)) !== null) {
        const frame = pending.slice(0, match.index);
        pending = pending.slice(match.index + match[0].length);
        if (frame.length > MAX_FRAME_CHARS) return await tooLarge();
        dispatch(frame);
        if (finished) return;
      }
    }
    if (pending.trim()) dispatch(pending);
    fail('The chat stream ended unexpectedly.');
  } catch {
    fail(signal?.aborted ? 'Generation stopped.' : 'The chat stream ended unexpectedly.');
  } finally {
    if (idleTimer !== null) clearTimeout(idleTimer);
    try {
      reader.releaseLock();
    } catch {
      // A cancelled reader may already be released.
    }
  }
}
