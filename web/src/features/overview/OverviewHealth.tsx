import { For, Show } from 'solid-js';
import type { DashboardPage } from '../../lib/navigation/navigation';
import type { Translate } from '../../lib/format';
import { CARD, SEC_HEAD, SEC_SUB, SEC_TITLE, SUB_TEXT, TEXT_LINK } from './overview.classes';
import type { ProviderHealth, TrafficRow } from './overview.data';

interface OverviewHealthSolidProps {
  tr: Translate;
  health: ProviderHealth;
  combos: TrafficRow[];
  comboCount: number;
  loaded: boolean;
  onNavigate: (page: DashboardPage) => void;
}

export default function OverviewHealthSolid(props: OverviewHealthSolidProps) {
  const rows = () => [
    { key: 'active', dot: 'bg-ok', label: props.tr('Active'), value: props.health.active },
    { key: 'degraded', dot: 'bg-warn', label: props.tr('Degraded'), value: props.health.degraded },
    { key: 'disabled', dot: 'bg-muted', label: props.tr('Disabled'), value: props.health.disabled },
    { key: 'invalid', dot: 'bg-fail', label: props.tr('Invalid keys'), value: props.health.invalidKeys },
  ].filter((row) => row.key === 'active' || row.value > 0);
  return (
    <div class="grid content-start gap-5">
      <section class={CARD}>
        <div class={SEC_HEAD}>
          <div>
            <h2 class={SEC_TITLE}>{props.tr('Providers')}</h2>
            <p class={SEC_SUB}>{props.tr('Active providers: {count}', { count: props.health.active })}</p>
          </div>
          <button class={TEXT_LINK} type="button" onClick={() => props.onNavigate('providers')}>{props.tr('View all')}</button>
        </div>
        <div
          class="flex h-2 gap-px overflow-hidden rounded-full bg-rule"
          role="img"
          aria-label={`${props.health.active} ${props.tr('Active')} · ${props.health.degraded} ${props.tr('Degraded')} · ${props.health.disabled} ${props.tr('Disabled')} · ${props.health.invalidKeys} ${props.tr('Invalid keys')}`}
        >
          <span class="bg-ok" style={{ flex: `${props.health.active} 1 0%` }} />
          <span class="bg-warn" style={{ flex: `${props.health.degraded} 1 0%` }} />
          <span class="bg-muted" style={{ flex: `${props.health.disabled} 1 0%` }} />
          <span class="bg-fail" style={{ flex: `${props.health.invalidKeys} 1 0%` }} />
        </div>
        <ul class="m-0 mt-3 list-none p-0 text-body">
          <For each={rows()}>{(row) => (
            <li class="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-rule py-2 last:border-b-0">
              <i class={`size-2.5 rounded-full ${row.dot}`} />
              <span>{row.label}</span>
              <strong class="font-semibold tabular-nums">{row.value}</strong>
            </li>
          )}</For>
        </ul>
      <div class="mt-5 border-t border-rule pt-5">
        <div class={SEC_HEAD}>
          <div>
            <h2 class={SEC_TITLE}>{props.tr('Combos')}</h2>
            <p class={SEC_SUB}>{props.tr('Combos')}: {props.comboCount}</p>
          </div>
          <button class={TEXT_LINK} type="button" onClick={() => props.onNavigate('combos')}>{props.tr('View all')}</button>
        </div>
        {props.loaded && props.combos.length === 0 ? (
          <div class="grid gap-1">
            <Show
              when={props.comboCount > 0}
              fallback={
                <>
                  <p class="text-body font-medium">{props.tr('No combos yet')}</p>
                  <p class={SUB_TEXT}>{props.tr('Create a combo to send one model name to several providers.')}</p>
                </>
              }
            >
              <p class="text-body font-medium">{props.tr('No combo traffic in this range')}</p>
            </Show>
          </div>
        ) : (
          <ul class="m-0 list-none p-0 text-body">
            <For each={props.combos}>{(combo) => (
              <li class="grid grid-cols-[minmax(0,1fr)_minmax(80px,1fr)_44px] items-center gap-3 border-b border-rule py-2 last:border-b-0">
                <span class="min-w-0 break-all font-mono">{combo.label}</span>
                <span class="h-1.5 overflow-hidden rounded-full bg-rule">
                  <i class="block h-full bg-accent" style={{ width: `${combo.share}%` }} />
                </span>
                <span class="text-right tabular-nums">{combo.share}%</span>
              </li>
            )}</For>
          </ul>
        )}
      </div>
      </section>
    </div>
  );
}
