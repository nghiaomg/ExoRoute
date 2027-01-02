import { Show, type JSX } from 'solid-js';
import { formatCount, formatPercent, type Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import type { FlowCombo } from './request-flow.routes';
import { LINE, NODE, TITLE } from './request-flow.classes';

interface FlowComboNodeProps {
  tr: Translate;
  locale: Locale;
  combo: FlowCombo;
  node: JSX.HTMLAttributes<HTMLDivElement>;
}

export default function FlowComboNode(props: FlowComboNodeProps) {
  return <div {...props.node} tabindex={0} class={`${NODE} request-flow-ranked border-rule`}>
    <span class={TITLE}>
      <span class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" title={props.combo.name}>{props.combo.name}</span>
      <Show when={props.combo.active > 0}><span class="badge badge--warn" title={props.tr('Active now')}>{formatCount(props.combo.active, props.locale)}</span></Show>
    </span>
    <span class={LINE}>{props.tr('Requests')}: {formatCount(props.combo.requests, props.locale)}</span>
    <span class={LINE}>{props.tr('Success Rate')}: {props.combo.successRate === null ? '—' : formatPercent(props.combo.successRate, props.locale)}</span>
  </div>;
}
