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
  const [changing, setChanging] = createSignal(false);
  const asking = () => props.viaGateway && (!props.connected || changing());

  function connect(event: Event): void {
    event.preventDefault();
    props.onConnect(key());
    setKey('');
    setChanging(false);
  }

  return (
    <>
      <SelectOptions class="chat-route shrink-0" display={{ ariaLabel: props.tr('Send through'), above: true }} value={props.viaGateway ? 'gateway' : 'provider'} items={[{ value: 'provider', label: props.tr('Direct to provider') }, { value: 'gateway', label: props.tr('Through gateway') }]} onValueChange={(next) => { if (!props.busy) props.onRoute(next === 'gateway'); }} />
      <Show when={props.viaGateway && props.connected}>
        <button class={buttonClass('ghost', 'sm')} type="button" aria-expanded={changing()} onClick={() => setChanging(!changing())}>{props.tr('Change key')}</button>
      </Show>
      <Show when={asking()}>
        <form class="order-last grid w-full gap-1.5 text-xs" onSubmit={connect}>
          <div class="flex min-w-0 items-center gap-1.5">
            <input class="h-8 w-72 min-w-0 rounded-lg border border-rule bg-surface px-2 text-xs text-ink" type="password" autocomplete="off" aria-label={props.tr('Gateway API key')} placeholder={props.tr('Gateway API key')} value={key()} onInput={(event) => setKey(event.currentTarget.value)} />
            <button class={buttonClass('default', 'sm')} type="submit" disabled={!key().trim()}>{props.tr('Connect')}</button>
          </div>
          <span class="text-muted">{props.tr('The key stays in this tab’s memory. Requests are billed and logged like any client’s.')}</span>
        </form>
      </Show>
    </>
  );
}
