import { Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import SelectSearchSolid from '../../../components/ui/SelectSearch';
import { providerButtonSecondaryCompact, providerConfigSection } from './provider-dialog.classes';
import { createProviderProxyFieldStore, type ProviderProxyFieldSolidProps } from './provider-proxy-field.store';

export default function ProviderProxyFieldSolid(props: ProviderProxyFieldSolidProps) {
  const {
    options,
    loading,
    failed,
    query,
    cursor,
    items,
    load,
  } = createProviderProxyFieldStore(props);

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
