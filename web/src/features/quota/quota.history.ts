import type { QuotaHistoryPoint } from '../../lib/types';

export interface QuotaHistorySeries {
  id: string;
  label: string;
  readings: Array<{ minute: number; remaining: number }>;
}

/** One series per quota, in the order the quotas first appear. */
export function historySeries(points: readonly QuotaHistoryPoint[]): QuotaHistorySeries[] {
  const series = new Map<string, QuotaHistorySeries>();
  for (const point of points) {
    for (const quota of point.quotas) {
      let entry = series.get(quota.id);
      if (!entry) {
        entry = { id: quota.id, label: quota.label, readings: [] };
        series.set(quota.id, entry);
      }
      entry.readings.push({ minute: point.minute, remaining: quota.remaining_percent });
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
