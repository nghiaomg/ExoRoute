export type ErrorPayload = { detail: string; code: string; mustChangePassword: boolean };

export function announceMustChangePassword(path: string, payload: ErrorPayload): void {
  if (typeof window !== 'undefined' && path !== '/auth/login' && payload.mustChangePassword) {
    window.dispatchEvent(new Event('exoroute:password-change-required'));
  }
}

export class ApiError extends Error {
  status: number;
  code: string;
  mustChangePassword: boolean;
  invalidCurrentPassword: boolean;
  retryAfterSeconds: number;
  timedOut: boolean;

  constructor(message: string, status: number, mustChangePassword = false, invalidCurrentPassword = false, code = '', retryAfterSeconds = 0, timedOut = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.mustChangePassword = mustChangePassword;
    this.invalidCurrentPassword = invalidCurrentPassword;
    this.retryAfterSeconds = retryAfterSeconds;
    this.timedOut = timedOut;
  }
}

export function parseRetryAfterSeconds(value: string | null): number {
  if (!value) return 0;
  const numericValue = Number(value);
  if (Number.isFinite(numericValue) && numericValue >= 0) {
    return Math.min(3600, Math.ceil(numericValue));
  }
  const retryAt = Date.parse(value);
  if (!Number.isFinite(retryAt)) return 0;
  return Math.min(3600, Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
}

export async function readErrorPayload(response: Response): Promise<ErrorPayload> {
  try {
    const payload = await readBoundedJson<{ message?: string; must_change_password?: boolean; error?: string | { code?: string; message?: string; must_change_password?: boolean } }>(response, 64 * 1024);
    return {
      detail: payload.message ?? (typeof payload.error === 'string' ? payload.error : payload.error?.message ?? ''),
      code: typeof payload.error === 'object' && payload.error !== null ? payload.error.code ?? '' : '',
      mustChangePassword: payload.must_change_password === true
        || (typeof payload.error === 'object' && payload.error !== null && payload.error.must_change_password === true),
    };
  } catch {
    // The response may be empty or non-JSON.
    return { detail: '', code: '', mustChangePassword: false };
  }
}

export async function readBoundedJson<T>(response: Response, maxBytes: number): Promise<T> {
  if (!response.body) throw new Error('response body is empty');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - totalBytes) {
        await reader.cancel();
        throw new Error('response body exceeds the authentication response limit');
      }
      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

