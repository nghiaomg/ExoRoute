import { createMutable } from 'solid-js/store';
import { ApiError, settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { OperationalSettingsSnapshot, OperationalSettingsValues } from '../../lib/types';
import { coreHelpMap, coreLimitFields, coreTimeoutFields, defaults, isValidOperationalSettings, sameOperationalSettings, upstreamFields, type ConfigHelp, type UpstreamKey } from './operational-settings.config';

export function createOperationalSettingsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    snapshot: null as OperationalSettingsSnapshot | null,
    draft: { ...defaults } as OperationalSettingsValues,
    busy: 'loading' as '' | 'loading' | 'saving' | 'resetting',
    errorMessage: '',
    successMessage: '',
    reloadConflict: false,
    unlimitedWarningOpen: false,
    activeHelp: null as ConfigHelp | null,
  });
  let active = true;
  let requestGeneration = 0;
  let observedRefreshToken = 0;
  const draftIsValid = () => isValidOperationalSettings(state.draft);
  const hasChanges = () => state.snapshot !== null && (!state.snapshot.overridden || !sameOperationalSettings(state.draft, state.snapshot.settings));

  function openHelp(next: ConfigHelp): void { state.activeHelp = next; }

  function updateUpstream(key: UpstreamKey, event: Event): void {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    state.draft = { ...state.draft, upstream: { ...state.draft.upstream, [key]: value } };
  }

  function fieldHelp(field: (typeof upstreamFields)[number]): ConfigHelp {
    return { titleKey: field.label, descKey: field.descKey, violationKey: field.violationKey, httpStatus: field.httpStatus, errorCode: field.errorCode, defaultVal: field.defaultVal, safeRange: field.safeRange };
  }

  function applySnapshot(result: OperationalSettingsSnapshot): void {
    state.snapshot = result;
    state.draft = { ...result.settings };
  }

  async function load(): Promise<void> {
    const currentRequest = ++requestGeneration;
    state.busy = 'loading';
    state.errorMessage = '';
    state.successMessage = '';
    state.reloadConflict = false;
    state.unlimitedWarningOpen = false;
    try {
      const result = await settingsApi.operationalSettings();
      if (!active || currentRequest !== requestGeneration) return;
      applySnapshot(result);
    } catch (error) {
      if (!active || currentRequest !== requestGeneration) return;
      state.errorMessage = localizedError(error, 'Could not load operational settings.', translate);
    } finally {
      if (active && currentRequest === requestGeneration) state.busy = '';
    }
  }

  async function reloadLatest(): Promise<void> {
    state.busy = 'loading';
    state.errorMessage = '';
    try {
      const result = await settingsApi.operationalSettings();
      if (!active) return;
      applySnapshot(result);
      state.reloadConflict = false;
      state.successMessage = translate('Latest operational settings loaded.');
    } catch (error) {
      if (active) state.errorMessage = localizedError(error, 'Could not load operational settings.', translate);
    } finally {
      if (active) state.busy = '';
    }
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (state.busy || !draftIsValid() || !hasChanges() || !state.snapshot) return;
    if (state.draft.gateway_max_in_flight === 0) { state.unlimitedWarningOpen = true; return; }
    void applyDraft(false);
  }

  async function confirmUnlimited(): Promise<void> {
    state.unlimitedWarningOpen = false;
    await applyDraft(true);
  }

  async function applyDraft(confirmUnlimited: boolean): Promise<void> {
    if (state.busy || !state.snapshot || !draftIsValid() || !hasChanges()) return;
    const values = { ...state.draft };
    const expectedRevision = state.snapshot.revision;
    state.busy = 'saving';
    state.errorMessage = '';
    state.successMessage = '';
    state.reloadConflict = false;
    try {
      const result = await settingsApi.updateOperationalSettings(values, expectedRevision, confirmUnlimited);
      if (!active) return;
      applySnapshot(result);
      state.successMessage = translate('Operational settings saved and applied immediately.');
    } catch (error) {
      if (!active) return;
      if (error instanceof ApiError && error.status === 0) {
        try {
          const latest = await settingsApi.operationalSettings();
          if (!active) return;
          state.snapshot = latest;
          if (latest.overridden && sameOperationalSettings(latest.settings, values)) {
            state.draft = { ...latest.settings };
            state.successMessage = translate('Settings were saved; the response was interrupted.');
          } else {
            state.reloadConflict = latest.revision !== expectedRevision;
            state.errorMessage = localizedError(error, 'Could not save operational settings.', translate);
          }
        } catch { state.errorMessage = localizedError(error, 'Could not save operational settings.', translate); }
      } else {
        state.errorMessage = localizedError(error, 'Could not save operational settings.', translate);
        state.reloadConflict = error instanceof ApiError && error.status === 409;
        if (state.reloadConflict) {
          try { state.snapshot = await settingsApi.operationalSettings(); } catch { /* keep the conflict response visible */ }
        }
      }
    } finally {
      if (active) state.busy = '';
    }
  }

  async function resetToEnvironment(): Promise<void> {
    if (state.busy || !state.snapshot) return;
    const expectedRevision = state.snapshot.revision;
    state.busy = 'resetting';
    state.errorMessage = '';
    state.successMessage = '';
    state.reloadConflict = false;
    try {
      const result = await settingsApi.resetOperationalSettings(expectedRevision);
      if (!active) return;
      applySnapshot(result);
      state.successMessage = translate('Operational settings reset to the startup environment and applied immediately.');
    } catch (error) {
      if (!active) return;
      if (error instanceof ApiError && error.status === 0) {
        try {
          const latest = await settingsApi.operationalSettings();
          if (!active) return;
          state.snapshot = latest;
          if (latest.revision > expectedRevision && !latest.overridden) {
            state.draft = { ...latest.settings };
            state.successMessage = translate('Settings reset successfully; the response was interrupted.');
          } else {
            state.reloadConflict = latest.revision !== expectedRevision;
            state.errorMessage = localizedError(error, 'Could not reset operational settings.', translate);
          }
        } catch { state.errorMessage = localizedError(error, 'Could not reset operational settings.', translate); }
      } else {
        state.errorMessage = localizedError(error, 'Could not reset operational settings.', translate);
        state.reloadConflict = error instanceof ApiError && error.status === 409;
      }
    } finally {
      if (active) state.busy = '';
    }
  }

  function mount(): () => void { void load(); return () => dispose(); }
  function dispose(): void { active = false; requestGeneration += 1; }
  function setRefreshToken(token: number): void { if (token > observedRefreshToken) { observedRefreshToken = token; void load(); } }

  return {
    mount, dispose, setRefreshToken, load, reloadLatest, save, confirmUnlimited, applyDraft, resetToEnvironment, resetSettings: resetToEnvironment, openHelp, updateUpstream, fieldHelp,
    get snapshot() { return state.snapshot; }, set snapshot(value: OperationalSettingsSnapshot | null) { state.snapshot = value; },
    get draft() { return state.draft; }, set draft(value: OperationalSettingsValues) { state.draft = value; },
    get busy() { return state.busy; }, set busy(value: typeof state.busy) { state.busy = value; },
    get errorMessage() { return state.errorMessage; }, set errorMessage(value: string) { state.errorMessage = value; },
    get successMessage() { return state.successMessage; }, set successMessage(value: string) { state.successMessage = value; },
    get reloadConflict() { return state.reloadConflict; }, set reloadConflict(value: boolean) { state.reloadConflict = value; },
    get unlimitedWarningOpen() { return state.unlimitedWarningOpen; }, set unlimitedWarningOpen(value: boolean) { state.unlimitedWarningOpen = value; },
    get activeHelp() { return state.activeHelp; }, set activeHelp(value: ConfigHelp | null) { state.activeHelp = value; },
    get draftIsValid() { return draftIsValid(); }, get hasChanges() { return hasChanges(); },
    coreHelpMap, coreLimitFields, coreTimeoutFields, upstreamFields, defaults,
  };
}

export type OperationalSettingsStore = ReturnType<typeof createOperationalSettingsStore>;
