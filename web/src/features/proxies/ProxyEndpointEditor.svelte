<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { ArrowDown, ArrowUp, GitBranch, Trash2 } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import FormField from '../../components/ui/FormField.svelte';
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import type { Translate } from '../../lib/format';
  import type { ProxyEndpoint, ProxyProviderOption } from '../../lib/types';

  interface OptionsState {
    options: ProxyProviderOption[];
    loading: boolean;
    query: string;
    hasMore: boolean;
    onSearch: (query: string) => void;
    onMore: () => void;
  }
  interface Props {
    endpoint: ProxyEndpoint;
    index: number;
    tr: Translate;
    optionsState: OptionsState;
    onChange: (endpoint: ProxyEndpoint) => void;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
  }
  let { endpoint, index, tr, optionsState, onChange, onMove, onRemove }: Props = $props();
  const options = $derived(optionsState.options);
  const optionsLoading = $derived(optionsState.loading);
  const hasMoreOptions = $derived(optionsState.hasMore);
  const onOptionsSearch = (q: string) => optionsState.onSearch(q);
  const onOptionsMore = () => optionsState.onMore();

  let embedded = $derived(Boolean(endpoint.ref_proxy_id));
  function update(patch: Partial<ProxyEndpoint>): void {
    onChange({ ...endpoint, ...patch, endpoint_id: endpoint.endpoint_id || crypto.randomUUID() });
  }
</script>

<section class="grid content-start gap-3 rounded-[13px] border border-[var(--rule)] bg-surface-sunken p-3.5">
  <header class="flex min-w-0 items-center gap-2.5">
    <span class="grid h-[25px] w-[25px] flex-none place-items-center rounded-lg bg-[var(--accent-tint)] text-caption font-bold text-accent-deep">{index + 1}</span>
    <div class="grid min-w-0 flex-1 gap-0.5">
      <strong class="truncate text-caption text-ink">{tr('Endpoint {number}', { number: index + 1 })}</strong>
      <small class="text-muted">{tr(embedded ? 'Embedded proxy group' : 'HTTP proxy server')}</small>
    </div>
    <div class="flex gap-[3px]">
      <Button class="row-icon" type="button" aria-label={tr('Move endpoint up')} title={tr('Move up')} disabled={index === 0} onclick={() => onMove(-1)}><ArrowUp size={14}/></Button>
      <Button class="row-icon" type="button" aria-label={tr('Move endpoint down')} title={tr('Move down')} onclick={() => onMove(1)}><ArrowDown size={14}/></Button>
      <Button class="row-icon danger-hover" type="button" aria-label={tr('Remove endpoint')} title={tr('Remove endpoint')} onclick={onRemove}><Trash2 size={14}/></Button>
    </div>
  </header>
  <div class="proxy-mode-track" role="group" aria-label={tr('Endpoint selection')}>
    <button
      type="button"
      class="proxy-mode-segment"
      data-active={embedded ? 'false' : 'true'}
      aria-pressed={!embedded}
      onclick={() => update({ ref_proxy_id: null })}
    >{tr('Proxy URL')}</button>
    <button
      type="button"
      class="proxy-mode-segment"
      data-active={embedded ? 'true' : 'false'}
      aria-pressed={embedded}
      onclick={() => update({ url: null, username: null, secret: null, ref_proxy_id: options[0]?.id ?? null })}
    ><GitBranch size={13}/>{tr('Embed proxy group')}</button>
  </div>
  {#if embedded}
    <div class="grid content-start gap-2">
      <SelectSearch
        items={options.map((option) => ({ label: option.name, value: option.id, keywords: option.id, hint: option.enabled ? undefined : tr('disabled') }))}
        value={endpoint.ref_proxy_id ?? ''}
       
       
       
       
        onSearch={onOptionsSearch}
        onValueChange={(value) => update({ ref_proxy_id: value || null })}
      display={{ placeholder: tr('Search proxy groups'), label: tr('Embedded proxy'), clearable: false, noOptionsText: tr('No proxy groups found') }} />
      {#if hasMoreOptions}
        <Button class="secondary-button compact" type="button" disabled={optionsLoading} onclick={onOptionsMore}>{tr(optionsLoading ? 'Loading…' : 'Load more')}</Button>
      {/if}
    </div>
    <p class="m-0 text-meta text-muted">{tr('The referenced proxy is expanded here in priority order. Cycles and excessive nesting are rejected.')}</p>
  {:else}
    <div class="grid grid-cols-2 gap-2.5 max-[640px]:grid-cols-1">
      <FormField class="col-span-full" label={tr('Proxy URL')} value={endpoint.url ?? ''} onValueChange={(value) => update({ url: value, ref_proxy_id: null })} input={{ placeholder: tr('10.0.0.1:8080 or https://proxy.example:8443'), disabled: false }} />
      <FormField label={tr('Label (optional)')} value={endpoint.label ?? ''} onValueChange={(value) => update({ label: value || null })} input={{ placeholder: tr('Primary, backup…') }} />
      <FormField label={tr('Username (optional)')} value={endpoint.username ?? ''} onValueChange={(value) => update({ username: value || null })} input={{ placeholder: tr('Proxy username') }} />
      <FormField label={tr(endpoint.has_secret ? 'New password (leave blank to keep current)' : 'Password (optional)')} value={endpoint.secret ?? ''} onValueChange={(value) => update({ secret: value || null })} input={{ type: 'password', placeholder: tr(endpoint.has_secret ? 'Saved securely' : 'Proxy password') }} />
    </div>
  {/if}
  <Checkbox checked={endpoint.enabled} label={tr('Enable this endpoint')} onCheckedChange={(checked) => update({ enabled: checked === true })} />
</section>

