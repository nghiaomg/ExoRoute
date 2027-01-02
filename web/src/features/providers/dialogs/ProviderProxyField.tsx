import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import { proxyApi } from '../../../lib/api/endpoints/proxies';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { ProxyProviderOption } from '../../../lib/types';
import SelectSearchSolid from '../../../components/ui/SelectSearch';
import { providerButtonSecondaryCompact, providerConfigSection } from './provider-dialog.classes';

interface ProviderProxyFieldSolidProps {
  open: boolean;
  currentProxyId: string | null;
  value: string | null;
  saving: boolean;
  tr: Translate;
  onValueChange: (value: string | null) => void;
  onNotice: (message: string) => void;
}

export default function ProviderProxyFieldSolid(props: ProviderProxyFieldSolidProps) {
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

  return (
    <div class={providerConfigSection}>
      <div class="grid gap-1.5">
        <SelectSearchSolid
          items={items}
          value={() => props.value ?? ''}
          onSearch={(search) => { void load(search); }}
          onValueChange={(value) => props.onValueChange(value || null)}
          display={() => ({ label: props.tr('Egress proxy'), placeholder: props.tr('Search proxy groups'), disabled: props.saving, clearable: true, clearLabel: props.tr('Clear selection'), noOptionsText: props.tr(loading() ? 'Loading…' : 'No proxy groups found') })}
        />
      </div>
      <Show when={cursor() && !query()}>
        <button class={`${providerButtonSecondaryCompact} justify-self-start`} type="button" disabled={loading()} onClick={() => void load('', true)}>
          {loading() ? <LoaderCircle size={13} class="animate-spin" /> : null}{props.tr(loading() ? 'Loading…' : 'Load more')}
        </button>
      </Show>
      <Show when={failed()}>
        <div class="flex flex-wrap items-center gap-2">
          <p class="m-0 text-xs text-fail" role="alert">{props.tr('Could not load proxy options. Check the Proxies page and try again.')}</p>
          <button class={providerButtonSecondaryCompact} type="button" disabled={loading()} onClick={() => void load(query())}>{props.tr('Retry loading proxy options')}</button>
        </div>
      </Show>
      <Show when={props.currentProxyId && !options().some((option) => option.id === props.currentProxyId)}>
        <p class="m-0 text-xs leading-normal text-muted">{props.tr('The current proxy is not in this result page; clear or search for it before changing the binding.')}</p>
      </Show>
    </div>
  );
}
