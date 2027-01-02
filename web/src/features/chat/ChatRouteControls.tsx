import { createSignal, Show } from 'solid-js';
import SelectOptions from '../../components/ui/SelectOptions';
import { buttonClass } from '../../components/ui/button-classes';
import type { Translate } from '../../lib/format';

interface Props {
  viaGateway: boolean;
  connected: boolean;
  busy: boolean;
  tr: Translate;
  onRoute: (viaGateway: boolean) => void;
  onConnect: (apiKey: string) => void;
}

export default function ChatRouteControls(props: Props) {
  const [key, setKey] = createSignal('');

  function connect(event: Event): void {
    event.preventDefault();
    props.onConnect(key());
    setKey('');
  }

  return (
    <div class="chat-route flex min-w-0 flex-wrap items-center gap-2 text-xs">
      <SelectOptions display={{ ariaLabel: props.tr('Send through') }} value={props.viaGateway ? 'gateway' : 'provider'} items={[{ value: 'provider', label: props.tr('Direct to provider') }, { value: 'gateway', label: props.tr('Through gateway') }]} onValueChange={(next) => { if (!props.busy) props.onRoute(next === 'gateway'); }} />
      <Show when={props.viaGateway}>
        <form class="flex items-center gap-1.5" onSubmit={connect}>
          <input class="h-8 w-52 min-w-0 rounded-lg border border-rule bg-surface px-2 text-xs text-ink" type="password" autocomplete="off" aria-label={props.tr('Gateway API key')} placeholder={props.tr(props.connected ? 'Connected. Paste another key to switch.' : 'Gateway API key')} value={key()} onInput={(event) => setKey(event.currentTarget.value)} />
          <button class={buttonClass('default', 'sm')} type="submit" disabled={!key().trim()}>{props.tr('Connect')}</button>
        </form>
        <span class="text-muted">{props.tr('The key stays in this tab’s memory. Requests are billed and logged like any client’s.')}</span>
      </Show>
    </div>
  );
}
