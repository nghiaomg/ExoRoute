import { parseUtcTimestamp } from '../../lib/format';
import { getIntlLocale, type Locale } from '../../lib/i18n';
import type { SeriesPoint } from '../../lib/types';

const VIEW_WIDTH = 100;
const VIEW_HEIGHT = 48;
const PADDING = 4;

export interface SparklineSeries {
  values: number[];
  starts: string[];
}

export interface SparklineGeometry {
  line: string;
  area: string;
  min: number;
  max: number;
}

export function sparklineSeries(
  points: readonly SeriesPoint[],
  value: (point: SeriesPoint) => number,
  keep: (point: SeriesPoint) => boolean = () => true,
): SparklineSeries {
  const values: number[] = [];
  const starts: string[] = [];
  for (const point of points) {
    if (!keep(point)) continue;
    const next = value(point);
    values.push(Number.isFinite(next) ? next : 0);
    starts.push(point.start);
  }
  return { values, starts };
}

export function sparklineGeometry(values: readonly number[]): SparklineGeometry | null {
  if (values.length < 2) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const step = VIEW_WIDTH / (values.length - 1);
  const coordinates = values.map((value, index) => {
    const x = index * step;
    const y = span === 0 ? VIEW_HEIGHT / 2 : PADDING + (VIEW_HEIGHT - 2 * PADDING) * (1 - (value - min) / span);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const line = coordinates.join(' ');
  return { line, area: `0,${VIEW_HEIGHT} ${line} ${VIEW_WIDTH},${VIEW_HEIGHT}`, min, max };
}

export function formatChartTime(value: string, locale: Locale): string {
  const date = parseUtcTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getIntlLocale(locale), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}
