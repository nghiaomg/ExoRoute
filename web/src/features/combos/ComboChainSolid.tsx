import { For } from 'solid-js';
import type { Translate } from '../../lib/format';
import type { GatewayCombo } from '../../lib/types';
import type { CombosStore } from './combos.store';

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
          <div class="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--rule)] bg-surface-2 px-2 py-[7px] text-xs">
            <span class="grid size-5 shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface font-mono text-[10px] font-semibold text-ink-2">{index() + 1}</span>
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <div class="grid min-w-0 flex-[1_1_100%] gap-0.5 leading-snug [overflow-wrap:anywhere]">
                <span class="text-[11px] text-ink-2">{target.combo_id ? props.tr('Combo target') : provider()?.name ?? target.provider_id}</span>
                <span class="font-mono">{nested()?.name ?? (target.combo_id || target.model)}</span>
              </div>
              {props.combo.strategy === 'weighted' && !target.combo_id && <span class="chip chip--accent text-[10.5px]">{target.weight ?? 100}</span>}
              {disabled() && <span class="badge badge--warn">{props.tr('Disabled')}</span>}
            </div>
            <span class="shrink-0 whitespace-nowrap text-[11px] text-muted">P{target.priority}</span>
          </div>
        );
      }}</For>
    </div>
  );
}
