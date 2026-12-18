/** Mirrors `MAX_ROUTE_TARGETS` in src/config/limits.rs (TypeScript cannot import it). */
export const MAX_COMBO_TARGETS = 32;

/** Whether a target row names a provider or nests another combo. */
export type ComboTargetKind = 'provider' | 'combo';

export interface ComboTargetDraft {
  key: number;
  kind: ComboTargetKind;
  providerId: string;
  model: string;
  comboId: string;
  enabled: boolean;
}
