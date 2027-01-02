import { createSignal, onCleanup } from 'solid-js';
import { requestApi } from '../../lib/api';
import type { Translate } from '../../lib/format';
import type { RequestAnalysis } from '../../lib/types';

export type AnalysisRange = '24h' | '7d' | '30d';

/** Analysis reads at most 30 days, which "All" falls back to. */
export function rangeForAnalysis(range: AnalysisRange | 'all'): AnalysisRange {
  return range === 'all' ? '30d' : range;
}

export function createRequestAnalysisStore(getTr: () => Translate) {
  const [data, setData] = createSignal<RequestAnalysis | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');
  let abort: AbortController | null = null;

  async function load(range: AnalysisRange): Promise<void> {
    abort?.abort();
    const controller = new AbortController();
    abort = controller;
    setLoading(true);
    setErrorMessage('');
    try {
      const result = await requestApi.analysis(range, controller.signal);
      if (abort === controller) setData(result);
    } catch (error) {
      if (abort !== controller) return;
      setData(null);
      setErrorMessage(error instanceof Error ? error.message : getTr()('Could not analyze requests.'));
    } finally {
      if (abort === controller) setLoading(false);
    }
  }

  onCleanup(() => abort?.abort());

  return { data, loading, errorMessage, load };
}
