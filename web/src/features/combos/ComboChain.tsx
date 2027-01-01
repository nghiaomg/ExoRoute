import { For } from 'solid-js';
import type { Translate } from '../../lib/format';
import type { GatewayCombo } from '../../lib/types';
import type { CombosStore } from './combos.store';

export const chipBase = 'inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border px-[7px] py-[2px] text-[11px]';
export const chipNeutral = 'border-rule bg-surface-2 text-ink-2';
export const chipAccent = 'border-[color-mix(in_srgb,var(--accent)_25%,var(--rule))] bg-accent-tint text-accent';
export const badgeBase = 'inline-flex items-center gap-[5px] whitespace-nowrap rounded-[999px] border px-2 py-[2px] text-[11px] font-medium leading-[1.55]';
export const badgeNeutral = 'border-rule bg-surface-2 text-ink-2';
export const badgeOk = 'border-[color-mix(in_srgb,var(--ok)_28%,var(--rule))] bg-ok-bg text-ok';
const badgeWarn = 'border-[color-mix(in_srgb,var(--warn)_30%,var(--rule))] bg-warn-bg text-warn';

interface ComboChainSolidProps {
  combo: GatewayCombo;
  store: CombosStore;
  tr: Translate;
}

export default function ComboChainSolid(props: ComboChainSolidProps) {
  const providers = () => new Map(props.store.providerOptions.map((provider) => [provider.id, provider]));
  const combos = () => new Map(props.store.combos.map((combo) => [combo.id, combo]));

  return (
    <div class="grid gap-1.5">
      <For each={props.combo.targets}>{(target, index) => {
        const provider = () => providers().get(target.provider_id);
        const nested = () => target.combo_id ? combos().get(target.combo_id) : undefined;
        const disabled = () => !target.enabled || provider()?.enabled === false || nested()?.enabled === false;
        return (
          <div class="flex min-w-0 items-center gap-2 rounded-lg border border-rule bg-surface-sunken px-2 py-2 text-xs">
            <span class="grid size-5 shrink-0 place-items-center rounded-md border border-rule bg-surface font-mono text-[10px] font-semibold text-muted">{index() + 1}</span>
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <div class="grid min-w-0 flex-[1_1_100%] gap-0.5 leading-snug [overflow-wrap:anywhere]">
                <span class="text-micro text-muted">{target.combo_id ? props.tr('Combo target') : provider()?.name ?? target.provider_id}</span>
                <span class="font-mono">{nested()?.name ?? (target.combo_id || target.model)}</span>
              </div>
              {props.combo.strategy === 'weighted' && !target.combo_id && <span class={`inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border px-[7px] py-[2px] text-[10.5px] ${chipAccent}`}>{target.weight ?? 100}</span>}
              {disabled() && <span class={`${badgeBase} ${badgeWarn}`}>{props.tr('Disabled')}</span>}
            </div>
            <span class="shrink-0 whitespace-nowrap text-micro text-muted">P{target.priority}</span>
          </div>
        );
      }}</For>
    </div>
  );
}
