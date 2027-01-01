import SelectOptions from '../../components/ui/SelectOptions';
import { createSignal, Show } from 'solid-js';
import { ArrowDown, ArrowUp, GitBranch, Trash2 } from 'lucide-solid';
import CheckboxSolid from '../../components/ui/Checkbox';
import FormFieldSolid from '../../components/ui/FormField';
import type { Translate } from '../../lib/format';
import type { ProxyEndpoint, ProxyProviderOption } from '../../lib/types/proxies';

const fieldBlock = 'block min-w-0 [&>span]:text-[12px] [&>span]:text-ink-2';
const textInput = 'w-full min-w-0 h-[34px] rounded-[8px] border border-rule bg-surface px-2.5 text-ink outline-none [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';

export interface ProxyEndpointOptionsState {
  options: ProxyProviderOption[];
  loading: boolean;
  query: string;
  hasMore: boolean;
  onSearch: (query: string) => void;
  onMore: () => void;
}

export interface ProxyEndpointEditorSolidProps {
  endpoint: ProxyEndpoint;
  index: number;
  tr: Translate;
  optionsState: ProxyEndpointOptionsState;
  onChange: (endpoint: ProxyEndpoint) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

export default function ProxyEndpointEditorSolid(props: ProxyEndpointEditorSolidProps) {
  const [search, setSearch] = createSignal('');
  const embedded = () => Boolean(props.endpoint.ref_proxy_id);

  function update(patch: Partial<ProxyEndpoint>): void {
    props.onChange({ ...props.endpoint, ...patch, endpoint_id: props.endpoint.endpoint_id || crypto.randomUUID() });
  }

  function searchOptions(value: string): void {
    setSearch(value);
    props.optionsState.onSearch(value);
  }

  return (
    <section class="grid content-start gap-3 rounded-xl border border-rule bg-surface-sunken p-3.5">
      <header class="flex min-w-0 items-center gap-2.5">
        <span class="grid size-6 shrink-0 place-items-center rounded-lg bg-accent-tint text-xs font-bold text-accent-deep">{props.index + 1}</span>
        <div class="grid min-w-0 flex-1 gap-0.5">
          <strong class="truncate text-xs text-ink">{props.tr('Endpoint {number}', { number: props.index + 1 })}</strong>
          <small class="text-muted">{props.tr(embedded() ? 'Embedded proxy group' : 'HTTP proxy server')}</small>
        </div>
        <div class="flex gap-1">
          <button type="button" aria-label={props.tr('Move endpoint up')} title={props.tr('Move up')} disabled={props.index === 0} onClick={() => props.onMove(-1)}><ArrowUp size={14} /></button>
          <button type="button" aria-label={props.tr('Move endpoint down')} title={props.tr('Move down')} onClick={() => props.onMove(1)}><ArrowDown size={14} /></button>
          <button type="button" aria-label={props.tr('Remove endpoint')} title={props.tr('Remove endpoint')} onClick={props.onRemove}><Trash2 size={14} /></button>
        </div>
      </header>
      <div class="flex rounded-lg border border-rule bg-surface p-0.5" role="group" aria-label={props.tr('Endpoint selection')}>
        <button type="button" class={`inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md border-0 px-2 text-xs transition-colors ${embedded() ? 'bg-transparent text-muted hover:bg-hover' : 'bg-accent-tint font-semibold text-accent-deep'}`} data-active={embedded() ? 'false' : 'true'} aria-pressed={!embedded()} onClick={() => update({ ref_proxy_id: null })}>{props.tr('Proxy URL')}</button>
        <button type="button" class={`inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md border-0 px-2 text-xs transition-colors ${embedded() ? 'bg-accent-tint font-semibold text-accent-deep' : 'bg-transparent text-muted hover:bg-hover'}`} data-active={embedded() ? 'true' : 'false'} aria-pressed={embedded()} onClick={() => update({ url: null, username: null, secret: null, ref_proxy_id: props.optionsState.options[0]?.id ?? null })}><GitBranch size={13} />{props.tr('Embed proxy group')}</button>
      </div>
      <Show when={embedded()} fallback={
        <div class="grid grid-cols-2 gap-2.5 max-[640px]:grid-cols-1">
          <FormFieldSolid className="col-span-full" label={props.tr('Proxy URL')} value={props.endpoint.url ?? ''} input={{ placeholder: props.tr('10.0.0.1:8080 or https://proxy.example:8443') }} helperText="" errorText="" onValueChange={(value) => update({ url: value, ref_proxy_id: null })} />
          <FormFieldSolid className="" label={props.tr('Label (optional)')} value={props.endpoint.label ?? ''} input={{ placeholder: props.tr('Primary, backup…') }} helperText="" errorText="" onValueChange={(value) => update({ label: value || null })} />
          <FormFieldSolid className="" label={props.tr('Username (optional)')} value={props.endpoint.username ?? ''} input={{ placeholder: props.tr('Proxy username') }} helperText="" errorText="" onValueChange={(value) => update({ username: value || null })} />
          <FormFieldSolid className="" label={props.tr(props.endpoint.has_secret ? 'New password (leave blank to keep current)' : 'Password (optional)')} value={props.endpoint.secret ?? ''} input={{ type: 'password', placeholder: props.tr(props.endpoint.has_secret ? 'Saved securely' : 'Proxy password') }} helperText="" errorText="" onValueChange={(value) => update({ secret: value || null })} />
        </div>
      }>
        <div class="grid content-start gap-2">
          <label class={fieldBlock}>
            <span class="text-xs font-semibold text-ink">{props.tr('Embedded proxy')}</span>
            <input class={textInput} type="search" value={search()} placeholder={props.tr('Search proxy groups')} onInput={(event) => searchOptions(event.currentTarget.value)} />
            <SelectOptions class="w-full" display={{ ariaLabel: props.tr('Embedded proxy') }} value={props.endpoint.ref_proxy_id ?? ''} items={[{ value: '', label: props.tr('No proxy groups found') }, ...props.optionsState.options.map((option) => ({ value: option.id, label: option.enabled ? option.name : `${option.name} (${props.tr('disabled')})` }))]} onValueChange={(next) => update({ ref_proxy_id: next || null })} />
          </label>
          <Show when={props.optionsState.hasMore}>
            <button type="button" disabled={props.optionsState.loading} onClick={props.optionsState.onMore}>{props.tr(props.optionsState.loading ? 'Loading…' : 'Load more')}</button>
          </Show>
          <p class="text-micro text-muted">{props.tr('The referenced proxy is expanded here in priority order. Cycles and excessive nesting are rejected.')}</p>
        </div>
      </Show>
      <CheckboxSolid checked={props.endpoint.enabled} disabled={false} label={props.tr('Enable this endpoint')} description="" className="" ariaLabel="" onCheckedChange={(checked) => update({ enabled: checked === true })} />
    </section>
  );
}
