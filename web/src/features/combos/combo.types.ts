import type { ComboProviderOption, GatewayCombo } from '../../lib/types';

export const MAX_COMBO_TARGETS = 32;
export const MAX_COMBO_NAME_LENGTH = 60;

export type ComboTargetKind = 'provider' | 'combo';

export interface ComboTargetDraft {
  key: number;
  kind: ComboTargetKind;
  providerId: string;
  model: string;
  comboId: string;
  enabled: boolean;
}

export interface ComboTargetView {
  target: ComboTargetDraft;
  index: number;
  count: number;
  providers: ComboProviderOption[];
  
  combos: GatewayCombo[];
}

export interface ComboTargetActions {
  onKindChange: (targetKey: number, kind: ComboTargetKind) => void;
  onProviderChange: (targetKey: number, providerId: string) => void;
  onModelChange: (targetKey: number, model: string) => void;
  onComboChange: (targetKey: number, comboId: string) => void;
  onToggleEnabled: (targetKey: number) => void;
  onActivateModelPicker: (targetKey: number) => void;
  onDeactivateModelPicker: (targetKey: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (targetKey: number) => void;
  onOpenProviders: () => void;
}
