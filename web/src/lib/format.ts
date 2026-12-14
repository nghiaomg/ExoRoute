import { getIntlLocale, type Locale } from './i18n';
import { isLiveRequest, type RequestLiveRow, type RequestLog } from './types';

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatFileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatUptime(seconds: number, tr: Translate): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days
    ? tr('{days}d {hours}h', { days, hours })
    : hours
      ? tr('{hours}h {minutes}m', { hours, minutes })
      : tr('{minutes}m', { minutes });
}

export function formatDate(value: string, locale: Locale): string {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  const dateLocale = getIntlLocale(locale);
  let formatter = dateFormatters.get(dateLocale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(dateLocale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    dateFormatters.set(dateLocale, formatter);
  }
  return formatter.format(date);
}

/// Gateway base URL for copyable snippets: the dashboard origin the user is
/// actually browsing (correct behind a TLS proxy or on a custom port), with
/// the loopback default only when no window origin exists (tests/SSR).
export function gatewayBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/v1`;
  }
  return 'http://127.0.0.1:8686/v1';
}

export function formatGatewayEndpoint(
  host?: unknown,
  port?: unknown,
  windowHost?: string | null,
): string {
  if (windowHost && windowHost.trim()) {
    return `${windowHost.trim()}/v1`;
  }
  const h = typeof host === 'string' && host.trim() ? host.trim() : '127.0.0.1';
  const p = (typeof port === 'number' || typeof port === 'string') && String(port).trim()
    ? String(port).trim()
    : '8686';
  return `${h}:${p}/v1`;
}

const numberFormatters = new Map<string, Intl.NumberFormat>();

function numberFormatter(locale: Locale): Intl.NumberFormat {
  const key = getIntlLocale(locale);
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(key);
    numberFormatters.set(key, formatter);
  }
  return formatter;
}

/// Timestamps stored by the gateway are UTC but may arrive without an explicit
/// offset (`YYYY-MM-DD HH:MM:SS` or `YYYY-MM-DDTHH:mm:ss`). Normalize them to
/// an unambiguous instant before parsing so they are never read as local time.
export function parseUtcTimestamp(value: string): Date {
  const trimmed = value.trim();
  if (!trimmed) return new Date(Number.NaN);
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    return new Date(trimmed.replace(' ', 'T'));
  }
  return new Date(`${trimmed.replace(' ', 'T')}Z`);
}

/// Single formatter for request-log rows: live SSE events and historical LMDB
/// rows both resolve to the browser's local time through one code path.
export function formatRequestTime(value: string, locale: Locale): string {
  const date = parseUtcTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getIntlLocale(locale), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date);
}

/// Numeric elapsed time for a row: live rows measure against the ticking clock,
/// a finished row uses the duration the gateway recorded. `null` means the row
/// does not report a duration (yet).
export function requestDurationMs(request: RequestLog | RequestLiveRow, liveClockMs: number): number | null {
  if (isLiveRequest(request)) return Math.max(0, liveClockMs - request.started_at_ms);
  return request.duration_ms != null && Number.isFinite(request.duration_ms) ? request.duration_ms : null;
}

/// Elapsed time for a row, or an em dash when the row has no duration.
/// The unit goes through Intl (millisecond) so locales with a localized
/// millisecond unit or a non-Latin ms rendering do not see a hard-coded "ms".
export function requestDuration(request: RequestLog | RequestLiveRow, liveClockMs: number, locale: Locale = 'en'): string {
  const ms = requestDurationMs(request, liveClockMs);
  if (ms == null) return '—';
  return new Intl.NumberFormat(getIntlLocale(locale), { style: 'unit', unit: 'millisecond', unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(ms);
}

/// Grouped digits for a dashboard counter, or an em dash when it is missing.
export function formatCount(value: number | null | undefined, locale: Locale): string {
  return value == null || !Number.isFinite(value) ? '—' : numberFormatter(locale).format(value);
}

/// Grouped digits for a token count, or an em dash when the gateway omitted it.
export function formatTokenCount(value: number | undefined, locale: Locale): string {
  return formatCount(value, locale);
}

/// Compact K/M/B/T notation for large dashboard token totals, e.g. 1460000000 -> "1.46B".
/// Values below 1000 keep grouped digits; decimals are capped at two and trailing
/// zeros are dropped ("1B", not "1.00B").
export function formatCompactTokenTotal(value: number | null | undefined, locale: Locale): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs < 1000) return numberFormatter(locale).format(value);
  const units: Array<[number, string]> = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [divisor, suffix] of units) {
    if (abs >= divisor) {
      const scaled = value / divisor;
      const text = new Intl.NumberFormat(getIntlLocale(locale), { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(scaled);
      return `${text}${suffix}`;
    }
  }
  return numberFormatter(locale).format(value);
}

const percentFormatters = new Map<string, Intl.NumberFormat>();

/// Percent rendering of a 0–100 rate with one decimal, or an em dash when unknown.
/// One decimal keeps near-perfect rates honest: 99.6% must not round to 100%.
export function formatHttpStatus(status: number, tr: Translate): string {
  return tr('HTTP {status}', { status });
}

export function formatPercent(value: number | null | undefined, locale: Locale): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const key = getIntlLocale(locale);
  let formatter = percentFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(key, { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 1 });
    percentFormatters.set(key, formatter);
  }
  return formatter.format(value / 100);
}

/// Micro-USD cost as a dollar string, or an em dash when the gateway omitted it.
export function formatCostMicroUsd(value: number | null | undefined, locale?: Locale): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const intl = getIntlLocale(locale ?? 'en');
  if (value <= 0) return new Intl.NumberFormat(intl, { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(0);
  return new Intl.NumberFormat(intl, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(value / 1_000_000);
}
