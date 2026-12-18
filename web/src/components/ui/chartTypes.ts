

import { formatPercent, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { StatisticsDimension } from '../../lib/types';

export interface BarRow {
  id: string;
  label: string;
  value: number;
  
  display: string;
  
  detail?: string[];
}

export interface ChartColumn {
  label: string;
  numeric?: boolean;
}

export interface DimensionBarOptions {
  tr: Translate;
  formatCount: (value: number) => string;
  locale: Locale;
  
  othersLabel: string;
}

export function dimensionBars(
  items: StatisticsDimension[],
  others: number,
  total: number,
  options: DimensionBarOptions,
): BarRow[] {
  const { tr, formatCount, locale, othersLabel } = options;
  const rows = items.map((item) => ({
    id: `dimension\u0000${item.id}`,
    label: item.label,
    value: item.requests,
    display: formatCount(item.requests),
    detail: [
      `${tr('Requests')}: ${formatCount(item.requests)}`,
      `${tr('Share')}: ${formatPercent(item.percentage, locale)}`,
    ],
  }));
  if (others > 0) {
    rows.push({
      id: 'dimension\u0000others',
      label: othersLabel,
      value: others,
      display: formatCount(others),
      detail: [
        `${tr('Requests')}: ${formatCount(others)}`,
        `${tr('Share')}: ${formatPercent(total > 0 ? (others / total) * 100 : 0, locale)}`,
      ],
    });
  }
  return rows;
}
