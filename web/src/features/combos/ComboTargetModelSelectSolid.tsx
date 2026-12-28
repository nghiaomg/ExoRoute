import { createRoot, onCleanup } from 'solid-js';
import type { Translate } from '../../lib/format';
import ComboSelectSolid from './ComboSelectSolid';
import { createComboModelPickerStore } from './combo-model-picker.store';

interface ComboTargetModelSelectSolidProps {
  getProviderId: () => string;
  getValue: () => string;
  getDisabledPlaceholder: () => string;
  tr: Translate;
  onChange: (model: string) => void;
}

export default function ComboTargetModelSelectSolid(props: ComboTargetModelSelectSolidProps) {
  let disposeStore = () => {};
  const store = createRoot((dispose) => {
    disposeStore = dispose;
    return createComboModelPickerStore(() => props.tr, {
      getProviderId: props.getProviderId,
      getValue: props.getValue,
      isEnabled: () => true,
      onSelect: props.onChange,
    });
  });
  onCleanup(() => { store.dispose(); disposeStore(); });

  return (
    <div class="min-w-0" onFocusIn={store.handleFocusIn} onFocusOut={store.handleFocusOut}>
      <ComboSelectSolid
        items={() => store.pickerItems}
        value={props.getValue}
        onSearch={store.handleSearch}
        onValueChange={store.handleValueChange}
        display={() => ({
          placeholder: props.getProviderId() ? props.tr('Search saved models') : (props.getDisabledPlaceholder() || props.tr('Choose a provider first.')),
          disabled: !props.getProviderId(),
          ariaLabel: props.tr('Target model'),
          clearable: false,
          noOptionsText: store.noOptionsText,
        })}
      />
    </div>
  );
}
