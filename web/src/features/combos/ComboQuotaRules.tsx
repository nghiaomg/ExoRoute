import type { Translate } from '../../lib/format';
import type { CombosStore } from './combos.store';

interface Props {
  store: CombosStore;
  tr: Translate;
  controlClass: string;
}

export default function ComboQuotaRules(props: Props) {
  const store = props.store;
  return (
    <fieldset class="grid min-w-0 gap-2 text-xs font-medium text-ink">
      <legend class="mb-1">{props.tr('Quota rules')}</legend>
      <div class="grid grid-cols-2 gap-3.5 max-[700px]:grid-cols-1">
        <label class="grid gap-1.5 font-normal">{props.tr('Reserve for priority keys (%)')}
          <input class={props.controlClass} type="number" min="1" max="99" step="1" value={store.cfQuotaReserve} placeholder={props.tr('Off')} onInput={(event) => { store.cfQuotaReserve = event.currentTarget.value; }} />
        </label>
        <label class="grid gap-1.5 font-normal">{props.tr('Try last at or below (%)')}
          <input class={props.controlClass} type="number" min="1" max="99" step="1" value={store.cfQuotaAvoid} placeholder={props.tr('Off')} onInput={(event) => { store.cfQuotaAvoid = event.currentTarget.value; }} />
        </label>
      </div>
      <label class="flex cursor-pointer items-center gap-2 font-normal">
        <input type="checkbox" class="size-4 shrink-0 accent-accent" checked={store.cfQuotaPreferReset} onChange={(event) => { store.cfQuotaPreferReset = event.currentTarget.checked; }} />
        <span>{props.tr('Try quota that resets within 2 hours first')}</span>
      </label>
      <p class="m-0 font-normal text-muted">{props.tr('Quota is read from each provider’s best key. Providers without a recent reading are not treated as low.')}</p>
    </fieldset>
  );
}
