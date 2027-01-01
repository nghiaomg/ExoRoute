import { getIntlLocale, t, type Locale } from './i18n';
import type { RequestStatistics } from './types';
import { statisticsApi } from './api/statistics';
import { storageGet, storageSetBestEffort } from './storage';

export const FAILURE_RATE_THRESHOLD = 90;
export const FAILURE_RATE_MIN_REQUESTS = 20;
export const FAILURE_RATE_RANGE: RequestStatistics['range'] = '1d';
export const FAILURE_RATE_POLL_MS = 60_000;

const DISMISSED_STORAGE_KEY = 'exoroute.failure-alert-dismissed';

export interface FailureAlert {
  
  incidentId: string;
  successRate: number;
  failures: number;
  total: number;
}

export function shouldAlertFailureRate(statistics: Pick<RequestStatistics, 'success_rate' | 'total_requests'>): boolean {
  if (!Number.isFinite(statistics.success_rate) || !Number.isFinite(statistics.total_requests)) return false;
  if (statistics.total_requests < FAILURE_RATE_MIN_REQUESTS) return false;
  return statistics.success_rate < FAILURE_RATE_THRESHOLD;
}

function readDismissed(): string | null {
  try {
    const raw = storageGet(DISMISSED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'string' && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function dismissFailureAlert(incidentId: string): void {
  try {
    storageSetBestEffort(DISMISSED_STORAGE_KEY, JSON.stringify(incidentId));
  } catch {

  }
}

export interface FailureCheckOptions {
  stats?: () => Promise<RequestStatistics>;
}

export async function checkFailureRate(options: FailureCheckOptions = {}): Promise<FailureAlert | null> {
  let statistics: RequestStatistics;
  try {
    statistics = options.stats ? await options.stats() : await statisticsApi.statistics(FAILURE_RATE_RANGE);
  } catch {
    return null;
  }
  if (!shouldAlertFailureRate(statistics)) return null;
  if (readDismissed() === statistics.as_of) return null;
  return {
    incidentId: statistics.as_of,
    successRate: statistics.success_rate,
    failures: statistics.failures,
    total: statistics.total_requests,
  };
}

export const ERROR_RATE_WARN = 0.05;
export const ERROR_RATE_FAIL = 0.5;

export function errorRate(failures: number, total: number): number {
  return total > 0 ? failures / total : 0;
}

export function errorRateTone(failures: number, total: number): 'ok' | 'warn' | 'fail' {
  const rate = errorRate(failures, total);
  if (rate >= ERROR_RATE_FAIL) return 'fail';
  return rate >= ERROR_RATE_WARN ? 'warn' : 'ok';
}

export function formatFailureRate(alert: FailureAlert, locale: Locale): string {
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(errorRate(alert.failures, alert.total));
}

export function failureAlertMessage(alert: FailureAlert, locale: Locale): string {
  return t(
    locale,
    'Failure rate is {rate} over the last day ({failures} of {total} requests).',
    {
      rate: formatFailureRate(alert, locale),
      failures: new Intl.NumberFormat(getIntlLocale(locale)).format(alert.failures),
      total: new Intl.NumberFormat(getIntlLocale(locale)).format(alert.total),
    },
  );
}
