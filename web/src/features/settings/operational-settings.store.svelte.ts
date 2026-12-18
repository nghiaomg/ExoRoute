import { ApiError, settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { OperationalSettingsSnapshot, OperationalSettingsValues } from '../../lib/types';
import { coreHelpMap, coreLimitFields, coreTimeoutFields, defaults, isValidOperationalSettings, sameOperationalSettings, upstreamFields, type ConfigHelp, type UpstreamKey } from './operational-settings.config';

export function createOperationalSettingsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let snapshot = $state<OperationalSettingsSnapshot | null>(null);
    let stepUpOpen = $state(false);
    let pendingStepUp: { kind: 'save'; values: OperationalSettingsValues; expectedRevision: number; confirmUnlimited: boolean } | { kind: 'reset'; expectedRevision: number } | null = null;
    let draft = $state<OperationalSettingsValues>({ ...defaults });
    let busy = $state<'' | 'loading' | 'saving' | 'resetting'>('loading');
    let errorMessage = $state('');
    let successMessage = $state('');
    let reloadConflict = $state(false);
    let unlimitedWarningOpen = $state(false);
    let activeHelp = $state<ConfigHelp | null>(null);
    let active = true;
    let requestGeneration = 0;
    let observedRefreshToken = 0;

    function openHelp(next: ConfigHelp): void {
      activeHelp = next;
    }

    const draftIsValid = $derived(isValidOperationalSettings(draft));
    const hasChanges = $derived(snapshot !== null && (!snapshot.overridden || !sameOperationalSettings(draft, snapshot.settings)));
    // Refresh is driven by setRefreshToken() from the panel mount/effect.

    function updateUpstream(key: UpstreamKey, event: Event): void {
      const value = Number((event.currentTarget as HTMLInputElement).value);
      draft = { ...draft, upstream: { ...draft.upstream, [key]: value } };
    }

    function fieldHelp(field: (typeof upstreamFields)[number]): ConfigHelp {
      return {
        titleKey: field.label,
        descKey: field.descKey,
        violationKey: field.violationKey,
        httpStatus: field.httpStatus,
        errorCode: field.errorCode,
        defaultVal: field.defaultVal,
        safeRange: field.safeRange,
      };
    }

    function applySnapshot(result: OperationalSettingsSnapshot): void {
      snapshot = result;
      draft = { ...result.settings };
    }

    async function load(): Promise<void> {
      const currentRequest = ++requestGeneration;
      busy = 'loading';
      errorMessage = '';
      successMessage = '';
      reloadConflict = false;
      unlimitedWarningOpen = false;
      try {
        const result = await settingsApi.operationalSettings();
        if (!active || currentRequest !== requestGeneration) return;
        applySnapshot(result);
      } catch (error) {
        if (!active || currentRequest !== requestGeneration) return;
        errorMessage = localizedError(error, 'Could not load operational settings.', tr);
      } finally {
        if (active && currentRequest === requestGeneration) busy = '';
      }
    }

    async function reloadLatest(): Promise<void> {
      busy = 'loading';
      errorMessage = '';
      try {
        const result = await settingsApi.operationalSettings();
        if (!active) return;
        applySnapshot(result);
        reloadConflict = false;
        successMessage = translate('Latest operational settings loaded.');
      } catch (error) {
        if (active) errorMessage = localizedError(error, 'Could not load operational settings.', tr);
      } finally {
        if (active) busy = '';
      }
    }

    function save(event: SubmitEvent): void {
      event.preventDefault();
      if (busy || !draftIsValid || !hasChanges || !snapshot) return;
      if (draft.gateway_max_in_flight === 0) {
        unlimitedWarningOpen = true;
        return;
      }
      void applyDraft(false);
    }

    async function confirmUnlimited(): Promise<void> {
      unlimitedWarningOpen = false;
      await applyDraft(true);
    }

    function needsStepUp(values: OperationalSettingsValues): boolean {
      if (!snapshot) return false;
      const current = snapshot.settings;
      const gatewayRisky = (v: OperationalSettingsValues) => v.gateway_max_in_flight === 0;
      const quotaRisky = (v: OperationalSettingsValues) => v.admin_api_max_requests < 60;
      const keyRisky = (v: OperationalSettingsValues) =>
        v.gateway_key_capacity >= 1_000_000
        || (v.gateway_key_refill_interval_ms > 0 && v.gateway_key_refill_tokens * 1000 > v.gateway_key_refill_interval_ms * 10_000);
      return (gatewayRisky(values) && !gatewayRisky(current))
        || (quotaRisky(values) && !quotaRisky(current))
        || (keyRisky(values) && !keyRisky(current));
    }

    function isReauthError(error: unknown): boolean {
      return error instanceof ApiError && (error.code === 'admin_reauth_required' || error.status === 403);
    }

    async function submitSave(values: OperationalSettingsValues, expectedRevision: number, confirmUnlimited: boolean, stepUpToken?: string) {
      const expected = expectedRevision;
      busy = 'saving'; errorMessage = ''; successMessage = ''; reloadConflict = false;
      try {
        const result = await settingsApi.updateOperationalSettings(values, expected, confirmUnlimited, stepUpToken);
        if (!active) return;
        applySnapshot(result);
        successMessage = translate('Operational settings saved and applied immediately.');
      } catch (error) {
        if (!active) return;
        if (isReauthError(error) && !stepUpToken) {
          pendingStepUp = { kind: 'save', values, expectedRevision: expected, confirmUnlimited };
          stepUpOpen = true;
          return;
        }
        if (error instanceof ApiError && error.status === 0) {
          try {
            const latest = await settingsApi.operationalSettings();
            if (!active) return;
            snapshot = latest;
            if (latest.overridden && sameOperationalSettings(latest.settings, values)) {
              draft = { ...latest.settings };
              successMessage = translate('Settings were saved; the response was interrupted.');
            } else {
              reloadConflict = latest.revision !== expectedRevision;
              errorMessage = localizedError(error, 'Could not save operational settings.', tr);
            }
          } catch {
            errorMessage = localizedError(error, 'Could not save operational settings.', tr);
          }
        } else {
          errorMessage = localizedError(error, 'Could not save operational settings.', tr);
          reloadConflict = error instanceof ApiError && error.status === 409;
          if (reloadConflict) {
            try {
              snapshot = await settingsApi.operationalSettings();
            } catch {
              // Keep the draft and conflict state so the user can retry loading.
            }
          }
        }
      } finally {
        if (active) busy = '';
      }
    }

    async function applyDraft(confirmUnlimited: boolean): Promise<void> {
      if (busy || !snapshot || !draftIsValid || !hasChanges) return;
      const values = { ...draft };
      const expectedRevision = snapshot.revision;
      if (needsStepUp(values)) {
        pendingStepUp = { kind: 'save', values, expectedRevision, confirmUnlimited };
        stepUpOpen = true;
        return;
      }
      await submitSave(values, expectedRevision, confirmUnlimited);
    }

    async function runStepUpAuthorized(_operation: string, proof: string): Promise<void> {
      const pending = pendingStepUp;
      pendingStepUp = null;
      stepUpOpen = false;
      if (!pending) return;
      if (pending.kind === 'save') {
        await submitSave(pending.values, pending.expectedRevision, pending.confirmUnlimited, proof);
      } else {
        await submitReset(pending.expectedRevision, proof);
      }
    }

    function cancelStepUp(): void { pendingStepUp = null; stepUpOpen = false; }

    async function submitReset(expectedRevision: number, stepUpToken?: string) {
      busy = 'resetting'; errorMessage = ''; successMessage = ''; reloadConflict = false;
      try {
        const result = await settingsApi.resetOperationalSettings(expectedRevision, stepUpToken);
        if (!active) return;
        applySnapshot(result);
        successMessage = translate('Operational settings reset to the startup environment and applied immediately.');
      } catch (error) {
        if (!active) return;
        if (isReauthError(error) && !stepUpToken) {
          pendingStepUp = { kind: 'reset', expectedRevision };
          stepUpOpen = true;
          return;
        }
        if (error instanceof ApiError && error.status === 0) {
          try {
            const latest = await settingsApi.operationalSettings();
            if (!active) return;
            snapshot = latest;
            if (latest.revision > expectedRevision && !latest.overridden) {
              draft = { ...latest.settings };
              successMessage = translate('Settings reset successfully; the response was interrupted.');
            } else {
              reloadConflict = latest.revision !== expectedRevision;
              errorMessage = localizedError(error, 'Could not reset operational settings.', tr);
            }
          } catch {
            errorMessage = localizedError(error, 'Could not reset operational settings.', tr);
          }
        } else {
          errorMessage = localizedError(error, 'Could not reset operational settings.', tr);
          reloadConflict = error instanceof ApiError && error.status === 409;
        }
      } finally {
        if (active) busy = '';
      }
    }
    async function resetToEnvironment(): Promise<void> {
      if (busy || !snapshot) return;
      const expectedRevision = snapshot.revision;
      // Reset targets environment values; the backend enforces step-up if the
      // environment itself is risky. Submit optimistically and let the 403
      // path reopen the dialog with the stored revision.
      await submitReset(expectedRevision);
    }
  function mount() { void load(); return () => dispose(); }
  function dispose() { active = false; requestGeneration += 1; }
  function setRefreshToken(token: number) { if (token > observedRefreshToken) { observedRefreshToken = token; void load(); } }
  return { mount, dispose, setRefreshToken, load, reloadLatest, save, confirmUnlimited, applyDraft, resetToEnvironment, resetSettings: resetToEnvironment, runStepUpAuthorized, cancelStepUp, openHelp, updateUpstream, fieldHelp, get stepUpOpen() { return stepUpOpen; }, set stepUpOpen(value: typeof stepUpOpen) { stepUpOpen = value; }, get snapshot() { return snapshot; }, set snapshot(value: typeof snapshot) { snapshot = value; }, get draft() { return draft; }, set draft(value: typeof draft) { draft = value; }, get busy() { return busy; }, set busy(value: typeof busy) { busy = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get successMessage() { return successMessage; }, set successMessage(value: typeof successMessage) { successMessage = value; }, get reloadConflict() { return reloadConflict; }, set reloadConflict(value: typeof reloadConflict) { reloadConflict = value; }, get unlimitedWarningOpen() { return unlimitedWarningOpen; }, set unlimitedWarningOpen(value: typeof unlimitedWarningOpen) { unlimitedWarningOpen = value; }, get activeHelp() { return activeHelp; }, set activeHelp(value: typeof activeHelp) { activeHelp = value; }, get draftIsValid() { return draftIsValid; }, get hasChanges() { return hasChanges; }, coreHelpMap, coreLimitFields, coreTimeoutFields, upstreamFields, defaults };
}

export type OperationalSettingsStore = ReturnType<typeof createOperationalSettingsStore>;
