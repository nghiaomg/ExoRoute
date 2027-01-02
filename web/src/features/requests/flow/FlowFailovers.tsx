import { For, Show } from 'solid-js';
import type { Translate } from '../../../lib/format';
import type { FlowFailover } from './request-flow.failover';

interface FlowFailoversProps {
  tr: Translate;
  failovers: FlowFailover[];
  providerName: (id: string) => string;
}

export default function FlowFailovers(props: FlowFailoversProps) {
  return <Show when={props.failovers.length > 0}>
    <div class="request-flow-failovers border-t border-rule px-4 py-2 text-xs" role="status">
      <span class="font-semibold text-fail">{props.tr('Recent failovers')}</span>
      <ul class="m-0 mt-1 grid list-none gap-0.5 p-0 text-muted">
        <For each={props.failovers}>{(failover) => <li class="break-words">
          <span class="font-medium text-ink">{failover.route}</span>: {props.providerName(failover.from)} → {props.providerName(failover.to)}
        </li>}</For>
      </ul>
    </div>
  </Show>;
}
