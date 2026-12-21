import { statisticsApi } from '../../lib/api';
import type { TrafficRange, TrafficSeries } from '../../lib/types';

export function createTrafficChartStore(getSelection: () => TrafficRange | null, getRevision: () => Date | null, onChange: () => void) {
  let series = $state<TrafficSeries | null>(null);
  let loading = $state(true);
  let failed = $state(false);
  let retry = $state(0);

  $effect(() => {
    const selection = getSelection();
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

  return {
    get series() { return series; },
    get loading() { return loading; },
    get failed() { return failed; },
    refresh() { retry++; },
  };
}
