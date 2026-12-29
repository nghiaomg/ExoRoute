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

// The dashboard is served by the gateway itself, so the page origin is the gateway
// origin. This is the real scheme, host and port, including a domain behind a reverse proxy.
export function gatewayOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return window.location.origin;
  }
  return 'http://127.0.0.1:8686';
}

export function gatewayBaseUrl(): string {
  return `${gatewayOrigin()}/v1`;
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

export function parseUtcTimestamp(value: string): Date {
  const trimmed = value.trim();
  if (!trimmed) return new Date(Number.NaN);
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    return new Date(trimmed.replace(' ', 'T'));
  }
  return new Date(`${trimmed.replace(' ', 'T')}Z`);
}

export function formatRequestTime(value: string, locale: Locale): string {
  const date = parseUtcTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getIntlLocale(locale), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date);
}

export function requestDurationMs(request: RequestLog | RequestLiveRow, liveClockMs: number): number | null {
  if (isLiveRequest(request)) return Math.max(0, liveClockMs - request.started_at_ms);
  return request.duration_ms != null && Number.isFinite(request.duration_ms) ? request.duration_ms : null;
}

export function requestDuration(request: RequestLog | RequestLiveRow, liveClockMs: number, locale: Locale = 'en'): string {
  const ms = requestDurationMs(request, liveClockMs);
  if (ms == null) return '—';
  return new Intl.NumberFormat(getIntlLocale(locale), { style: 'unit', unit: 'millisecond', unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(ms);
}

export function formatCount(value: number | null | undefined, locale: Locale): string {
  return value == null || !Number.isFinite(value) ? '—' : numberFormatter(locale).format(value);
}

export function formatTokenCount(value: number | undefined, locale: Locale): string {
  return formatCount(value, locale);
}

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

export function formatCostMicroUsd(value: number | null | undefined, locale?: Locale): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const intl = getIntlLocale(locale ?? 'en');
  if (value <= 0) return new Intl.NumberFormat(intl, { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(0);
  return new Intl.NumberFormat(intl, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(value / 1_000_000);
}
