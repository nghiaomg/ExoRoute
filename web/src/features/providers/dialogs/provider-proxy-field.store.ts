import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { proxyApi } from '../../../lib/api/endpoints/proxies';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { ProxyProviderOption } from '../../../lib/types';

export interface ProviderProxyFieldSolidProps {
  open: boolean;
  currentProxyId: string | null;
  value: string | null;
  saving: boolean;
  tr: Translate;
  onValueChange: (value: string | null) => void;
  onNotice: (message: string) => void;
}

export function createProviderProxyFieldStore(props: ProviderProxyFieldSolidProps) {
  const [options, setOptions] = createSignal<ProxyProviderOption[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [cursor, setCursor] = createSignal<string | null>(null);
  let request: AbortController | undefined;
  let generation = 0;
  const items = createMemo(() => options().map((option) => ({
    label: option.name,
    value: option.id,
    keywords: option.id,
    hint: option.enabled ? undefined : props.tr('disabled'),
  })));

  createEffect(() => {
    if (props.open && !loaded() && !loading() && !failed()) void load();
  });
  onCleanup(() => {
    generation += 1;
    request?.abort();
  });

  async function load(search = '', append = false): Promise<void> {
    if (append && !cursor()) return;
    const requestId = ++generation;
    request?.abort();
    const controller = new AbortController();
    request = controller;
    setLoading(true);
    setFailed(false);
    props.onNotice('');
    try {
      const page = await proxyApi.proxyOptions({
        q: search || undefined,
        cursor: append ? cursor() ?? undefined : undefined,
        includeId: props.currentProxyId ?? undefined,
        signal: controller.signal,
      });
      if (requestId !== generation) return;
      setOptions((current) => append
        ? [...current, ...page.proxies.filter((option) => !current.some((existing) => existing.id === option.id))]
        : page.proxies);
      setCursor(page.next_cursor ?? null);
      setQuery(search);
      setLoaded(true);
    } catch (cause) {
      if (requestId !== generation || controller.signal.aborted) return;
      setFailed(true);
      props.onNotice(localizedError(cause, 'Could not load proxy options.', props.tr));
    } finally {
      if (requestId === generation) {
        setLoading(false);
        request = undefined;
      }
    }
  }

  return {
    options,
    loading,
    failed,
    query,
    cursor,
    items,
    load,
  };
}
