import { statisticsApi } from '../../lib/api';
import type { TrafficSeries } from '../../lib/types';

export const ranges = ['1H', '24H', '7D', '30D', '90D'] as const;
type Range = typeof ranges[number] | 'CUSTOM';

export function createTrafficChartStore(getRevision: () => Date | null, onChange: () => void) {
  let range = $state<Range>('24H');
  let custom = $state<{ start: number; end: number } | null>(null);
  let from = $state('');
  let to = $state('');
  let series = $state<TrafficSeries | null>(null);
  let loading = $state(true);
  let failed = $state(false);
  let invalid = $state(false);
  let retry = $state(0);

  $effect(() => {
    const selection = range === 'CUSTOM' ? custom : { range };
    getRevision();
    void retry;
    if (!selection) return;
    const controller = new AbortController();
    loading = true;
    failed = false;
    onChange();
    void statisticsApi.traffic(selection, controller.signal).then((result) => {
      if (!controller.signal.aborted) series = result;
    }).catch(() => {
      if (!controller.signal.aborted) failed = true;
    }).finally(() => {
      if (!controller.signal.aborted) loading = false;
    });
    return () => controller.abort();
  });

  function applyCustom(): void {
    const start = Date.parse(from) / 1000;
    const end = Date.parse(to) / 1000;
    invalid = !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > Date.now() / 1000 || end - start < 60 || end - start > 7776000;
    if (!invalid) custom = { start, end };
  }

  return {
    get range() { return range; },
    set range(value: Range) { range = value; },
    get series() { return series; },
    get loading() { return loading; },
    get failed() { return failed; },
    get invalid() { return invalid; },
    get custom() { return custom; },
    get from() { return from; },
    set from(value: string) { from = value; },
    get to() { return to; },
    set to(value: string) { to = value; },
    applyCustom,
    refresh() { retry++; },
  };
}
