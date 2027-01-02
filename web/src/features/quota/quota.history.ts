import type { QuotaHistoryPoint } from '../../lib/types';

export interface QuotaHistorySeries {
  id: string;
  label: string;
  readings: Array<{ minute: number; remaining: number }>;
  /** Next reset reported by the newest reading, in unix seconds. */
  resetAt: number | null;
}

/** One series per quota, in the order the quotas first appear. */
export function historySeries(points: readonly QuotaHistoryPoint[]): QuotaHistorySeries[] {
  const series = new Map<string, QuotaHistorySeries>();
  for (const point of points) {
    for (const quota of point.quotas) {
      let entry = series.get(quota.id);
      if (!entry) {
        entry = { id: quota.id, label: quota.label, readings: [], resetAt: null };
        series.set(quota.id, entry);
      }
      entry.readings.push({ minute: point.minute, remaining: quota.remaining_percent });
      entry.resetAt = quota.reset_at ?? null;
    }
  }
  return [...series.values()];
}

/** SVG polyline points on a 100×40 view box; the vertical axis is always 0–100%. */
export function historyLine(readings: QuotaHistorySeries['readings']): string {
  const first = readings[0]?.minute ?? 0;
  const span = Math.max(1, (readings[readings.length - 1]?.minute ?? 0) - first);
  return readings
    .map(({ minute, remaining }) => `${(((minute - first) / span) * 100).toFixed(2)},${(40 - (remaining / 100) * 40).toFixed(2)}`)
    .join(' ');
}

const MIN_SPAN_MINUTES = 60;
const MIN_READINGS = 3;
const RECENT_MINUTES = 6 * 60;

export type QuotaForecast =
  | { kind: 'unknown' }
  | { kind: 'steady' }
  | { kind: 'lasts'; hoursLeft: number }
  | { kind: 'runsOut'; hoursLeft: number };

/**
 * Projects the recent consumption rate forward. Only readings since the last
 * reset (a rise in remaining quota) and within the recent window count.
 */
export function forecast(series: QuotaHistorySeries, nowMinute: number): QuotaForecast {
  const { readings, resetAt } = series;
  let start = readings.length - 1;
  while (start > 0 && readings[start - 1].remaining >= readings[start].remaining && readings[readings.length - 1].minute - readings[start - 1].minute <= RECENT_MINUTES) start -= 1;
  const first = readings[start];
  const last = readings[readings.length - 1];
  if (!last || readings.length - start < MIN_READINGS || last.minute - first.minute < MIN_SPAN_MINUTES) return { kind: 'unknown' };
  const perMinute = (first.remaining - last.remaining) / (last.minute - first.minute);
  if (perMinute <= 0) return { kind: 'steady' };
  const minutesLeft = Math.max(0, last.remaining / perMinute - (nowMinute - last.minute));
  const hoursLeft = Math.round((minutesLeft / 60) * 10) / 10;
  const resetsFirst = resetAt != null && resetAt / 60 <= nowMinute + minutesLeft;
  return { kind: resetsFirst ? 'lasts' : 'runsOut', hoursLeft };
}

export interface UpcomingReset {
  provider: string;
  account: string;
  label: string;
  resetAt: number;
}

interface ResetSource {
  provider: { name: string };
  accountViews: ReadonlyArray<{ account: { name: string }; quotas: ReadonlyArray<{ label: string; reset_at?: number | null; uncapped?: boolean }> }>;
}

/** The soonest future resets across every loaded account. */
export function upcomingResets(views: readonly ResetSource[], nowSeconds: number, limit = 12): UpcomingReset[] {
  return views
    .flatMap((view) => view.accountViews.flatMap((entry) => entry.quotas
      .filter((quota) => !quota.uncapped && quota.reset_at != null && quota.reset_at > nowSeconds)
      .map((quota) => ({ provider: view.provider.name, account: entry.account.name, label: quota.label, resetAt: quota.reset_at as number }))))
    .sort((a, b) => a.resetAt - b.resetAt)
    .slice(0, limit);
}
